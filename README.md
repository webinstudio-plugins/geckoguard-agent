# GeckoGuard

**Autonomous Grounded Solana Due-Diligence, Pre-Trade Swap Guard, New-Pool Scout & Treasury Policy Agent — with a Zero-Dependency Stdio MCP Server & CLI Runner.**

Built from scratch during **Long Tail: A CoinGecko API × Superteam Solana Hackathon** (*AI Agents* track, Dec 2026).

- **Live Production Console:** https://geckoguard-agent.vercel.app
- **Solana Blink Manifest (`/actions.json`):** https://geckoguard-agent.vercel.app/actions.json
- **Live Pre-Trade Guard Blink API:** https://geckoguard-agent.vercel.app/api/actions/guard?mint=JUP&amountUsd=5000

---

## Why GeckoGuard?

Autonomous Solana agents routinely hallucinate numbers, sign swaps against stale or MEV-skewed quotes, aping into mintable/thin pools, or drift past DAO stablecoin runway rules. **GeckoGuard** solves this with a deterministic, zero-hallucination verification layer where **every single verdict and memo sentence cites its exact timestamped CoinGecko Pro API payload (`[C1]–[C5]`)**:

1. **5-Step Grounded Token Due-Diligence Agent (`/api/agent/dd`, CLI `dd`, MCP `solana_token_due_diligence`):**
   - Inspects ANY Solana ticker or mint address across 5 live CoinGecko endpoints (`Token Info`, `Top Holders`, `DEX Pools`, `72h Hourly OHLCV`, `Onchain Token Price`).
   - Evaluates 6 deterministic policy gates (`Mint Authority Revoked`, `Freeze Authority Revoked`, `Primary DEX Liquidity Depth`, `$10K Execution Impact`, `CoinGecko GT Security Score`, `Top-10 Holder Concentration`), computes a `0–100` Safety Score, outputs `APPROVE | CAUTION | REJECT`, and links every claim in the due-diligence memo to clickable `[C1]–[C5]` JSON evidence proofs.
2. **Pre-Trade Swap-Price Guard (`/api/agent/swap-guard`, CLI `guard`, MCP `solana_swap_price_guard`):**
   - Compares an agent's proposed execution quote & trade size against live CoinGecko spot price, deepest pool TVL, constant-product slippage, and token security posture.
   - Automatically returns `EXECUTE`, `WARN_REDUCE_SIZE`, or `BLOCK` (with exact oracle deviation in bps, max safe order clip, Jupiter routing handoff, and live Solana Actions/Blink preview).
3. **Autonomous New-Pool Scout (`/api/agent/scout`, CLI `scout`, MCP `solana_scout_new_pools`):**
   - Screens freshly created Solana pools via CoinGecko Megafilter + live Token Info security checks, filtering out mint-authority-live and thin-liquidity traps into `PASS / WATCH / DROP` candidates with 1-click handoff to full due diligence.
4. **Solana Mainnet Treasury Policy Guard (`/api/agent/treasury`, CLI `treasury`, MCP `solana_treasury_policy_check`):**
   - Reads live SOL + SPL balances from any Solana Mainnet wallet or Squads multisig via Solana RPC, prices holdings via CoinGecko Pro API, enforces minimum stablecoin runway & single-asset concentration caps, and drafts concrete USDC rebalance actions when breached.
5. **Drop-In Stdio MCP Server (`mcp/server.mjs`) & Standalone CLI (`cli/agent.mjs`):**
   - Zero external dependencies — plug directly into Claude Desktop, Claude Code, Cursor, or Codex CLI in seconds.

---

## Screenshots (Live Production Data)

### 1. Grounded Due-Diligence Console — Live `JUP` Audit (`95/100 APPROVE`, 5 Verifiable Citations, Live Tool Trace)
![Grounded Due Diligence](docs/01_due_diligence.png)

### 2. Pre-Trade Swap-Price Guard — Automatic `BLOCK` on +10% Adverse MEV/Stale Quote & Solana Blink
![Pre-Trade Swap Guard](docs/02_swap_guard.png)

### 3. Autonomous New-Pool Scout — Live CoinGecko Megafilter Screening (`PASS / WATCH / DROP`)
![Autonomous Pool Scout](docs/03_pool_scout.png)

### 4. Solana Mainnet Treasury Policy Guard & Stdio MCP Integration
![Treasury Policy and MCP](docs/04_treasury_mcp.png)

---

## How CoinGecko API is used

