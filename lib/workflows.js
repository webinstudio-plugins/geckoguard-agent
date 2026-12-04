// Shared autonomous agent workflows invoked by Web APIs, MCP Server, CLI, and Solana Actions.

import {
  cgFetch,
  buildIncludedMap,
  extractSolanaMint,
  resolveMintInput,
  KNOWN_SOLANA_TOKENS,
} from "./coingecko.js";
import {
  evaluateTokenDueDiligence,
  evaluateSwapGuard,
  evaluateTreasuryPolicy,
  formatUsd,
} from "./agent-engine.js";

const SOLANA_RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const SOL_MINT = KNOWN_SOLANA_TOKENS.SOL.mint;

function normalizePool(pool, includedMap) {
  const a = pool?.attributes || {};
  const rel = pool?.relationships || {};
  const dexId = rel.dex?.data?.id || "solana-dex";
  const dexMeta = includedMap.get(`dex:${dexId}`) || {};
  const baseMint = extractSolanaMint(rel.base_token);
  const baseMeta = includedMap.get(rel.base_token?.data?.id) || {};
  return {
    address: a.address || "",
    name: a.name || "Pool",
    dexId,
    dexName: dexMeta.name || dexId,
    baseMint,
    baseSymbol: baseMeta.symbol || (a.name || "").split("/")[0]?.trim() || "TOKEN",
    priceUsd: Number(a.base_token_price_usd || 0),
    reserveUsd: Number(a.reserve_in_usd || 0),
    vol24h: Number(a.volume_usd?.h24 || 0),
    change24h: Number(a.price_change_percentage?.h24 || 0),
    buys24h: Number(a.transactions?.h24?.buys || 0),
    sells24h: Number(a.transactions?.h24?.sells || 0),
    poolCreatedAt: a.pool_created_at || null,
  };
}

