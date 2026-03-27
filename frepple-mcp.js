import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

/** Origin-only URLs (e.g. https://demo.frepple.com/) become …/api — REST is mounted there. */
function normalizeFreppleBase(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  try {
    const u = new URL(s);
    const path = (u.pathname || "/").replace(/\/+$/, "") || "/";
    if (path === "/") u.pathname = "/api";
    return u.toString().replace(/\/+$/, "");
  } catch {
    return s;
  }
}

/** Resolved API root (exported for smoke tests / tooling). */
export const BASE = normalizeFreppleBase(process.env.FREPPLE_BASE || "");
const TOKEN = (process.env.FREPPLE_TOKEN || "").replace(/\s+/g, "");
const AUTH_SCHEME = process.env.FREPPLE_AUTH_SCHEME || "Bearer";

/** Paths match frePPLe REST namespaces (see frePPLe API docs / Studio mappings). */
export const ENDPOINTS = {
  sales_orders: "input/demand/",
  sales_delivery_orders: "input/deliveryorder/",
  sales_products: "input/item/",
  sales_locations: "input/location/",
  sales_customers: "input/customer/",
  sales_forecast: "forecast/forecast/",
  sales_forecast_report: "forecast/forecastplan/",
  sales_measures: "forecast/measure/",
  inventory_buffers: "input/buffer/",
  inventory_distribution_orders: "input/distributionorder/",
  inventory_detail: "input/operationplanmaterial/",
  inventory_item_distribution: "input/itemdistribution/",
  inventory_policies: "inventoryplanning/inventoryplanning/",
  inventory_segments: "inventoryplanning/segment/",
  inventory_business_rules: "inventoryplanning/businessrule/",
  inventory_scrap_orders: "shelflife/scraporder/",
  inventory_stock_orders: "shelflife/stockorder/",
  production_resources: "input/resource/",
  production_resource_detail: "input/operationplanresource/",
  production_skills: "input/skill/",
  production_resource_skills: "input/resourceskill/",
  capacity_setup_matrix: "input/setupmatrix/",
  capacity_setup_rules: "input/setuprule/",
  purchase_orders: "input/purchaseorder/",
  purchase_suppliers: "input/supplier/",
  purchase_item_suppliers: "input/itemsupplier/",
  manufacturing_production_orders: "input/manufacturingorder/",
  manufacturing_work_orders: "input/workorder/",
  manufacturing_operations: "input/operation/",
  manufacturing_operation_materials: "input/operationmaterial/",
  manufacturing_operation_resources: "input/operationresource/",
  manufacturing_suboperations: "input/suboperation/",
  manufacturing_operation_dependencies: "input/operationdependency/",
  manufacturing_calendars: "input/calendar/",
  manufacturing_calendar_buckets: "input/calendarbucket/",
  admin_parameters: "common/parameter/",
  admin_attributes: "common/attribute/",
  admin_buckets: "common/bucket/",
  admin_bucket_details: "common/bucketdetail/",
  reports_sql_reports: "reportmanager/sqlreport/",
};

if (!BASE) console.error("Missing FREPPLE_BASE env var.");
if (!TOKEN) console.error("Missing FREPPLE_TOKEN env var.");

function detectIntent(message) {
  const lower = String(message || "").toLowerCase();
  if (/(late|delayed|overdue).*(order|demand)|\blate orders?\b/.test(lower)) {
    return "late_orders";
  }
  if (/fulfill|availability|available|can we ship|can we fulfill/.test(lower)) {
    return "availability_check";
  }
  if (/bottleneck|capacity|constraint|workcenter|work center/.test(lower)) {
    return "bottleneck_analysis";
  }
  if (/delivery|shipment|dispatch/.test(lower)) {
    return "delivery_orders";
  }
  return "general_query";
}

