#!/usr/bin/env node
// Autonomous CLI Agent Runner for GeckoGuard.
// Usage:
//   node cli/agent.mjs dd JUP
//   node cli/agent.mjs guard JUP 0.25 10000 buy
//   node cli/agent.mjs scout 25000 72
//   node cli/agent.mjs treasury <walletAddress>

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  runDueDiligenceWorkflow,
  runSwapGuardWorkflow,
  runNewPoolScoutWorkflow,
  runTreasuryPolicyWorkflow,
} from "../lib/workflows.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

for (const name of [".env.local", ".env"]) {
  const f = path.join(ROOT, name);
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

const [, , cmd = "help", ...args] = process.argv;

async function main() {
  if (cmd === "dd") {
    const res = await runDueDiligenceWorkflow(args[0] || "JUP");
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === "guard") {
    const res = await runSwapGuardWorkflow({
      mintOrTicker: args[0] || "JUP",
      quotedPriceUsd: args[1] ? Number(args[1]) : undefined,
      tradeSizeUsd: args[2] ? Number(args[2]) : 5000,
      side: args[3] || "buy",
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === "scout") {
    const res = await runNewPoolScoutWorkflow({
      minReserveUsd: args[0] ? Number(args[0]) : 25000,
      maxAgeHours: args[1] ? Number(args[1]) : 72,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === "treasury") {
    const res = await runTreasuryPolicyWorkflow({
      walletAddress: args[0] || undefined,
      minStablecoinPct: args[1] ? Number(args[1]) : 25,
      maxSingleAssetPct: args[2] ? Number(args[2]) : 60,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  console.log(`GeckoGuard Autonomous Solana Agent CLI
Commands:
  node cli/agent.mjs dd <tickerOrMint>
  node cli/agent.mjs guard <tickerOrMint> [quotedPriceUsd] [tradeSizeUsd] [buy|sell]
  node cli/agent.mjs scout [minReserveUsd] [maxAgeHours]
  node cli/agent.mjs treasury [walletAddress] [minStablecoinPct] [maxSingleAssetPct]`);
}

main().catch((err) => {
  console.error("GeckoGuard CLI error:", err.message);
  process.exit(1);
});
