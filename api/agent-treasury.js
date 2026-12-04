import { sendJson, readBodyJson } from "../lib/coingecko.js";
import { runTreasuryPolicyWorkflow } from "../lib/workflows.js";

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, "http://localhost");
    const body = req.method === "POST" ? await readBodyJson(req).catch(() => ({})) : {};
    const walletAddress = body.walletAddress || url.searchParams.get("wallet") || undefined;
    const minStablecoinPct = Number(body.minStablecoinPct ?? url.searchParams.get("minStablecoinPct") ?? 25);
    const maxSingleAssetPct = Number(body.maxSingleAssetPct ?? url.searchParams.get("maxSingleAssetPct") ?? 60);
    const result = await runTreasuryPolicyWorkflow({ walletAddress, minStablecoinPct, maxSingleAssetPct });
    sendJson(res, 200, result);
  } catch (err) {
    sendJson(res, err.status || 400, { ok: false, error: err.message });
  }
}