function buildUrl(path, query) {
  const cleanPath = String(path || "").replace(/^\/+/, "");
  const url = new URL(`${BASE}/${cleanPath}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && String(v) !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }
  return url.toString();
}

async function freppleGet(path, query) {
  const url = buildUrl(path, query);
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `${AUTH_SCHEME} ${TOKEN}`,
      Accept: "application/json",
    },
  });
  const bodyText = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    parsed = bodyText;
  }
  return {
    ok: res.ok,
    status: res.status,
    url,
    data: parsed,
  };
}

/**
 * Try common frePPLe path styles:
 * - demand/
 * - input/demand/
 * - api/demand/
 * - api/input/demand/
 */
function candidatePaths(basePath) {
  const p = String(basePath || "").replace(/^\/+/, "");
  const noApi = p.startsWith("api/") ? p.slice(4) : p;
  const noInput = noApi.startsWith("input/") ? noApi.slice(6) : noApi;

  const baseHasApi = BASE.endsWith("/api");
  const candidates = baseHasApi
    ? [noInput, `input/${noInput}`]
    : [noInput, `input/${noInput}`, `api/${noInput}`, `api/input/${noInput}`];

  return [...new Set(candidates)].map((x) => x.replace(/\/+$/, "") + "/");
}

export async function freppleGetWithFallback(basePath, query) {
  const tries = candidatePaths(basePath);
  let lastResp = null;

  for (const path of tries) {
    const resp = await freppleGet(path, query);
    lastResp = resp;
    if (resp.ok) {
      return { ...resp, resolvedPath: path, triedPaths: tries };
    }
  }

  return {
    ...(lastResp || {
      ok: false,
      status: 500,
      url: "",
      data: "No response",
    }),
    resolvedPath: null,
    triedPaths: tries,
  };
}

function endpointForIntent(intent) {
  switch (intent) {
    case "late_orders":
      return ENDPOINTS.sales_orders;
    case "availability_check":
      return ENDPOINTS.sales_products;
    case "bottleneck_analysis":
      return ENDPOINTS.production_resource_detail;
    case "delivery_orders":
      return ENDPOINTS.sales_delivery_orders;
    default:
      return ENDPOINTS.sales_orders;
  }
}

function normalizeRows(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.results)) return data.results;
  if (data && Array.isArray(data.data)) return data.data;
  return [];
}

/**
 * Exported for HTTP bridge usage.
 * Returns structured response consumed by your React app/Vercel proxy.
 */
export async function runFreppleQuery(message) {
  const intent = detectIntent(message);
  const path = endpointForIntent(intent);

  const resp = await freppleGetWithFallback(path, { limit: 20 });

  if (!resp.ok) {
    return {
      intent,
      summary: `frePPLe API request failed (${resp.status})`,
      kpis: {
        status: resp.status,
        endpoint: path,
        triedPaths: resp.triedPaths,
      },
      rows: [],
      raw: typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data),
    };
  }

  const rows = normalizeRows(resp.data).slice(0, 20);
  return {
    intent,
    summary: `Fetched ${rows.length} row(s) from ${resp.resolvedPath || path}`,
    kpis: {
      count: rows.length,
      endpoint: resp.resolvedPath || path,
      status: resp.status,
    },
    rows,
    raw: typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data),
  };
}

export function createMcpServer() {
  const server = new McpServer({
    name: "frepple-mcp",
    version: "1.0.0",
    title: "frePPLe MCP",
  });

  server.registerTool(
    "frepple_list_endpoints",
    {
      title: "frePPLe Endpoint Catalog",
      description:
        "Lists supported frePPLe APIs by business name and path configured in this MCP server.",
      inputSchema: {},
    },
    async () => ({
      content: [{ type: "text", text: JSON.stringify(ENDPOINTS, null, 2) }],
      isError: false,
    })
  );

  server.registerTool(
    "frepple_ping",
    {
      title: "frePPLe Ping",
      description: "Checks whether frePPLe API is reachable with current token.",
      inputSchema: {
        path: z
          .string()
          .optional()
          .describe("Optional API path, default: input/demand/"),
      },
    },
    async ({ path }) => {
      const resp = await freppleGetWithFallback(path || ENDPOINTS.sales_orders, {});
      return {
        content: [{ type: "text", text: JSON.stringify(resp, null, 2) }],
        isError: !resp.ok,
      };
    }
  );

  server.registerTool(
    "frepple_get_named",
    {
      title: "frePPLe GET (named endpoint)",
      description:
        "Calls a preconfigured frePPLe API by endpoint key (eg sales_orders, purchase_orders, manufacturing_operations).",
      inputSchema: {
        endpoint: z
          .string()
          .describe("Endpoint key. Use frepple_list_endpoints to see available keys."),
        limit: z.number().optional().describe("Optional limit query value"),
        offset: z.number().optional().describe("Optional offset query value"),
        search: z.string().optional().describe("Optional search query value"),
        format: z.string().optional().describe("Optional format query value"),
      },
    },
    async ({ endpoint, limit, offset, search, format }) => {
      const path = ENDPOINTS[endpoint];
      if (!path) {
        return {
          content: [
            {
              type: "text",
              text: `Unknown endpoint key: ${endpoint}. Use frepple_list_endpoints.`,
            },
          ],
          isError: true,
        };
      }
      const resp = await freppleGetWithFallback(path, { limit, offset, search, format });
      return {
        content: [{ type: "text", text: JSON.stringify(resp, null, 2) }],
        isError: !resp.ok,
      };
    }
  );

  server.registerTool(
    "frepple_get",
    {
      title: "frePPLe GET",
      description: "Performs authenticated GET on frePPLe API and returns JSON/text response.",
      inputSchema: {
        path: z.string().describe("API path, e.g. demand/ or api/demand/"),
        limit: z.number().optional().describe("Optional limit query value"),
        offset: z.number().optional().describe("Optional offset query value"),
        search: z.string().optional().describe("Optional search query value"),
        format: z.string().optional().describe("Optional format query value"),
      },
    },
    async ({ path, limit, offset, search, format }) => {
      const resp = await freppleGetWithFallback(path, { limit, offset, search, format });
      return {
        content: [{ type: "text", text: JSON.stringify(resp, null, 2) }],
        isError: !resp.ok,
      };
    }
  );

  return server;
}

export async function startStdioMcp() {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Run stdio only when file is launched directly.
if (process.argv[1] && process.argv[1].endsWith("frepple-mcp.js")) {
  startStdioMcp().catch((err) => {
    console.error("Failed to start MCP stdio server:", err);
    process.exit(1);
  });
}
