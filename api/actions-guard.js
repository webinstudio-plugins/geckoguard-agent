import { runSwapGuardWorkflow } from "../lib/workflows.js";
import { formatUsd } from "../lib/agent-engine.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Content-Encoding, Accept-Encoding");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const url = new URL(req.url, "http://localhost");
    const mint = (url.searchParams.get("mint") || "JUP").trim();
    const tradeSizeUsd = Number(url.searchParams.get("amountUsd") || 5000);
    const guard = await runSwapGuardWorkflow({ mintOrTicker: mint, tradeSizeUsd });

    const host = req.headers?.host || "geckoguard-agent.vercel.app";
    const proto = host.startsWith("127.0.0.1") || host.startsWith("localhost") ? "http" : "https";

    const payload = {
      type: "action",
      icon: "https://assets.coingecko.com/coins/images/4128/large/solana.png",
      title: `GeckoGuard Pre-Trade Check · ${guard.symbol} (${guard.decision})`,
      description: `Live CoinGecko spot ${formatUsd(guard.marketPriceUsd)} · Top pool ${guard.topPoolDex} (${formatUsd(guard.topPoolReserveUsd)} TVL) · Est. impact ${guard.estImpactPct}% on ${formatUsd(tradeSizeUsd)}. Max safe clip: ${formatUsd(guard.maxSafeOrderUsd)}.`,
      label: `Inspect ${guard.symbol}`,
      links: {
        actions: [
          {
            label: `Full Grounded DD (${guard.symbol})`,
            href: `${proto}://${host}/?view=dd&mint=${encodeURIComponent(guard.mint)}`,
          },
          {
            label: `Guard $10K Swap`,
            href: `${proto}://${host}/?view=guard&mint=${encodeURIComponent(guard.mint)}&amountUsd=10000`,
          },
          {
            label: "Open Safe Jupiter Route",
            href: guard.jupiterUrl,
          },
        ],
      },
    };

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(payload));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ message: err.message }));
  }
}
