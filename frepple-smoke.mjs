/**
 * Quick HTTP check: same fallbacks as frepple_ping / frepple_get_named.
 * Usage: FREPPLE_BASE=... FREPPLE_TOKEN=... node frepple-smoke.mjs
 */
import { BASE, ENDPOINTS, freppleGetWithFallback } from "./frepple-mcp.js";

const TOKEN = (process.env.FREPPLE_TOKEN || "").replace(/\s+/g, "");

const SAMPLE_KEYS = [
  "sales_orders",
  "sales_forecast",
  "sales_forecast_report",
  "inventory_policies",
  "inventory_segments",
  "inventory_scrap_orders",
  "admin_parameters",
  "reports_sql_reports",
];

function previewData(data, max = 400) {
  const s =
    typeof data === "string"
      ? data
      : data && typeof data === "object"
        ? JSON.stringify(data)
        : String(data);
  const one = s.replace(/\s+/g, " ").trim();
  return one.length <= max ? one : one.slice(0, max) + "…";
}

async function main() {
  if (!BASE || !TOKEN) {
    console.error("Set FREPPLE_BASE and FREPPLE_TOKEN (and optionally FREPPLE_AUTH_SCHEME).");
    process.exit(1);
  }

  const rows = [];
  for (const key of SAMPLE_KEYS) {
    const path = ENDPOINTS[key];
    const resp = await freppleGetWithFallback(path, { limit: 1 });
    rows.push({
      key,
      ok: resp.ok,
      status: resp.status,
      resolvedPath: resp.resolvedPath,
      lastTried: resp.triedPaths?.at(-1) ?? null,
      lastUrl: resp.url,
      bodyPreview: resp.ok ? undefined : previewData(resp.data),
    });
  }

  console.log(JSON.stringify({ base: BASE, results: rows }, null, 2));

  const failed = rows.filter((r) => !r.ok);
  if (failed.length) {
    const first = failed[0];
    console.error(`\n${failed.length} request(s) not HTTP 2xx.`);
    if (first?.status === 403) {
      console.error(
        "403 Forbidden usually means: wrong/missing API token, token not allowed to use the REST API, wrong Authorization scheme, or the URL is not the API root (use …/api as FREPPLE_BASE, e.g. https://your-host/api)."
      );
    } else if (first?.status === 401) {
      console.error("401 Unauthorized: token rejected — create a new API key in frePPLe and ensure Authorization matches (default Bearer).");
    } else if (first?.status === 404) {
      console.error("404: check FREPPLE_BASE ends with /api and that optional modules (forecast, inventoryplanning, …) are enabled for this instance.");
    }
    if (first?.bodyPreview) {
      console.error("First error body:", first.bodyPreview);
    }
    if (first?.lastUrl) {
      console.error("First failing URL (redact if sharing):", first.lastUrl);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
