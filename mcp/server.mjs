#!/usr/bin/env node
// Zero-dependency Model Context Protocol (MCP) Server over stdio (JSON-RPC 2.0).
// Connect directly from Claude Desktop, Claude Code, Cursor, or Codex CLI:
//   node mcp/server.mjs

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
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

const TOOLS = [
  {
    name: "solana_token_due_diligence",
    description:
      "Run a 5-step grounded Solana token due-diligence audit via CoinGecko Pro API (GT Score, mint/freeze authority, top holders, DEX liquidity, 72h OHLCV volatility) returning APPROVE/CAUTION/REJECT and verifiable citations.",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana token mint address or ticker (e.g. JUP, BONK, WIF, RAY, PYTH)" },
      },
      required: ["mint"],
    },
  },
  {
    name: "solana_swap_price_guard",
    description:
      "Pre-trade guardrail for autonomous Solana trading/payment agents. Compares proposed swap price & size against live CoinGecko spot price, DEX liquidity depth, slippage, and token security to output EXECUTE, WARN_REDUCE_SIZE, or BLOCK.",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana token mint or ticker" },
        side: { type: "string", enum: ["buy", "sell"], default: "buy" },
        tradeSizeUsd: { type: "number", description: "Proposed swap size in USD", default: 5000 },
        quotedPriceUsd: { type: "number", description: "Optional execution quote price in USD to compare against CoinGecko spot" },
        maxDeviationPct: { type: "number", description: "Max allowed adverse oracle deviation %", default: 2.0 },
        maxImpactPct: { type: "number", description: "Max allowed constant-product price impact %", default: 2.5 },
      },
      required: ["mint"],
    },
  },
  {
    name: "solana_scout_new_pools",
    description:
      "Autonomously screens new Solana DEX pools from CoinGecko Megafilter against liquidity, mint-authority, and GT Score policy gates, outputting PASS / WATCH / DROP candidates.",
    inputSchema: {
      type: "object",
      properties: {
        minReserveUsd: { type: "number", description: "Minimum pool TVL in USD", default: 25000 },
        maxAgeHours: { type: "number", description: "Pool creation lookback window in hours", default: 72 },
      },
    },
  },
  {
    name: "solana_treasury_policy_check",
    description:
      "Audits any live Solana Mainnet wallet or Squads multisig via Solana RPC + CoinGecko onchain pricing against stablecoin runway and single-asset concentration caps, drafting concrete rebalance actions when breached.",
    inputSchema: {
      type: "object",
      properties: {
        walletAddress: { type: "string", description: "Solana Mainnet wallet or multisig public key" },
        minStablecoinPct: { type: "number", description: "Minimum stablecoin % runway policy", default: 25 },
        maxSingleAssetPct: { type: "number", description: "Maximum non-stable single-asset % cap", default: 60 },
      },
    },
  },
];

function writeMessage(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  try {
    if (method === "initialize") {
      return writeMessage({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "geckoguard-mcp", version: "1.0.0" },
        },
      });
    }
    if (method === "notifications/initialized") return;
    if (method === "tools/list") {
      return writeMessage({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    }
    if (method === "tools/call") {
      const name = params?.name;
      const args = params?.arguments || {};
      let data;
      if (name === "solana_token_due_diligence") {
        data = await runDueDiligenceWorkflow(args.mint || "JUP");
      } else if (name === "solana_swap_price_guard") {
        data = await runSwapGuardWorkflow({
          mintOrTicker: args.mint || "JUP",
          side: args.side || "buy",
          tradeSizeUsd: args.tradeSizeUsd ?? 5000,
          quotedPriceUsd: args.quotedPriceUsd,
          policy: {
            maxDeviationPct: args.maxDeviationPct ?? 2.0,
            maxImpactPct: args.maxImpactPct ?? 2.5,
          },
        });
      } else if (name === "solana_scout_new_pools") {
        data = await runNewPoolScoutWorkflow({
          minReserveUsd: args.minReserveUsd ?? 25000,
          maxAgeHours: args.maxAgeHours ?? 72,
        });
      } else if (name === "solana_treasury_policy_check") {
        data = await runTreasuryPolicyWorkflow({
          walletAddress: args.walletAddress,
          minStablecoinPct: args.minStablecoinPct ?? 25,
          maxSingleAssetPct: args.maxSingleAssetPct ?? 60,
        });
      } else {
        return writeMessage({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${name}` },
        });
      }
      return writeMessage({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        },
      });
    }
    if (id != null) {
      writeMessage({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id != null) {
      writeMessage({ jsonrpc: "2.0", id, error: { code: -32000, message: err.message } });
    }
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    handleRequest(parsed);
  } catch (err) {
    writeMessage({ jsonrpc: "2.0", id: null, error: { code: -32700, message: err.message } });
  }
});
