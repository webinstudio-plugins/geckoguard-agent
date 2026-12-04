import { sendJson, readBodyJson } from "../lib/coingecko.js";
import { runSwapGuardWorkflow } from "../lib/workflows.js";

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, "http://localhost");
    const body = req.method === "POST" ? await readBodyJson(req).catch(() => ({})) : {};
    const mintOrTicker = body.mint || body.ticker || url.searchParams.get("mint") || "JUP";
    const side = body.side || url.searchParams.get("side") || "buy";
    const tradeSizeUsd = Number(body.tradeSizeUsd ?? url.searchParams.get("tradeSizeUsd") ?? 5000);
    const quotedRaw = body.quotedPriceUsd ?? url.searchParams.get("quotedPriceUsd");
    const quotedPriceUsd = quotedRaw != null && quotedRaw !== "" ? Number(quotedRaw) : undefined;
    const policy = body.policy || {
      maxDeviationPct: Number(url.searchParams.get("maxDeviationPct") || 2.0),
      maxImpactPct: Number(url.searchParams.get("maxImpactPct") || 2.5),
      minLiquidityUsd: Number(url.searchParams.get("minLiquidityUsd") || 50000),
      minGtScore: Number(url.searchParams.get("minGtScore") || 55),
    };

    const result = await runSwapGuardWorkflow({ mintOrTicker, side, tradeSizeUsd, quotedPriceUsd, policy });
    sendJson(res, 200, result);
  } catch (err) {
    sendJson(res, err.status || 400, { ok: false, error: err.message });
  }
}
