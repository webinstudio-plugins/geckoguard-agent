import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateTokenDueDiligence,
  evaluateSwapGuard,
  evaluateTreasuryPolicy,
  estimateConstantProductImpactPct,
} from "../lib/agent-engine.js";

test("evaluateTokenDueDiligence rejects mintable / illiquid token and approves deep immutable token", () => {
  const safe = evaluateTokenDueDiligence({
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    tokenInfo: {
      data: {
        attributes: {
          name: "Jupiter",
          symbol: "JUP",
          gt_score: 89.6,
          mint_authority: "no",
          freeze_authority: "no",
          holders: { count: 800000, distribution_percentage: { top_10: "38.5" } },
        },
      },
    },
    pools: [{ name: "JUP / USDC", dexName: "Raydium", reserveUsd: 2_500_000, vol24h: 8_000_000 }],
    candles: [
      { ts: 1, open: 0.24, high: 0.25, low: 0.23, close: 0.245, volumeUsd: 1000 },
      { ts: 2, open: 0.245, high: 0.25, low: 0.24, close: 0.248, volumeUsd: 1000 },
      { ts: 3, open: 0.248, high: 0.252, low: 0.242, close: 0.244, volumeUsd: 1000 },
      { ts: 4, open: 0.244, high: 0.249, low: 0.239, close: 0.242, volumeUsd: 1000 },
      { ts: 5, open: 0.242, high: 0.246, low: 0.238, close: 0.245, volumeUsd: 1000 },
      { ts: 6, open: 0.245, high: 0.25, low: 0.241, close: 0.249, volumeUsd: 1000 },
    ],
    priceUsd: 0.249,
    change24hPct: 2.1,
    citations: [{ id: "C1" }],
  });
  assert.equal(safe.verdict, "APPROVE");
  assert.ok(safe.safetyScore >= 85);

  const rug = evaluateTokenDueDiligence({
    mint: "RugMint111111111111111111111111111111111111",
    tokenInfo: {
      data: {
        attributes: {
          name: "Sketchy Coin",
          symbol: "SKETCH",
          gt_score: 28,
          mint_authority: "yes",
          freeze_authority: "yes",
          holders: { count: 45, distribution_percentage: { top_10: "92.4" } },
        },
      },
    },
    pools: [{ name: "SKETCH / SOL", dexName: "Pump.fun", reserveUsd: 4_200, vol24h: 800 }],
    candles: [],
    priceUsd: 0.001,
    change24hPct: -45,
    citations: [{ id: "C1" }],
  });
  assert.equal(rug.verdict, "REJECT");
  assert.ok(rug.safetyScore < 30);
});

test("evaluateSwapGuard blocks excessive oracle deviation and approves tight deep-pool quote", () => {
  const blocked = evaluateSwapGuard({
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    side: "buy",
    tradeSizeUsd: 10_000,
    quotedPriceUsd: 0.28, // +16.7% above market
    marketPriceUsd: 0.24,
    topPoolReserveUsd: 2_000_000,
    gtScore: 89.6,
    mintAuthority: "no",
    freezeAuthority: "no",
  });
  assert.equal(blocked.decision, "BLOCK");
  assert.ok(blocked.adverseDeviationPct > 15);

  const ok = evaluateSwapGuard({
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    side: "buy",
    tradeSizeUsd: 5_000,
    quotedPriceUsd: 0.241,
    marketPriceUsd: 0.24,
    topPoolReserveUsd: 2_000_000,
    gtScore: 89.6,
    mintAuthority: "no",
    freezeAuthority: "no",
  });
  assert.equal(ok.decision, "EXECUTE");
  assert.ok(estimateConstantProductImpactPct(5_000, 2_000_000) < 1);
});

test("swap guard respects inclusive stress thresholds and route direction", () => {
  for (const side of ["buy", "sell"]) {
    const direction = side === "buy" ? 1 : -1;
    for (const [deviation, expected] of [[2, "EXECUTE"], [4, "WARN_REDUCE_SIZE"], [4.00001, "BLOCK"], [10, "BLOCK"]]) {
      const result = evaluateSwapGuard({
        mint: "target", symbol: "TEST", side, marketPriceUsd: 0.25,
        quotedPriceUsd: 0.25 * (1 + direction * deviation / 100),
        tradeSizeUsd: 5000, topPoolReserveUsd: 2_000_000,
        gtScore: 90, mintAuthority: "no", freezeAuthority: "no",
      });
      assert.equal(result.decision, expected);
      assert.equal(result.jupiterUrl, side === "buy" ? "https://jup.ag/swap/USDC-target" : "https://jup.ag/swap/target-USDC");
    }
  }
});

test("evaluateTreasuryPolicy detects low stablecoin runway and drafts USDC rebalance action", () => {
  const res = evaluateTreasuryPolicy({
    walletAddress: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
    holdings: [
      { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", amount: 1000, priceUsd: 70, valueUsd: 70_000 },
      { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", amount: 10_000, priceUsd: 1, valueUsd: 10_000 },
    ],
    policy: { minStablecoinPct: 25, maxSingleAssetPct: 60 },
  });
  assert.equal(res.overallStatus, "POLICY_BREACH");
  assert.equal(res.draftRebalanceActions.length, 2);
  assert.equal(res.draftRebalanceActions[0].toSymbol, "USDC");
});
