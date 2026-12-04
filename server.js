import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ddHandler from "./api/agent-dd.js";
import swapGuardHandler from "./api/agent-swap-guard.js";
import scoutHandler from "./api/agent-scout.js";
import treasuryHandler from "./api/agent-treasury.js";
import manifestHandler from "./api/actions-manifest.js";
import actionsGuardHandler from "./api/actions-guard.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDotEnv(path.join(__dirname, ".env.local"));
loadDotEnv(path.join(__dirname, ".env"));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  const p = url.pathname;

  if (p === "/api/agent/dd" || p === "/api/agent-dd") return ddHandler(req, res);
  if (p === "/api/agent/swap-guard" || p === "/api/agent-swap-guard") return swapGuardHandler(req, res);
  if (p === "/api/agent/scout" || p === "/api/agent-scout") return scoutHandler(req, res);
  if (p === "/api/agent/treasury" || p === "/api/agent-treasury") return treasuryHandler(req, res);
  if (p === "/actions.json" || p === "/api/actions-manifest") return manifestHandler(req, res);
  if (p === "/api/actions/guard" || p === "/api/actions-guard") return actionsGuardHandler(req, res);

  const safePath = p === "/" ? "/index.html" : p;
  const fullPath = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    const indexPath = path.join(PUBLIC_DIR, "index.html");
    if (fs.existsSync(indexPath)) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(fs.readFileSync(indexPath));
      return;
    }
    res.statusCode = 404;
    res.end("Not found");
    return;
  }

  const ext = path.extname(fullPath);
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  res.end(fs.readFileSync(fullPath));
});

const PORT = Number(process.env.PORT || 3104);
server.listen(PORT, "127.0.0.1", () => {
  console.log(`GeckoGuard Agent running at http://127.0.0.1:${PORT}`);
});
