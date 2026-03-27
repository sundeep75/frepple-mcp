import express from "express";
import cors from "cors";
import { runFreppleQuery } from "./frepple-mcp.js";

const app = express();

app.use(cors({ origin: true }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "frepple-http-bridge" });
});

app.post("/api/frepple/query", async (req, res) => {
  try {
    const message = String(req.body?.message || "").trim();
    if (!message) {
      return res.status(400).json({ error: "message is required" });
    }

    const result = await runFreppleQuery(message);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "frepple query failed",
    });
  }
});

const port = Number(process.env.PORT || 10000);
app.listen(port, () => {
  console.log(`HTTP bridge listening on port ${port}`);
});
