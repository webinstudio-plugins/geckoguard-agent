// Server-side CoinGecko Pro / Analyst API client with citation & latency tracing.
// Never exposes COINGECKO_PRO_API_KEY to browser clients or git.

const DEFAULT_BASE = process.env.COINGECKO_BASE_URL || "https://pro-api.coingecko.com/api/v3";
const cache = new Map();

export const KNOWN_SOLANA_TOKENS = {
  SOL: { symbol: "SOL", name: "Wrapped SOL", mint: "So11111111111111111111111111111111111111112" },
  USDC: { symbol: "USDC", name: "USD Coin", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  USDT: { symbol: "USDT", name: "Tether USD", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" },
  JUP: { symbol: "JUP", name: "Jupiter", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  BONK: { symbol: "BONK", name: "Bonk", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  WIF: { symbol: "WIF", name: "dogwifhat", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  RAY: { symbol: "RAY", name: "Raydium", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  PYTH: { symbol: "PYTH", name: "Pyth Network", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3" },
  JITOSOL: { symbol: "JitoSOL", name: "Jito Staked SOL", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn" },
  MSOL: { symbol: "mSOL", name: "Marinade Staked SOL", mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So" },
};

export const STABLECOIN_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",  // USDS
]);

export function resolveMintInput(input) {
  const raw = String(input || "").trim();
  if (!raw) return KNOWN_SOLANA_TOKENS.JUP.mint;
  const upper = raw.toUpperCase();
  if (KNOWN_SOLANA_TOKENS[upper]) return KNOWN_SOLANA_TOKENS[upper].mint;
  if (/^[1-9A-HJ-NP-Za-km-z]{32,48}$/.test(raw)) return raw;
  throw new Error(`Unsupported ticker or invalid Solana mint address: ${raw}`);
}

export function getApiKey() {
  const key = process.env.COINGECKO_PRO_API_KEY || "";
  if (!key) {
    throw new Error(
      "Missing COINGECKO_PRO_API_KEY environment variable. Add it to .env.local or Vercel Environment Variables."
    );
  }
  return key;
}

export async function cgFetch(path, ttlMs = 45_000) {
  const start = Date.now();
  const cached = cache.get(path);
  if (cached && start - cached.ts < ttlMs) {
    return {
      data: cached.data,
      cached: true,
      endpoint: path,
      fetchedAt: new Date(cached.ts).toISOString(),
      latencyMs: 0,
    };
  }

  const key = getApiKey();
  const res = await fetch(`${DEFAULT_BASE}${path}`, {
    headers: {
      "x-cg-pro-api-key": key,
      accept: "application/json",
    },
  });

  const latencyMs = Date.now() - start;
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(`CoinGecko API ${res.status} on ${path}: ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  cache.set(path, { ts: Date.now(), data });
  return {
    data,
    cached: false,
    endpoint: path,
    fetchedAt: new Date().toISOString(),
    latencyMs,
  };
}

export function buildIncludedMap(included = []) {
  const map = new Map();
  for (const item of included) {
    if (!item) continue;
    if (item.type === "token") map.set(item.id, item.attributes || {});
    if (item.type === "dex") map.set(`dex:${item.id}`, item.attributes || {});
  }
  return map;
}

export function extractSolanaMint(relObj) {
  const raw = relObj?.data?.id || "";
  return raw.startsWith("solana_") ? raw.slice("solana_".length) : raw;
}

export function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

export async function readBodyJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body.trim()) return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}