export async function runDueDiligenceWorkflow(mintOrTicker) {
  const mint = resolveMintInput(mintOrTicker);
  const startedAt = Date.now();
  const trace = [];
  const citations = [];

  // Step 1-3 in parallel: Token Info, Top Holders, Pools, Live Onchain Price
  const [infoRes, holdersRes, poolsRes, priceRes] = await Promise.all([
    cgFetch(`/onchain/networks/solana/tokens/${mint}/info`, 60_000),
    cgFetch(`/onchain/networks/solana/tokens/${mint}/top_holders`, 90_000).catch((e) => ({ error: e.message })),
    cgFetch(`/onchain/networks/solana/tokens/${mint}/pools?include=dex&page=1`, 45_000),
    cgFetch(`/onchain/simple/networks/solana/token_price/${mint}?include_24hr_price_change=true`, 30_000).catch(() => null),
  ]);

  citations.push({
    id: "C1",
    tool: "fetch_token_info",
    endpoint: infoRes.endpoint,
    fetchedAt: infoRes.fetchedAt,
    cached: infoRes.cached,
    latencyMs: infoRes.latencyMs,
    proof: {
      name: infoRes.data?.data?.attributes?.name,
      symbol: infoRes.data?.data?.attributes?.symbol,
      gt_score: infoRes.data?.data?.attributes?.gt_score,
      mint_authority: infoRes.data?.data?.attributes?.mint_authority,
      freeze_authority: infoRes.data?.data?.attributes?.freeze_authority,
      holders_count: infoRes.data?.data?.attributes?.holders?.count,
      top_10_pct: infoRes.data?.data?.attributes?.holders?.distribution_percentage?.top_10,
    },
  });
  trace.push({
    step: 1,
    tool: "fetch_token_info",
    status: "OK",
    latencyMs: infoRes.latencyMs,
    summary: `GT Score ${infoRes.data?.data?.attributes?.gt_score?.toFixed?.(1) ?? "N/A"}, mint=${infoRes.data?.data?.attributes?.mint_authority ?? "unknown"}, freeze=${infoRes.data?.data?.attributes?.freeze_authority ?? "unknown"}`,
  });

  const topHolders = holdersRes?.data?.data?.attributes?.holders || [];
  citations.push({
    id: "C2",
    tool: "fetch_top_holders",
    endpoint: holdersRes?.endpoint || `/onchain/networks/solana/tokens/${mint}/top_holders`,
    fetchedAt: holdersRes?.fetchedAt || new Date().toISOString(),
    cached: Boolean(holdersRes?.cached),
    latencyMs: holdersRes?.latencyMs || 0,
    proof: {
      indexed_top_holders: topHolders.length,
      rank_1_pct: topHolders[0]?.percentage ?? null,
      rank_1_address: topHolders[0]?.address ?? null,
    },
  });
  trace.push({
    step: 2,
    tool: "fetch_top_holders",
    status: holdersRes?.error ? "PARTIAL" : "OK",
    latencyMs: holdersRes?.latencyMs || 0,
    summary: topHolders.length ? `Inspected top ${Math.min(10, topHolders.length)} whale wallets (#1 holds ${Number(topHolders[0].percentage).toFixed(2)}%)` : "Holder list not indexed; fell back to distribution metadata",
  });

  const incMap = buildIncludedMap(poolsRes.data?.included);
  const pools = (poolsRes.data?.data || []).map((p) => normalizePool(p, incMap));
  const sortedPools = [...pools].sort((a, b) => b.reserveUsd - a.reserveUsd);
  const topPool = sortedPools[0] || null;

  citations.push({
    id: "C3",
    tool: "fetch_token_pools",
    endpoint: poolsRes.endpoint,
    fetchedAt: poolsRes.fetchedAt,
    cached: poolsRes.cached,
    latencyMs: poolsRes.latencyMs,
    proof: {
      pool_count: pools.length,
      deepest_pool: topPool ? { name: topPool.name, dex: topPool.dexName, reserve_usd: Math.round(topPool.reserveUsd), vol24h_usd: Math.round(topPool.vol24h) } : null,
    },
  });
  trace.push({
    step: 3,
    tool: "fetch_token_pools",
    status: "OK",
    latencyMs: poolsRes.latencyMs,
    summary: `Indexed ${pools.length} Solana pools; deepest venue ${topPool?.dexName || "N/A"} (${formatUsd(topPool?.reserveUsd || 0)} TVL)`,
  });

  // Step 4: 72-hour OHLCV on deepest pool
  let candles = [];
  let ohlcvRes = null;
  if (topPool?.address) {
    ohlcvRes = await cgFetch(`/onchain/networks/solana/pools/${topPool.address}/ohlcv/hour?aggregate=1&limit=72`, 90_000).catch(() => null);
    const bars = ohlcvRes?.data?.data?.attributes?.ohlcv_list || [];
    candles = bars
      .map(([ts, o, h, l, c, v]) => ({
        ts: Number(ts) * 1000,
        open: Number(o),
        high: Number(h),
        low: Number(l),
        close: Number(c),
        volumeUsd: Number(v),
      }))
      .sort((a, b) => a.ts - b.ts);
  }
  citations.push({
    id: "C4",
    tool: "fetch_pool_ohlcv",
    endpoint: ohlcvRes?.endpoint || "none",
    fetchedAt: ohlcvRes?.fetchedAt || new Date().toISOString(),
    cached: Boolean(ohlcvRes?.cached),
    latencyMs: ohlcvRes?.latencyMs || 0,
    proof: {
      bars_72h: candles.length,
      first_close: candles[0]?.close ?? null,
      latest_close: candles[candles.length - 1]?.close ?? null,
    },
  });
  trace.push({
    step: 4,
    tool: "fetch_pool_ohlcv",
    status: candles.length ? "OK" : "PARTIAL",
    latencyMs: ohlcvRes?.latencyMs || 0,
    summary: candles.length ? `Analyzed ${candles.length} hourly OHLCV candles for realized volatility & drawdown` : "No hourly candles returned for primary pool",
  });

  // Step 5: Spot Onchain Price proof
  const tpAttr = priceRes?.data?.data?.attributes || {};
  const priceMap = tpAttr.token_prices || {};
  const chgMap = tpAttr.h24_price_change_percentage || {};
  const livePrice = Number(priceMap[mint] || priceMap[mint.toLowerCase()] || topPool?.priceUsd || 0);
  const liveChg = Number(chgMap[mint] || chgMap[mint.toLowerCase()] || topPool?.change24h || 0);
  citations.push({
    id: "C5",
    tool: "fetch_onchain_price",
    endpoint: priceRes?.endpoint || poolsRes.endpoint,
    fetchedAt: priceRes?.fetchedAt || poolsRes.fetchedAt,
    cached: Boolean(priceRes?.cached),
    latencyMs: priceRes?.latencyMs || 0,
    proof: {
      mint,
      price_usd: livePrice,
      change_24h_pct: liveChg,
    },
  });
  trace.push({
    step: 5,
    tool: "synthesize_grounded_verdict",
    status: "OK",
    latencyMs: Date.now() - startedAt,
    summary: `Compiled 6-rule audit and citation-backed memo (${citations.length} CoinGecko proofs)`,
  });

  const dd = evaluateTokenDueDiligence({
    mint,
    tokenInfo: infoRes.data,
    topHolders,
    pools,
    candles,
    priceUsd: livePrice,
    change24hPct: liveChg,
    citations,
  });

  return {
    ok: true,
    runId: `dd_${Date.now().toString(36)}`,
    executedAt: new Date().toISOString(),
    totalLatencyMs: Date.now() - startedAt,
    trace,
    ...dd,
  };
}

