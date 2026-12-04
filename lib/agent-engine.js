// Pure deterministic grounded agent engines for GeckoGuard.
// Every single verdict, score, memo bullet, and guardrail decision carries verifiable CoinGecko citations.

import { STABLECOIN_MINTS } from "./coingecko.js";

export function formatUsd(n) {
  const num = Number(n || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`;
  if (abs >= 0.001) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toPrecision(4)}`;
}

export function estimateConstantProductImpactPct(tradeUsd, poolReserveUsd) {
  const trade = Math.max(0, Number(tradeUsd || 0));
  const halfReserve = Math.max(Number(poolReserveUsd || 0) / 2, 1);
  return Number(((trade / (halfReserve + trade)) * 100).toFixed(3));
}

export function maxSafeTradeUsdForImpact(poolReserveUsd, maxImpactPct = 1.5) {
  const halfReserve = Math.max(Number(poolReserveUsd || 0) / 2, 0);
  const r = Math.min(Math.max(Number(maxImpactPct || 1.5) / 100, 0.0005), 0.5);
  // impact = S / (R + S) => S = (r * R) / (1 - r)
  return Math.round((r * halfReserve) / (1 - r));
}

export function evaluateTokenDueDiligence({
  mint,
  tokenInfo,
  topHolders = [],
  pools = [],
  candles = [],
  priceUsd = 0,
  change24hPct = 0,
  citations = [],
}) {
  const ta = tokenInfo?.data?.attributes || {};
  const name = ta.name || "Unknown Token";
  const symbol = ta.symbol || mint.slice(0, 6);
  const gtScore = ta.gt_score != null ? Number(Number(ta.gt_score).toFixed(1)) : null;
  const mintAuthority = String(ta.mint_authority || "unknown").toLowerCase();
  const freezeAuthority = String(ta.freeze_authority || "unknown").toLowerCase();
  const holderCount = ta.holders?.count != null ? Number(ta.holders.count) : null;
  const top10Pct =
    ta.holders?.distribution_percentage?.top_10 != null
      ? Number(Number(ta.holders.distribution_percentage.top_10).toFixed(2))
      : topHolders.length
      ? Number(topHolders.slice(0, 10).reduce((s, h) => s + Number(h.percentage || 0), 0).toFixed(2))
      : null;

  const sortedPools = [...pools].sort((a, b) => Number(b.reserveUsd || 0) - Number(a.reserveUsd || 0));
  const topPool = sortedPools[0] || null;
  const totalLiquidityUsd = sortedPools.reduce((s, p) => s + Number(p.reserveUsd || 0), 0);
  const totalVol24hUsd = sortedPools.reduce((s, p) => s + Number(p.vol24h || 0), 0);
  const topReserveUsd = Number(topPool?.reserveUsd || 0);
  const impact10kPct = topReserveUsd > 0 ? estimateConstantProductImpactPct(10_000, topReserveUsd) : 100;

  // Realized 72h volatility & max drawdown from OHLCV candles
  let realizedVol72hPct = null;
  let maxDrawdown72hPct = null;
  if (candles.length >= 6) {
    const returns = [];
    let peak = candles[0].high || candles[0].close;
    let maxDd = 0;
    for (let i = 1; i < candles.length; i++) {
      const prev = candles[i - 1].close;
      const cur = candles[i].close;
      if (prev > 0 && cur > 0) returns.push(Math.log(cur / prev));
      if (candles[i].high > peak) peak = candles[i].high;
      if (peak > 0) {
        const dd = ((candles[i].low - peak) / peak) * 100;
        if (dd < maxDd) maxDd = dd;
      }
    }
    if (returns.length >= 4) {
      const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
      const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (returns.length - 1);
      realizedVol72hPct = Number((Math.sqrt(variance) * Math.sqrt(24 * 365) * 100).toFixed(1));
    }
    maxDrawdown72hPct = Number(maxDd.toFixed(2));
  }

  // Deterministic Policy Checks (Zero hallucination — strictly data-backed)
  const checks = [
    {
      id: "mint_authority",
      label: "Mint Authority Revoked",
      status: mintAuthority === "no" ? "PASS" : mintAuthority === "yes" ? "FAIL" : "WARN",
      value: mintAuthority === "no" ? "Revoked (Immutable Supply)" : mintAuthority === "yes" ? "Active (Mintable)" : "Unverified",
      citationId: "C1",
      weight: 22,
    },
    {
      id: "freeze_authority",
      label: "Freeze Authority Revoked",
      status: freezeAuthority === "no" ? "PASS" : freezeAuthority === "yes" ? "FAIL" : "WARN",
      value: freezeAuthority === "no" ? "Revoked (Non-Freezable)" : freezeAuthority === "yes" ? "Active (Freezable)" : "Unverified",
      citationId: "C1",
      weight: 18,
    },
    {
      id: "liquidity_depth",
      label: "Primary DEX Liquidity Depth",
      status: topReserveUsd >= 250_000 ? "PASS" : topReserveUsd >= 35_000 ? "WARN" : "FAIL",
      value: `${formatUsd(topReserveUsd)} top pool · ${formatUsd(totalLiquidityUsd)} total (${sortedPools.length} pools)`,
      citationId: "C3",
      weight: 24,
    },
    {
      id: "slippage_10k",
      label: "$10K Trade Execution Impact",
      status: impact10kPct <= 1.5 ? "PASS" : impact10kPct <= 5.0 ? "WARN" : "FAIL",
      value: `${impact10kPct}% est. price impact on ${topPool?.dexName || "top pool"}`,
      citationId: "C3",
      weight: 14,
    },
    {
      id: "gt_security_score",
      label: "CoinGecko GT Security Score",
      status: gtScore == null ? "WARN" : gtScore >= 75 ? "PASS" : gtScore >= 55 ? "WARN" : "FAIL",
      value: gtScore != null ? `${gtScore} / 100` : "Not scored",
      citationId: "C1",
      weight: 12,
    },
    {
      id: "holder_concentration",
      label: "Top-10 Holder Concentration",
      status: top10Pct == null ? "WARN" : top10Pct <= 45 ? "PASS" : top10Pct <= 75 ? "WARN" : "FAIL",
      value: top10Pct != null ? `${top10Pct}% held by top 10 wallets${holderCount ? ` (${holderCount.toLocaleString()} holders)` : ""}` : "Unavailable",
      citationId: "C2",
      weight: 10,
    },
  ];

  // Composite safety score (0–100)
  let safetyScore = 0;
  for (const ch of checks) {
    if (ch.status === "PASS") safetyScore += ch.weight;
    else if (ch.status === "WARN") safetyScore += ch.weight * 0.5;
  }
  safetyScore = Math.round(safetyScore);

  const hardFail = checks.some((c) => c.status === "FAIL" && ["mint_authority", "freeze_authority", "liquidity_depth"].includes(c.id));
  let verdict = "APPROVE";
  if (hardFail || safetyScore < 55) verdict = "REJECT";
  else if (safetyScore < 80 || checks.some((c) => c.status === "FAIL")) verdict = "CAUTION";

  const memoFindings = [
    {
      section: "Market & Liquidity Structure",
      text: `${name} (${symbol}) trades at ${formatUsd(priceUsd)} (${change24hPct >= 0 ? "+" : ""}${Number(change24hPct).toFixed(2)}% 24h) with ${formatUsd(totalLiquidityUsd)} liquidity and ${formatUsd(totalVol24hUsd)} 24h volume across ${sortedPools.length} indexed Solana pools. A $10,000 order on its deepest venue (${topPool?.dexName || "N/A"}) carries an estimated ${impact10kPct}% constant-product price impact.`,
      citations: ["C3", "C5"],
    },
    {
      section: "Contract & Onchain Security",
      text: `CoinGecko Token Info reports GT Score ${gtScore != null ? `${gtScore}/100` : "N/A"}, mint authority "${mintAuthority}", and freeze authority "${freezeAuthority}". ${holderCount ? `Onchain ownership spans ${holderCount.toLocaleString()} holders` : "Holder count is currently unindexed"}${top10Pct != null ? `, with the top 10 addresses holding ${top10Pct}% of supply` : ""}.`,
      citations: ["C1", "C2"],
    },
    {
      section: "Volatility & Execution Horizon",
      text:
        candles.length >= 6
          ? `Across the last ${candles.length} hourly OHLCV bars on ${topPool?.name || symbol}, realized annualized volatility is ${realizedVol72hPct ?? "—"}% with a ${maxDrawdown72hPct ?? "—"}% intra-window peak-to-trough drawdown.`
          : `Insufficient historical hourly OHLCV bars were returned for ${topPool?.name || symbol}; treat short-term execution volatility with elevated caution.`,
      citations: ["C4"],
    },
    {
      section: "Autonomous Agent Recommendation",
      text:
        verdict === "APPROVE"
          ? `Verdict: APPROVE (${safetyScore}/100). Liquidity depth, immutable token authorities, and CoinGecko security posture satisfy standard autonomous execution thresholds (max 1.5%-impact order size: ${formatUsd(maxSafeTradeUsdForImpact(topReserveUsd, 1.5))}).`
          : verdict === "CAUTION"
          ? `Verdict: CAUTION (${safetyScore}/100). Cap single-clip execution at ${formatUsd(maxSafeTradeUsdForImpact(topReserveUsd, 1.5))} and review flagged policy checks (${checks.filter((c) => c.status !== "PASS").map((c) => c.label).join(", ")}) before signing.`
          : `Verdict: REJECT (${safetyScore}/100). Autonomous execution blocked due to critical policy failures: ${checks.filter((c) => c.status === "FAIL").map((c) => c.label).join(", ")}.`,
      citations: ["C1", "C2", "C3"],
    },
  ];

  return {
    token: {
      mint,
      name,
      symbol,
      image: ta.image_url || null,
      priceUsd: Number(priceUsd || 0),
      change24hPct: Number(Number(change24hPct || 0).toFixed(2)),
      gtScore,
      gtScoreDetails: ta.gt_score_details || null,
      mintAuthority,
      freezeAuthority,
      holderCount,
      top10Pct,
      categories: ta.categories || [],
    },
    verdict,
    safetyScore,
    metrics: {
      topPoolReserveUsd: Math.round(topReserveUsd),
      totalLiquidityUsd: Math.round(totalLiquidityUsd),
      totalVol24hUsd: Math.round(totalVol24hUsd),
      impact10kPct,
      maxSafeOrderUsd: maxSafeTradeUsdForImpact(topReserveUsd, 1.5),
      realizedVol72hPct,
      maxDrawdown72hPct,
    },
    checks,
    memoFindings,
    topHolders: topHolders.slice(0, 10).map((h) => ({
      rank: Number(h.rank || 0),
      address: h.address || "",
      label: h.label || null,
      percentage: Number(Number(h.percentage || 0).toFixed(3)),
      valueUsd: Math.round(Number(h.value || 0)),
    })),
    pools: sortedPools.slice(0, 8),
    candles,
    citations,
  };
}

export function evaluateSwapGuard({
  mint,
  symbol,
  side = "buy",
  tradeSizeUsd = 5_000,
  quotedPriceUsd,
  marketPriceUsd,
  topPoolReserveUsd,
  topPoolName,
  topPoolDex,
  gtScore,
  mintAuthority = "unknown",
  freezeAuthority = "unknown",
  policy = {},
}) {
  const maxDeviationPct = Number(policy.maxDeviationPct ?? 2.0);
  const maxImpactPct = Number(policy.maxImpactPct ?? 2.5);
  const minLiquidityUsd = Number(policy.minLiquidityUsd ?? 50_000);
  const minGtScore = Number(policy.minGtScore ?? 55);
  const blockMintAuthority = policy.blockMintAuthority !== false;

  const mkt = Number(marketPriceUsd || 0);
  const quoted = Number(quotedPriceUsd || mkt);
  const deviationPct = mkt > 0 ? ((quoted - mkt) / mkt) * 100 : 0;
  // Adverse deviation: paying ABOVE market on buy, or receiving BELOW market on sell
  const adverseDeviationPct = side === "sell" ? -deviationPct : deviationPct;
  // Subtracting two prices can put an exact policy boundary a few ulps above it.
  const priceRoundingPct = 100 * Number.EPSILON * Math.max(1, mkt > 0 ? quoted / mkt : 1);
  const estImpactPct = estimateConstantProductImpactPct(tradeSizeUsd, topPoolReserveUsd);
  const maxSafeOrderUsd = maxSafeTradeUsdForImpact(topPoolReserveUsd, maxImpactPct);

  const rules = [
    {
      rule: "Oracle Price Deviation",
      threshold: `≤ ${maxDeviationPct}% adverse vs CoinGecko`,
      observed: `${adverseDeviationPct >= 0 ? "+" : ""}${adverseDeviationPct.toFixed(2)}% (${Math.round(adverseDeviationPct * 100)} bps)`,
      status: adverseDeviationPct <= maxDeviationPct + priceRoundingPct ? "PASS" : adverseDeviationPct <= maxDeviationPct * 2 + priceRoundingPct ? "WARN" : "BLOCK",
    },
    {
      rule: "Pool Depth & Slippage",
      threshold: `≥ ${formatUsd(minLiquidityUsd)} TVL & ≤ ${maxImpactPct}% impact`,
      observed: `${formatUsd(topPoolReserveUsd)} TVL · ${estImpactPct}% impact on ${formatUsd(tradeSizeUsd)}`,
      status:
        topPoolReserveUsd < minLiquidityUsd || estImpactPct > maxImpactPct * 2
          ? "BLOCK"
          : estImpactPct > maxImpactPct
          ? "WARN"
          : "PASS",
    },
    {
      rule: "Token Security Posture",
      threshold: `GT Score ≥ ${minGtScore}, mint revoked`,
      observed: `GT ${gtScore ?? "N/A"} · mint=${mintAuthority} · freeze=${freezeAuthority}`,
      status:
        (blockMintAuthority && mintAuthority === "yes") || (gtScore != null && gtScore < minGtScore)
          ? "BLOCK"
          : freezeAuthority === "yes" || gtScore == null
          ? "WARN"
          : "PASS",
    },
  ];

  let decision = "EXECUTE";
  if (rules.some((r) => r.status === "BLOCK")) decision = "BLOCK";
  else if (rules.some((r) => r.status === "WARN")) decision = "WARN_REDUCE_SIZE";

  const reason =
    decision === "EXECUTE"
      ? `Safe to execute ${formatUsd(tradeSizeUsd)} ${side.toUpperCase()} on ${symbol}: quote sits within ${adverseDeviationPct.toFixed(2)}% of live CoinGecko price with ${estImpactPct}% estimated impact.`
      : decision === "WARN_REDUCE_SIZE"
      ? `Proceed only with reduced size (≤ ${formatUsd(maxSafeOrderUsd)}) or refreshed quote — warning triggered on ${rules.filter((r) => r.status === "WARN").map((r) => r.rule).join(", ")}.`
      : `Trade BLOCKED automatically by GeckoGuard policy (${rules.filter((r) => r.status === "BLOCK").map((r) => r.rule).join(", ")}). Do not sign transaction.`;

  return {
    mint,
    symbol,
    side,
    tradeSizeUsd: Number(tradeSizeUsd),
    quotedPriceUsd: Number(quoted),
    marketPriceUsd: Number(mkt),
    deviationPct: Number(deviationPct.toFixed(3)),
    adverseDeviationPct: Number(adverseDeviationPct.toFixed(3)),
    adverseDeviationBps: Math.round(adverseDeviationPct * 100),
    estImpactPct,
    maxSafeOrderUsd,
    topPoolName: topPoolName || "Primary Solana Pool",
    topPoolDex: topPoolDex || "Solana DEX",
    topPoolReserveUsd: Math.round(Number(topPoolReserveUsd || 0)),
    decision,
    reason,
    rules,
    jupiterUrl: side === "sell" ? `https://jup.ag/swap/${mint}-USDC` : `https://jup.ag/swap/USDC-${mint}`,
  };
}

export function evaluateTreasuryPolicy({
  walletAddress,
  holdings = [],
  policy = {},
}) {
  const minStablecoinPct = Number(policy.minStablecoinPct ?? 25);
  const maxSingleAssetPct = Number(policy.maxSingleAssetPct ?? 60);

  const totalUsd = holdings.reduce((s, h) => s + Number(h.valueUsd || 0), 0);
  const enriched = holdings
    .map((h) => ({
      ...h,
      weightPct: totalUsd > 0 ? Number(((Number(h.valueUsd || 0) / totalUsd) * 100).toFixed(2)) : 0,
      isStablecoin: STABLECOIN_MINTS.has(h.mint) || /^(USDC|USDT|PYUSD|USDS)$/i.test(h.symbol || ""),
    }))
    .sort((a, b) => b.valueUsd - a.valueUsd);

  const stableUsd = enriched.filter((h) => h.isStablecoin).reduce((s, h) => s + h.valueUsd, 0);
  const stablePct = totalUsd > 0 ? Number(((stableUsd / totalUsd) * 100).toFixed(2)) : 0;
  const largestNonStable = enriched.find((h) => !h.isStablecoin) || null;
  const breaches = [];
  const actions = [];

  if (totalUsd > 0 && stablePct < minStablecoinPct) {
    const shortfallUsd = Math.round(((minStablecoinPct - stablePct) / 100) * totalUsd);
    breaches.push({
      policy: "Minimum Stablecoin Runway",
      status: "BREACH",
      detail: `Stablecoins at ${stablePct}% (${formatUsd(stableUsd)}) vs required ≥ ${minStablecoinPct}%.`,
    });
    if (largestNonStable) {
      actions.push({
        type: "REBALANCE_TO_USDC",
        fromSymbol: largestNonStable.symbol,
        fromMint: largestNonStable.mint,
        toSymbol: "USDC",
        amountUsd: shortfallUsd,
        rationale: `Convert ${formatUsd(shortfallUsd)} of ${largestNonStable.symbol} to USDC to restore ${minStablecoinPct}% treasury runway.`,
      });
    }
  } else {
    breaches.push({
      policy: "Minimum Stablecoin Runway",
      status: "PASS",
      detail: `Stablecoins at ${stablePct}% (${formatUsd(stableUsd)}) satisfy ≥ ${minStablecoinPct}% floor.`,
    });
  }

  if (largestNonStable && largestNonStable.weightPct > maxSingleAssetPct) {
    const excessUsd = Math.round(((largestNonStable.weightPct - maxSingleAssetPct) / 100) * totalUsd);
    breaches.push({
      policy: "Single-Asset Concentration Cap",
      status: "BREACH",
      detail: `${largestNonStable.symbol} is ${largestNonStable.weightPct}% of treasury vs ≤ ${maxSingleAssetPct}% cap.`,
    });
    actions.push({
      type: "TRIM_CONCENTRATION",
      fromSymbol: largestNonStable.symbol,
      fromMint: largestNonStable.mint,
      toSymbol: "USDC",
      amountUsd: excessUsd,
      rationale: `Trim ${formatUsd(excessUsd)} of ${largestNonStable.symbol} to bring exposure under the ${maxSingleAssetPct}% cap.`,
    });
  } else {
    breaches.push({
      policy: "Single-Asset Concentration Cap",
      status: "PASS",
      detail: largestNonStable
        ? `Largest volatile asset ${largestNonStable.symbol} is ${largestNonStable.weightPct}% (≤ ${maxSingleAssetPct}% cap).`
        : "No volatile single-asset concentration detected.",
    });
  }

  const overallStatus = breaches.some((b) => b.status === "BREACH") ? "POLICY_BREACH" : "COMPLIANT";

  return {
    walletAddress,
    totalValueUsd: Number(totalUsd.toFixed(2)),
    stablecoinValueUsd: Number(stableUsd.toFixed(2)),
    stablecoinPct: stablePct,
    policy: { minStablecoinPct, maxSingleAssetPct },
    overallStatus,
    checks: breaches,
    draftRebalanceActions: actions,
    holdings: enriched,
  };
}