All CoinGecko Pro / Analyst API calls execute strictly **server-side** (`lib/coingecko.js`, `lib/workflows.js`, `api/*.js`, `mcp/server.mjs`, `cli/agent.mjs`) using `COINGECKO_PRO_API_KEY` from environment variables (never committed to git and never exposed to browsers). Every run records its exact endpoint path, UTC fetch timestamp, cache state, and latency inside `citations[]` and the Live API Evidence Log.

| Autonomous Agent Capability | CoinGecko Pro / Analyst API Endpoint |
| :--- | :--- |
| Token Security, GT Score, Mint/Freeze Authority & Holder Distribution | `GET /onchain/networks/solana/tokens/{mint}/info` |
| Top Whale Wallet Concentration Audit | `GET /onchain/networks/solana/tokens/{mint}/top_holders` |
| Multi-DEX Liquidity Depth & Constant-Product Slippage Sizing | `GET /onchain/networks/solana/tokens/{mint}/pools?include=dex&page=1` |
| 72-Hour Realized Volatility & Peak-to-Trough Drawdown | `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?aggregate=1&limit=72` |
| Live Onchain Spot Oracle for Swap-Price Guard & Treasury Pricing | `GET /onchain/simple/networks/solana/token_price/{mints}?include_24hr_price_change=true` |
| Autonomous New-Pool Discovery & Filtering | `GET /onchain/pools/megafilter?networks=solana&pool_created_hour_max={h}&sort=h24_volume_usd_desc&include=base_token,dex` |

---

## How Solana is used

1. **Solana Onchain Token & Pool Telemetry:** Audits SPL token mint/freeze authorities, holder distribution, top-10 wallet addresses, and Raydium / Meteora / Orca / PumpSwap liquidity pools on Solana mainnet.
2. **Live Solana Mainnet RPC + Phantom/Solflare Connect (`lib/workflows.js`, `public/app.js`):** Connects Phantom/Solflare wallets or queries any Solana Mainnet public key / Squads treasury via `getBalance` and `getTokenAccountsByOwner` to evaluate treasury runway and concentration policy.
3. **Solana Actions / Blinks (`/actions.json` + `/api/actions/guard`):** Exposes CORS-compliant Solana Actions cards returning live pre-trade safety verdicts (`EXECUTE` / `WARN_REDUCE_SIZE` / `BLOCK`), max safe order sizes, and verified Jupiter swap handoffs (`jup.ag/swap/...`).

---

## Run Locally in 15 Seconds (Zero External Dependencies)

Requires **Node.js 20+** and a CoinGecko Pro / Analyst API key (no `npm install` needed).

```bash
git clone https://github.com/webinstudio-plugins/geckoguard-agent.git
cd geckoguard-agent

# 1. Configure your CoinGecko Pro / Analyst API key
cp .env.example .env.local
# Edit .env.local -> COINGECKO_PRO_API_KEY=CG-...

# 2. Run deterministic policy & guardrail unit tests
npm test

# 3. Start the AgentOps Web Console
npm start
# Open http://127.0.0.1:3104
```

### Run the Autonomous CLI Agent Directly

```bash
# Grounded 5-step token due-diligence with verifiable citations
node cli/agent.mjs dd JUP

# Pre-trade swap guardrail (e.g., simulate a $10,000 BUY at an adverse quote of $0.28)
node cli/agent.mjs guard JUP 0.28 10000 buy

# Autonomous new-pool scout (min $25K TVL, created within last 72h)
node cli/agent.mjs scout 25000 72

# Audit any live Solana mainnet wallet / Squads multisig against treasury policy
node cli/agent.mjs treasury vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg 25 60
```

### Plug Into Claude Desktop, Claude Code, Cursor, or Codex via Stdio MCP

Add to your MCP config (`claude_desktop_config.json` / `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "geckoguard": {
      "command": "node",
      "args": ["/absolute/path/to/geckoguard-agent/mcp/server.mjs"],
      "env": {
        "COINGECKO_PRO_API_KEY": "CG-YOUR_API_KEY_HERE"
      }
    }
  }
}
```

Tools exposed over JSON-RPC 2.0 stdio:
- `solana_token_due_diligence`
- `solana_swap_price_guard`
- `solana_scout_new_pools`
- `solana_treasury_policy_check`

---

## Disclaimer & Attribution

GeckoGuard provides deterministic risk telemetry and pre-trade policy checks for informational and agent-safety automation purposes; it is not financial advice. Always verify onchain execution parameters before signing transactions.

Market & onchain data powered by [CoinGecko API](https://www.coingecko.com/en/api).