export async function runSwapGuardWorkflow({
  mintOrTicker,
  side = "buy",
  tradeSizeUsd = 5000,
  quotedPriceUsd,
  policy = {},
}) {
  const mint = resolveMintInput(mintOrTicker);
  const startedAt = Date.now();
  const [priceRes, poolsRes, infoRes] = await Promise.all([
    cgFetch(`/onchain/simple/networks/solana/token_price/${mint}?include_24hr_price_change=true`, 20_000),
    cgFetch(`/onchain/networks/solana/tokens/${mint}/pools?include=dex&page=1`, 45_000),
    cgFetch(`/onchain/networks/solana/tokens/${mint}/info`, 60_000),
  ]);

  const incMap = buildIncludedMap(poolsRes.data?.included);
  const pools = (poolsRes.data?.data || []).map((p) => normalizePool(p, incMap));
  const topPool = [...pools].sort((a, b) => b.reserveUsd - a.reserveUsd)[0] || null;
  const tpAttr = priceRes.data?.data?.attributes || {};
  const mktPrice = Number(tpAttr.token_prices?.[mint] || topPool?.priceUsd || 0);
  const ta = infoRes.data?.data?.attributes || {};

  const result = evaluateSwapGuard({
    mint,
    symbol: ta.symbol || topPool?.baseSymbol || mint.slice(0, 6),
    side: side === "sell" ? "sell" : "buy",
    tradeSizeUsd: Number(tradeSizeUsd || 5000),
    quotedPriceUsd: quotedPriceUsd != null && Number(quotedPriceUsd) > 0 ? Number(quotedPriceUsd) : mktPrice,
    marketPriceUsd: mktPrice,
    topPoolReserveUsd: topPool?.reserveUsd || 0,
    topPoolName: topPool?.name || "",
    topPoolDex: topPool?.dexName || "",
    gtScore: ta.gt_score != null ? Number(Number(ta.gt_score).toFixed(1)) : null,
    mintAuthority: String(ta.mint_authority || "unknown").toLowerCase(),
    freezeAuthority: String(ta.freeze_authority || "unknown").toLowerCase(),
    policy,
  });

  return {
    ok: true,
    runId: `guard_${Date.now().toString(36)}`,
    executedAt: new Date().toISOString(),
    totalLatencyMs: Date.now() - startedAt,
    ...result,
    citations: [
      { id: "G1", endpoint: priceRes.endpoint, fetchedAt: priceRes.fetchedAt, cached: priceRes.cached, proof: { marketPriceUsd: mktPrice } },
      { id: "G2", endpoint: poolsRes.endpoint, fetchedAt: poolsRes.fetchedAt, cached: poolsRes.cached, proof: { topPool: topPool?.name, reserveUsd: Math.round(topPool?.reserveUsd || 0) } },
      { id: "G3", endpoint: infoRes.endpoint, fetchedAt: infoRes.fetchedAt, cached: infoRes.cached, proof: { gtScore: ta.gt_score, mintAuthority: ta.mint_authority, freezeAuthority: ta.freeze_authority } },
    ],
  };
}

