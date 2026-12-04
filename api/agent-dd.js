import { sendJson, readBodyJson } from "../lib/coingecko.js";
import { runDueDiligenceWorkflow } from "../lib/workflows.js";

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, "http://localhost");
    const body = req.method === "POST" ? await readBodyJson(req).catch(() => ({})) : {};
    const target = body.mint || body.ticker || url.searchParams.get("mint") || url.searchParams.get("ticker") || "JUP";
    const result = await runDueDiligenceWorkflow(target);
    sendJson(res, 200, result);
  } catch (err) {
    sendJson(res, err.status || 400, { ok: false, error: err.message });
  }
}
