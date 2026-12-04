import { sendJson } from "../lib/coingecko.js";
import { runNewPoolScoutWorkflow } from "../lib/workflows.js";

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, "http://localhost");
    const minReserveUsd = Number(url.searchParams.get("minReserveUsd") || 25000);
    const maxAgeHours = Number(url.searchParams.get("maxAgeHours") || 72);
    const result = await runNewPoolScoutWorkflow({ minReserveUsd, maxAgeHours });
    sendJson(res, 200, result);
  } catch (err) {
    sendJson(res, err.status || 500, { ok: false, error: err.message });
  }
}