export async function runNewPoolScoutWorkflow({ minReserveUsd = 25_000, maxAgeHours = 72 } = {}) {
  const startedAt = Date.now();
  const megaRes = await cgFetch(
    `/onchain/pools/megafilter?networks=solana&pool_created_hour_max=${Math.max(1, Math.min(336, Number(maxAgeHours || 72)))}&sort=h24_volume_usd_desc&page=1&include=base_token,dex`,
    60_000
  );
  const incMap = buildIncludedMap(megaRes.data?.included);
  const rawPools = (megaRes.data?.data || []).slice(0, 12).map((p) => normalizePool(p, incMap));

  // Enrich top 8 unique base mints with live Token Info security checks
  const uniqueMints = [...new Set(rawPools.map((p) => p.baseMint).filter(Boolean))].slice(0, 8);
  const infoMap = new Map();
  await Promise.all(
    uniqueMints.map(async (m) => {
      try {
        const res = await cgFetch(`/onchain/networks/solana/tokens/${m}/info`, 120_000);
        infoMap.set(m, res.data?.data?.attributes || null);
      } catch {
        infoMap.set(m, null);
      }
    })
  );

  const candidates = rawPools.map((p) => {
    const info = infoMap.get(p.baseMint);
    const gtScore = info?.gt_score != null ? Number(Number(info.gt_score).toFixed(1)) : null;
    const mintAuth = String(info?.mint_authority || "unknown").toLowerCase();
    const freezeAuth = String(info?.freeze_authority || "unknown").toLowerCase();
    const reasons = [];
    let action = "PASS";

    if (p.reserveUsd < minReserveUsd) {
      action = "DROP";
      reasons.push(`Liquidity ${formatUsd(p.reserveUsd)} below ${formatUsd(minReserveUsd)} policy floor`);
    }
    if (mintAuth === "yes") {
      action = "DROP";
      reasons.push("Mint authority still active");
    }
    if (freezeAuth === "yes") {
      if (action !== "DROP") action = "WATCH";
      reasons.push("Freeze authority active");
    }
    if (gtScore != null && gtScore < 55) {
      action = "DROP";
      reasons.push(`Low GT Score (${gtScore}/100)`);
    }
    if (action === "PASS" && (gtScore == null || p.reserveUsd < minReserveUsd * 2)) {
      action = "WATCH";
      reasons.push("Moderate liquidity or unindexed GT score — monitor before execution");
    }
    if (!reasons.length) {
      reasons.push(`Passed liquidity (${formatUsd(p.reserveUsd)}), authority, and GT Score (${gtScore}) gates`);
    }

    return {
      ...p,
      gtScore,
      mintAuthority: mintAuth,
      freezeAuthority: freezeAuth,
      action,
      reasons,
    };
  });

  const summary = {
    scanned: candidates.length,
    passed: candidates.filter((c) => c.action === "PASS").length,
    watch: candidates.filter((c) => c.action === "WATCH").length,
    dropped: candidates.filter((c) => c.action === "DROP").length,
  };

  return {
    ok: true,
    runId: `scout_${Date.now().toString(36)}`,
    executedAt: new Date().toISOString(),
    totalLatencyMs: Date.now() - startedAt,
    policy: { minReserveUsd, maxAgeHours },
    summary,
    candidates,
    citations: [
      { id: "S1", endpoint: megaRes.endpoint, fetchedAt: megaRes.fetchedAt, cached: megaRes.cached },
      { id: "S2", endpoint: `/onchain/networks/solana/tokens/{mint}/info (×${uniqueMints.length})`, fetchedAt: new Date().toISOString(), cached: false },
    ],
  };
}

async function rpcCall(method, params) {
  const r = await fetch(SOLANA_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!r.ok) throw new Error(`Solana RPC ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || "Solana RPC error");
  return j.result;
}

const DEFAULT_TREASURY_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const SYMBOL_BY_MINT = Object.fromEntries(
  Object.values(KNOWN_SOLANA_TOKENS).map((t) => [t.mint, t.symbol])
);

export async function runTreasuryPolicyWorkflow({ walletAddress, minStablecoinPct = 25, maxSingleAssetPct = 60 } = {}) {
  const address = (walletAddress || DEFAULT_TREASURY_WALLET).trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,48}$/.test(address)) {
    throw new Error("Invalid Solana wallet/multisig address");
  }
  const startedAt = Date.now();
  const [balRes, splRes] = await Promise.all([
    rpcCall("getBalance", [address, { commitment: "confirmed" }]),
    rpcCall("getTokenAccountsByOwner", [
      address,
      { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
      { encoding: "jsonParsed" },
    ]).catch(() => ({ value: [] })),
  ]);

  const rawBalances = new Map();
  const solAmt = Number(balRes?.value || 0) / 1e9;
  if (solAmt > 0) rawBalances.set(SOL_MINT, solAmt);

  for (const acc of splRes?.value || []) {
    const info = acc?.account?.data?.parsed?.info;
    const mint = info?.mint;
    const amt = Number(info?.tokenAmount?.uiAmount || 0);
    if (mint && amt > 0) {
      rawBalances.set(mint, (rawBalances.get(mint) || 0) + amt);
    }
  }

  const mints = [...rawBalances.keys()].slice(0, 25);
  let priceRes = null;
  let priceMap = {};
  if (mints.length) {
    priceRes = await cgFetch(`/onchain/simple/networks/solana/token_price/${mints.join(",")}`, 30_000);
    priceMap = priceRes.data?.data?.attributes?.token_prices || {};
  }

  const holdings = mints
    .map((mint) => {
      const amount = rawBalances.get(mint) || 0;
      const priceUsd = Number(priceMap[mint] || 0);
      return {
        mint,
        symbol: SYMBOL_BY_MINT[mint] || `${mint.slice(0, 4)}…${mint.slice(-4)}`,
        amount: Number(amount.toFixed(6)),
        priceUsd,
        valueUsd: Number((amount * priceUsd).toFixed(2)),
      };
    })
    .filter((h) => h.valueUsd > 0 || h.mint === SOL_MINT);

  const evalResult = evaluateTreasuryPolicy({
    walletAddress: address,
    holdings,
    policy: { minStablecoinPct, maxSingleAssetPct },
  });

  return {
    ok: true,
    runId: `treasury_${Date.now().toString(36)}`,
    executedAt: new Date().toISOString(),
    totalLatencyMs: Date.now() - startedAt,
    isSampleWallet: address === DEFAULT_TREASURY_WALLET,
    ...evalResult,
    citations: [
      { id: "T1", endpoint: "Solana Mainnet RPC (getBalance + getTokenAccountsByOwner)", fetchedAt: new Date().toISOString(), cached: false },
      ...(priceRes ? [{ id: "T2", endpoint: priceRes.endpoint, fetchedAt: priceRes.fetchedAt, cached: priceRes.cached }] : []),
    ],
  };
}
