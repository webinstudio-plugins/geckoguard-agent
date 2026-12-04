'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) =>
  String(value ?? '—').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#${name}"></use></svg>`;
const views = {
  dd: {
    tab: 'Due-Diligence',
    title: 'Due-diligence workspace',
    description: 'Verify token security, liquidity and execution risk against grounded evidence.',
    icon: 'shield',
    endpoint: 'dd',
  },
  guard: {
    tab: 'Swap Guard',
    title: 'Swap guard',
    description: 'Check your execution quote against the live oracle and pool depth.',
    icon: 'swap',
    endpoint: 'swap-guard',
  },
  scout: {
    tab: 'Pool Scout',
    title: 'Pool scout',
    description: 'Screen newly created Solana pools against your liquidity and security policy.',
    icon: 'radar',
    endpoint: 'scout',
  },
  treasury: {
    tab: 'Treasury & MCP',
    title: 'Treasury & MCP',
    description: 'Inspect mainnet holdings, treasury limits and proposed rebalances.',
    icon: 'terminal',
    endpoint: 'treasury',
  },
};
const tokens = ['JUP', 'BONK', 'WIF', 'RAY', 'PYTH', 'JitoSOL'];
const sampleWallet = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg';
const ddRules = [
  ['mint_authority', 'Mint Authority Revoked', 'lock'],
  ['freeze_authority', 'Freeze Authority Revoked', 'shield'],
  ['liquidity_depth', 'Primary DEX Liquidity Depth', 'stack'],
  ['slippage_10k', '$10K Trade Execution Impact', 'swap'],
  ['gt_security_score', 'CoinGecko GT Security Score', 'aim'],
  ['holder_concentration', 'Top-10 Holder Concentration', 'users'],
];
const ddSteps = [
  'fetch_token_info',
  'fetch_top_holders',
  'fetch_token_pools',
  'fetch_pool_ohlcv',
  'synthesize_grounded_verdict',
];
const ruleThresholds = {
  mint_authority: 'Mint authority must be revoked',
  freeze_authority: 'Freeze authority must be revoked',
  liquidity_depth: 'At least $250,000 in the deepest pool',
  slippage_10k: 'At most 1.5% estimated impact',
  gt_security_score: 'GT score of 75 or higher',
  holder_concentration: 'Top 10 wallets hold at most 45%',
};
const sessionKey = 'geckoguard.run-feed.v1';
function restoreFeed() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(sessionKey) || '[]');
    return saved
      .filter((r) => Number.isSafeInteger(r.seq) && Object.hasOwn(views, r.view) && r.values)
      .map((r) =>
        r.pending ? { ...r, pending: false, error: 'The page closed before this run returned.' } : r,
      );
  } catch {
    return [];
  }
}
const historyRuns = restoreFeed();
function saveFeed() {
  try {
    sessionStorage.setItem(sessionKey, JSON.stringify(historyRuns));
  } catch {
    /* The full feed remains in memory when browser storage is unavailable. */
  }
}
const selected = {};
const urlParams = new URLSearchParams(location.search);
const knownView = (name) => Object.hasOwn(views, name || '');
let view = knownView(urlParams.get('view')) ? urlParams.get('view') : 'dd';
let wallet = '';
let chosenFeed = 'trace';
let runSequence = historyRuns.reduce((max, r) => Math.max(max, r.seq), 0);
let toastTimer;
const num = (n, digits = 2) =>
  Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: digits }) : '—';
function usd(n, compact = false) {
  if (!Number.isFinite(n)) return '—';
  if (compact && Math.abs(n) >= 1e6)
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      notation: 'compact',
      maximumFractionDigits: 2,
    }).format(n);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: n > 0 && n < 1 ? Math.min(15, Math.ceil(-Math.log10(n)) + 4) : 2,
  }).format(n);
}

const pct = (n, sign = false) => (Number.isFinite(n) ? `${sign && n > 0 ? '+' : ''}${num(n, 3)}%` : '—');
const short = (s) => (s && s.length > 17 ? s.slice(0, 7) + '…' + s.slice(-5) : s);
const utc = (t) =>
  t && Number.isFinite(Date.parse(t))
    ? new Date(t).toISOString().replace('T', ' ').replace('Z', ' UTC')
    : 'Unreported';
const now = () => new Date().toISOString();
const timeOnly = (t) => utc(t).slice(11, 19);
const mono = (v) => `<span class="mono">${esc(v)}</span>`;
function tone(value) {
  if (['PASS', 'EXECUTE', 'APPROVE', 'COMPLIANT'].includes(value)) return 'good';
  if (['WARN', 'WARN_REDUCE_SIZE', 'WATCH', 'CAUTION'].includes(value)) return 'warn';
  if (['BLOCK', 'REJECT', 'DROP', 'FAIL', 'POLICY_BREACH', 'BREACH'].includes(value)) return 'bad';
  return 'neutral';
}
const badge = (v) => `<span class="badge ${tone(v)}"><i></i>${esc(v)}</span>`;
const proof = (id, seq) =>
  `<button class="proof" type="button" data-proof="${esc(id)}" ${seq ? `data-seq="${seq}"` : ''} aria-label="Inspect citation ${esc(id)}">[${esc(id)}]</button>`;
const presets = (active, rail = false) =>
  `<div class="presets ${rail ? 'rail-presets' : ''}">${tokens.map((t) => `<button type="button" class="${t.toUpperCase() === String(active).toUpperCase() ? 'chosen' : ''}" data-token="${t}">${t}</button>`).join('')}</div>`;
const sectionHead = (name, ico, end = '') =>
  `<div class="section-head"><h2>${icon(ico)}${name}</h2>${end}</div>`;
const empty = (msg) => `<p class="empty">${esc(msg)}</p>`;
const primary = (label) => `<button class="primary" type="submit">${icon('play')}${label}</button>`;
const numericField = (name, label, value, min, max, step = 'any') =>
  `<label>${label}<input type="number" name="${name}" value="${value}" min="${min}" ${max == null ? '' : `max="${max}"`} step="${step}" required></label>`;
const mintInput = (id) =>
  `<div class="input-icon">${icon('search')}<input id="${id}" name="mint" aria-label="Ticker or Solana mint address" placeholder="Ticker or Solana mint address" maxlength="64" autocomplete="off" spellcheck="false" required></div>`;
function buildForms() {
  $('#forms').innerHTML = `
  <form id="form-dd" class="card form-card">
    ${sectionHead('Audit target', 'aim', '<span class="quiet">Token / Mint</span>')}
    <div class="form-inner"><div class="run-line">${mintInput('dd-mint')}${primary('Run Grounded Audit')}</div><div class="preset-row"><span>Quick select</span><div id="dd-presets"></div></div></div>
  </form>
  <form id="form-guard" class="card form-card">
    ${sectionHead('Pre-trade simulator', 'sliders')}
    <div class="form-inner field-grid"><label>Token / Mint${mintInput('guard-mint')}</label><label>Trade side<select name="side"><option value="buy">BUY</option><option value="sell">SELL</option></select></label>${numericField('tradeSizeUsd', 'Trade size · USD', 5000, 0.000001)}
    <label class="wide">Proposed execution quote · USD<input type="number" name="quotedPriceUsd" min="0" step="any" placeholder="Use live spot price"></label>
    <div class="quick-actions wide" id="stress"><button type="button" data-stress="0">Fair Spot Quote</button><button type="button" data-stress="4">+4% Bad Quote</button><button type="button" data-stress="10">+10% MEV/Stale Quote</button></div>
    <details class="policy wide"><summary>Policy thresholds</summary><div class="field-grid two">${numericField('maxDeviationPct', 'Max deviation · %', 2, 0, 100)}${numericField('maxImpactPct', 'Max impact · %', 2.5, 0.05, 50)}${numericField('minLiquidityUsd', 'Min liquidity · USD', 50000, 0)}${numericField('minGtScore', 'Min GT score', 55, 0, 100)}</div></details>
    <div class="wide">${primary('Run Swap Guard')}</div></div>
  </form>
  <form id="form-scout" class="card form-card">${sectionHead('Screening policy', 'radar')}<div class="form-inner field-grid two">
    ${numericField('minReserveUsd', 'Min liquidity · USD', 25000, 1)}${numericField('maxAgeHours', 'Max pool age · hours', 72, 1, 336, 1)}<div class="wide">${primary('Run Autonomous Scout')}</div></div></form>
  <form id="form-treasury" class="card form-card">${sectionHead('Wallet policy audit', 'wallet')}<div class="form-inner field-grid two">
    <label class="wide">Wallet or Squads treasury address<input name="walletAddress" placeholder="Solana mainnet public key" pattern="[1-9A-HJ-NP-Za-km-z]{32,48}" autocomplete="off" spellcheck="false" required></label>
    <div class="quick-actions wide"><button type="button" id="use-wallet">Use Connected Wallet</button><button type="button" id="sample">Load Sample Mainnet Wallet</button></div>
    ${numericField('minStablecoinPct', 'Min stablecoin allocation · %', 25, 0, 100)}${numericField('maxSingleAssetPct', 'Max single asset · %', 60, 0, 100)}<div class="wide">${primary('Audit Treasury Policy')}</div></div></form>`;
  $('#dd-mint').value = $('#guard-mint').value = urlParams.get('mint')?.trim() || 'JUP';
  const amount = Number(urlParams.get('amountUsd'));
  if (amount > 0 && Number.isFinite(amount)) $('#form-guard').elements.tradeSizeUsd.value = amount;
}

function sphere() {
  const meridians = [-54, -38, -20, 0, 20, 38, 54]
    .map((w) => `<path d="M63 3 C${63 + w * 1.4} 24 ${63 + w * 1.4} 102 63 123"/>`)
    .join('');
  const parallels = [-43, -23, 0, 23, 43]
    .map(
      (y) =>
        `<ellipse cx="63" cy="${63 + y}" rx="${Math.sqrt(3600 - y * y)}" ry="${Math.sqrt(3600 - y * y) * 0.2}"/>`,
    )
    .join('');
  return `<svg class="sphere" viewBox="0 0 126 126" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="0.9" transform="rotate(-28 63 63)"><circle cx="63" cy="63" r="60"/>${meridians}${parallels}</g></svg>`;
}
function gauge(score, label) {
  const ticks = Array.from({ length: 45 }, (_, i) => {
    const a = Math.PI * (1 - i / 44),
      x = (r) => (126 + r * Math.cos(a)).toFixed(2),
      y = (r) => (118 - r * Math.sin(a)).toFixed(2);
    return `<path d="M${x(92)} ${y(92)} L${x(i % 11 === 0 ? 84 : 88)} ${y(i % 11 === 0 ? 84 : 88)}"/>`;
  }).join('');
  return `<div class="gauge"><svg viewBox="0 0 252 141" role="img" aria-label="${label} ${score ?? 'unavailable'}"><path class="gauge-track" d="M16 118a110 110 0 0 1 220 0" pathLength="100"/>${score == null ? '' : `<path class="gauge-fill" d="M16 118a110 110 0 0 1 220 0" pathLength="100" stroke-dasharray="${Math.max(0, Math.min(100, score))} 101"/>`}<g class="ticks">${ticks}</g><g class="gauge-labels"><text x="12" y="138">0</text><text x="239" y="138" text-anchor="end">100</text></g></svg><div class="gauge-value"><strong class="mono">${score ?? '—'}</strong><span>${label}</span></div></div>`;
}
function getStats(run) {
  const d = run?.data;
  const checks = d?.checks || d?.rules || d?.candidates || [];
  const passed = checks.filter((c) => (c.status || c.action) === 'PASS').length;
  return {
    passed: d ? passed : null,
    total: checks.length,
    score: d?.safetyScore ?? (checks.length ? Math.round((100 * passed) / checks.length) : null),
    verdict: d?.verdict || d?.decision || d?.overallStatus || (d ? 'Screened' : null),
  };
}
function renderRail() {
  const run = selected[view],
    d = run?.data;
  const { passed, total, score, verdict } = getStats(run);
  const state = verdict || (run?.pending ? 'Running' : run?.error ? 'Unavailable' : 'Standby');
  const target = view === 'guard' ? $('#guard-mint').value : $('#dd-mint').value;
  $('#overview').innerHTML =
    `${sphere()}<div class="rail-top"><span class="rail-eyebrow">${icon('grid')} AgentOps</span><span class="rail-light"></span></div><h2>Agent overview</h2><p class="rail-workflow">${esc(views[view].tab)} agent</p>
    <div class="rail-verdict">${badge(state)}${d?.token?.symbol || d?.symbol ? `<span>${esc(d.token?.symbol || d.symbol)}</span>` : ''}</div>
    ${gauge(score, view === 'dd' ? 'Safety score' : 'Pass rate · %')}
    <div class="rail-stats"><div><strong>${passed == null ? '—' : `${passed}<small>/${total}</small>`}</strong><span>Checks passed</span></div><div><strong>${d?.citations?.length ?? '—'}</strong><span>Citations</span></div><div><strong>${num(d?.totalLatencyMs)}<small> ms</small></strong><span>Run latency</span></div></div>
    <div class="rail-bottom"><span>Token presets</span>${presets(target, true)}</div>`;
  $('#execution').innerHTML =
    `<div class="trace-title"><h2>${icon('pulse')} Agent activity</h2><span class="rail-light"></span></div><div class="feed-tabs"><button data-feed="trace" aria-pressed="${chosenFeed === 'trace'}">Execution trace</button><button data-feed="runs" aria-pressed="${chosenFeed === 'runs'}">Run feed <small>${historyRuns.length}</small></button></div>${chosenFeed === 'trace' ? traceContent(run) : feedContent()}`;
  $('#latency').innerHTML =
    icon('pulse') + (d ? mono(num(d.totalLatencyMs) + ' ms') : run?.pending ? 'Running' : 'Idle');
}
function traceContent(run) {
  const d = run?.data;
  let steps = d?.trace;
  const showPlan = !steps && view === 'dd';
  if (showPlan) steps = ddSteps.map((tool) => ({ tool }));
  if (!steps && d)
    steps = d.citations.map((c) => ({
      tool: c.id,
      summary: c.endpoint,
      status: c.cached ? 'Cached' : 'Source',
      latencyMs: c.latencyMs,
    }));
  if (!steps)
    return `<p class="rail-empty">${run?.pending ? 'Waiting for the workflow response.' : 'Tool evidence appears after a run.'}</p>`;
  return `<div class="trace-caption">${showPlan ? 'Workflow steps · awaiting trace' : d.trace ? 'Returned tool trace' : 'Returned sources'}</div><ol class="trace">${steps.map((s) => `<li class="${showPlan ? 'planned' : ''}"><span class="trace-dot">${!showPlan && s.status === 'OK' ? icon('check') : ''}</span><div><code>${esc(s.tool)}</code><small>${showPlan ? '' : esc(s.status) + (d.trace ? '' : ' · ' + esc(s.summary))}</small></div><span class="mono">${Number.isFinite(s.latencyMs) ? num(s.latencyMs) + ' ms' : ''}</span></li>`).join('')}</ol>`;
}
function feedContent() {
  if (!historyRuns.length) return '<p class="rail-empty">Your session runs appear here.</p>';
  return `<div class="feed-list">${[...historyRuns]
    .reverse()
    .map(
      (r) =>
        `<button data-run="${r.seq}" class="${selected[view] === r ? 'active' : ''}"><span>${esc(views[r.view].tab)} · ${esc(short(r.target))}<small>${timeOnly(r.started)} UTC</small></span><b>${esc(r.data?.verdict || r.data?.decision || r.data?.overallStatus || (r.pending ? 'Running' : r.error ? 'Failed' : 'Screened'))}</b></button>`,
    )
    .join('')}</div>`;
}

function tiles(items) {
  return `<div class="tiles">${items
    .map(
      ([label, value, note, ico, citation, trend]) => `
    <section class="card tile">
      <div class="tile-top"><span class="tile-icon">${icon(ico)}</span>${citation || ''}</div>
      <h3>${esc(label)}</h3>
      <div class="tile-number"><strong class="tile-value mono">${esc(value)}</strong>${trend || ''}</div>
      <p>${note}</p>
    </section>`,
    )
    .join('')}</div>`;
}
function priceTrend(candles) {
  const prices = candles.map((c) => c.close).filter(Number.isFinite);
  if (prices.length < 2) return '';
  const high = Math.max(...prices),
    low = Math.min(...prices);
  const points = prices
    .map((p, i) => {
      const x = 2 + (74 * i) / (prices.length - 1);
      const y = high === low ? 12 : 22 - (20 * (p - low)) / (high - low);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
  return `<a class="price-trend" href="#hourly-chart" aria-label="Inspect hourly closing prices"><svg viewBox="0 0 78 26" aria-hidden="true"><polyline points="${points}"/></svg></a>`;
}
function table(headers, rows, cls = '') {
  return `<table class="data-table ${cls}"><thead><tr>${headers.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((cells) => `<tr>${cells.map((c, i) => `<td data-label="${esc(headers[i])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function renderDD(d) {
  const m = d?.metrics,
    t = d?.token;
  const tilesHtml = tiles([
    [
      'Live price',
      usd(t?.priceUsd),
      t ? `${mono(pct(t.change24hPct, true))} over 24h` : '24h price change',
      'chart',
      d && proof('C5'),
      d && priceTrend(d.candles),
    ],
    [
      'Deepest pool TVL',
      usd(m?.topPoolReserveUsd, true),
      m ? `${mono(pct(m.impact10kPct))} impact on $10K` : 'Estimated impact on $10K',
      'stack',
      d && proof('C3'),
    ],
    [
      'Max safe order',
      usd(m?.maxSafeOrderUsd, true),
      m
        ? `≤ 1.5% impact · 72h drawdown ${mono(pct(m.maxDrawdown72hPct))}<br>Annualized volatility ${mono(pct(m.realizedVol72hPct))}`
        : '≤ 1.5% estimated impact',
      'shield',
      d && proof('C3'),
    ],
  ]);
  const checks = d?.checks || ddRules.map(([id, label]) => ({ id, label }));
  const matrix = table(
    ['Policy rule', d ? 'Observed data' : 'Pass threshold', 'Status', 'Proof'],
    checks.map((c) => [
      `<span class="rule-name">${icon(ddRules.find((rule) => rule[0] === c.id)?.[2] || 'list')}${esc(c.label)}</span>`,
      esc(d ? c.value : ruleThresholds[c.id]),
      d ? badge(c.status) : '<span class="idle-status">Unscored</span>',
      d ? proof(c.citationId) : '<span class="dash">—</span>',
    ]),
    'matrix',
  );
  const memo = d?.memoFindings
    ?.map(
      (f) =>
        `<article class="finding"><h3>${esc(f.section)}</h3><p>${esc(f.text)} ${f.citations.map((id) => proof(id)).join(' ')}</p></article>`,
    )
    .join('');
  const holders = d?.topHolders?.length
    ? table(
        ['Wallet', 'Supply', 'Value'],
        d.topHolders.map((h) => [
          `<span class="mono" title="${esc(h.address)}">${esc(h.label || short(h.address))}</span>`,
          mono(pct(h.percentage)),
          mono(usd(h.valueUsd, true)),
        ]),
      )
    : empty(d ? 'No indexed holder records.' : 'Holder distribution appears after the audit.');
  const pools = d?.pools?.length
    ? table(
        ['Pool / DEX', 'TVL', '24h volume'],
        d.pools.map((p) => [
          `<strong>${esc(p.name)}</strong><small>${esc(p.dexName)}</small>`,
          mono(usd(p.reserveUsd, true)),
          mono(usd(p.vol24h, true)),
        ]),
      )
    : empty(d ? 'No indexed pools returned.' : 'DEX venues appear after the audit.');
  return `${tilesHtml}<section class="card">${sectionHead('Policy verification matrix', 'list', '<span class="section-tag">6 rules</span>')}${matrix}</section>
    <section class="card">${sectionHead('Price & drawdown', 'chart', '<span class="section-tag">72H · Hourly</span>')}<div id="hourly-chart">${chart(d?.candles || [], m)}</div></section>
    <section class="card">${sectionHead('Due-diligence memo', 'file', d ? `<span class="quiet">${esc(t.symbol)} · ${esc(timeOnly(d.executedAt))} UTC</span>` : '')}<div class="memo">${memo || empty('The audit links each finding to its source proof.')}</div></section>
    <div class="split"><section class="card">${sectionHead('Top holders', 'users', d ? proof('C2') : '')}${holders}</section><section class="card">${sectionHead('Indexed pools', 'stack', d ? proof('C3') : '')}${pools}</section></div>`;
}
function chart(candles, metrics) {
  const series = candles.filter((c) => [c.ts, c.close, c.low, c.high].every(Number.isFinite)).slice(-72);
  const legend = `<div class="chart-meta"><span><i class="legend-line"></i>Close price</span><span><i class="legend-line dd-line"></i>Drawdown</span></div>`;
  const summary = `<div class="chart-foot"><span>Annualized volatility <b class="mono">${pct(metrics?.realizedVol72hPct)}</b></span><span>Max drawdown <b class="mono">${pct(metrics?.maxDrawdown72hPct)}</b></span>${metrics ? proof('C4') : ''}</div>`;
  if (!series.length)
    return legend + empty('Hourly prices appear when the primary pool returns candles.') + summary;
  const times = series.map((c) => c.ts),
    prices = series.map((c) => c.close);
  let peak = 0;
  const drops = series.map((c) => {
    peak = Math.max(peak, c.high);
    return peak > 0 ? 100 * (c.low / peak - 1) : 0;
  });
  const max = Math.max(...prices),
    min = Math.min(...prices),
    lowDrop = Math.min(-0.01, ...drops);
  const width = matchMedia('(max-width:650px)').matches ? 390 : 824;
  const start = 18,
    end = width - 78;
  const x = (i) =>
    start + ((times[i] - times[0]) / Math.max(1, times.at(-1) - times[0])) * (end - start);
  const py = (p) => (max === min ? 72 : 115 - ((p - min) / (max - min)) * 90);
  const dy = (p) => 143 + (31 * p) / lowDrop;
  const points = (arr, fn) => arr.map((v, i) => `${x(i).toFixed(2)},${fn(v).toFixed(2)}`).join(' ');
  const grid = [25, 70, 115, 143, 174].map((y) => `<path d="M${start} ${y}H${end}"/>`).join('');
  const axisUsd = (n) =>
    Math.abs(n) > 0 && (Math.abs(n) < 1e-5 || Math.abs(n) >= 1e7)
      ? '$' + n.toExponential(2)
      : '$' + num(n, 7);
  return (
    legend +
    `<svg class="price-chart" viewBox="0 0 ${width} 204" role="img" aria-label="Hourly closing price and drawdown, ${series.length} candles"><g class="chart-grid">${grid}</g><g class="chart-axis"><text x="${end + 6}" y="29">${esc(axisUsd(max))}</text><text x="${end + 6}" y="118">${esc(axisUsd(min))}</text><text x="${end + 6}" y="147">0%</text><text x="${end + 6}" y="178">${pct(lowDrop)}</text><text x="${start}" y="198">${esc(utc(new Date(times[0]).toISOString()).slice(5, 16))} UTC</text><text x="${end}" y="198" text-anchor="end">${esc(utc(new Date(times.at(-1)).toISOString()).slice(5, 16))} UTC</text></g>
    <polyline points="${points(prices, py)}" class="close-line"/><polyline points="${points(drops, dy)}" class="draw-line"/>${series.map((c, i) => `<circle class="chart-point" cx="${x(i)}" cy="${py(c.close)}" r="3.5"><title>${esc(utc(new Date(c.ts).toISOString()))} · Open ${usd(c.open)} · High ${usd(c.high)} · Low ${usd(c.low)} · Close ${usd(c.close)} · Volume ${usd(c.volumeUsd)} · Drawdown ${pct(drops[i])}</title></circle>`).join('')}</svg>` +
    summary
  );
}

function renderGuard(run) {
  const d = run?.data;
  if (!d)
    return `<section class="card">${sectionHead('Guardrail decision', 'shield')}${empty('Run the simulator to evaluate oracle deviation, pool depth and token security.')}</section>`;
  const rules = table(
    ['Policy rule', 'Threshold', 'Observed', 'Status'],
    d.rules.map((r) => [esc(r.rule), esc(r.threshold), esc(r.observed), badge(r.status)]),
  );
  const route =
    d.decision === 'EXECUTE' && /^https:\/\/jup\.ag\/swap\//.test(d.jupiterUrl)
      ? `<a class="action-link" href="${esc(d.jupiterUrl)}" target="_blank" rel="noopener noreferrer">Open Safe Jupiter Route ↗</a>`
      : '';
  return `<section class="card decision ${tone(d.decision)}"><div class="decision-top"><span>${icon('shield')} Guardrail decision</span>${badge(d.decision)}</div><p>${esc(d.reason)}</p><div class="decision-bottom"><span>${esc(d.symbol)} · ${esc(d.side.toUpperCase())} ${mono(usd(d.tradeSizeUsd))}</span>${route}</div></section>
  ${tiles([
    [
      'Adverse deviation',
      pct(d.adverseDeviationPct, true),
      mono(num(d.adverseDeviationBps) + ' bps') + ' vs oracle',
      'chart',
      proof('G1'),
    ],
    [
      'Estimated impact',
      pct(d.estImpactPct),
      esc(d.topPoolDex) + ' · ' + mono(usd(d.topPoolReserveUsd, true)) + ' TVL',
      'stack',
      proof('G2'),
    ],
    ['Max safe order', usd(d.maxSafeOrderUsd, true), 'At selected impact limit', 'shield'],
  ])}
  <section class="card">${sectionHead('Pre-trade policy checks', 'list', proof('G3'))}<div class="quote-pair">Oracle ${mono(usd(d.marketPriceUsd))} <span>·</span> Quote ${mono(usd(d.quotedPriceUsd))}</div>${rules}</section>
  <section class="card">${sectionHead('Live Solana Blink preview', 'link', run.blink ? '<button type="button" class="soft" data-copy="blink">Copy JSON</button>' : '')}<p class="inset-note">The Action uses the selected mint and size with its own spot quote and default policy.</p>${run.blink ? `<h3 class="inset-title">${esc(run.blink.title)}</h3><p class="inset-note">${esc(run.blink.description)}</p><pre id="blink">${esc(JSON.stringify(run.blink, null, 2))}</pre>` : run.blinkError ? `<div class="inset-note">${esc(run.blinkError)} <button class="soft" data-blink="${run.seq}">Retry preview</button></div>` : empty('Loading Action metadata…')}</section>`;
}
function renderScout(d) {
  const s = d?.summary;
  const cards = tiles([
    ['Passed', num(s?.passed), 'Meets policy', 'shield'],
    ['Watch', num(s?.watch), 'Needs review', 'radar'],
    ['Dropped', num(s?.dropped), 'Outside policy', 'sliders'],
  ]);
  const rows = d?.candidates?.map((c) => [
    `<strong>${esc(c.name)}</strong><small>${esc(c.dexName)}</small>`,
    mono(usd(c.reserveUsd, true)),
    mono(usd(c.vol24h, true)),
    mono(num(c.gtScore)),
    `Mint · ${esc(c.mintAuthority)}<small>Freeze · ${esc(c.freezeAuthority)}</small>`,
    badge(c.action),
    esc(c.reasons.join(' · ')),
    c.baseMint
      ? `<button type="button" class="deep-audit" data-audit="${esc(c.baseMint)}">Deep Audit →</button>`
      : '—',
  ]);
  return (
    cards +
    `<section class="card">${sectionHead('Pool candidates', 'radar', s ? `<span class="section-tag">${num(s.scanned)} scanned</span>` : '')}${rows?.length ? table(['Pool / DEX', 'Liquidity', '24h volume', 'GT score', 'Authority', 'Decision', 'Policy reason', 'Audit'], rows, 'scout-table') : empty(s ? 'No pools returned for this window.' : 'Run the scout to inspect newly indexed pools.')}</section>`
  );
}
function renderTreasury(d) {
  if (!d)
    return `<section class="card">${sectionHead('Treasury policy result', 'shield')}${empty('Audit a wallet to inspect priced holdings, policy checks and rebalance drafts.')}</section>`;
  return `<section class="card decision ${tone(d.overallStatus)}"><div class="decision-top"><span>${icon('wallet')} Treasury policy</span>${badge(d.overallStatus)}</div><p class="mono break">${esc(d.walletAddress)}</p><div class="decision-bottom"><span>Priced holdings <b class="mono">${usd(d.totalValueUsd)}</b></span><span>Stablecoins <b class="mono">${usd(d.stablecoinValueUsd)} · ${pct(d.stablecoinPct)}</b></span></div></section>
    <section class="card">${sectionHead('Policy checks', 'list')}${table(
      ['Policy', 'Observed', 'Status'],
      d.checks.map((c) => [esc(c.policy), esc(c.detail), badge(c.status)]),
    )}</section>
    <section class="card">${sectionHead('Priced holdings', 'stack', d.citations.map((c) => proof(c.id)).join(' '))}${
      d.holdings.length
        ? table(
            ['Asset / mint', 'Balance', 'Price', 'Value', 'Weight'],
            d.holdings.map((h) => [
              `<strong>${esc(h.symbol)}</strong><small class="mono" title="${esc(h.mint)}">${esc(short(h.mint))}</small>`,
              mono(num(h.amount, 6)),
              mono(usd(h.priceUsd)),
              mono(usd(h.valueUsd)),
              mono(pct(h.weightPct)),
            ]),
          )
        : empty('No priced holdings were returned for this wallet.')
    }</section>
    <section class="card">${sectionHead('Auto-drafted rebalance actions', 'swap')}${d.draftRebalanceActions.length ? d.draftRebalanceActions.map((a) => `<article class="finding"><h3>${esc(a.type)}</h3><p>${esc(a.rationale)}</p><small class="mono">${esc(a.fromSymbol)} → ${esc(a.toSymbol)} · ${usd(a.amountUsd)}</small></article>`).join('') : empty('No rebalance actions were drafted.')}</section>`;
}
function integration() {
  const config = JSON.stringify(
    {
      mcpServers: {
        geckoguard: { command: 'node', args: ['/absolute/path/to/geckoguard-agent/mcp/server.mjs'] },
      },
    },
    null,
    2,
  );
  const specs = [
    ['solana_token_due_diligence', 'mint (required)'],
    [
      'solana_swap_price_guard',
      'mint (required), side, tradeSizeUsd, quotedPriceUsd, maxDeviationPct, maxImpactPct',
    ],
    ['solana_scout_new_pools', 'minReserveUsd, maxAgeHours'],
    ['solana_treasury_policy_check', 'walletAddress, minStablecoinPct, maxSingleAssetPct'],
  ];
  const block = (title, id, code) =>
    `<div class="code-head"><h3>${title}</h3><button class="soft" data-copy="${id}">${icon('copy')}Copy</button></div><pre id="${id}">${esc(code)}</pre>`;
  return `<section class="card">${sectionHead('Developer integration', 'terminal', '<span class="section-tag">stdio MCP</span>')}<div class="integration-body"><p>Use your checkout’s absolute server path in Claude Desktop, Claude Code or Cursor.</p>
    ${block('Claude Desktop / Cursor · JSON', 'config', config)}<small>claude_desktop_config.json · .cursor/mcp.json · Claude Code .mcp.json</small>
    ${block('Claude Code · from the project directory', 'claude-code', 'claude mcp add geckoguard -- node mcp/server.mjs')}
    <h3>Available MCP tools</h3>${specs.map(([name, args]) => `<div class="spec"><code>${name}</code><small>${args}</small></div>`).join('')}
    <h3>CLI commands</h3>${['dd JUP', 'guard JUP', 'scout 25000 72', 'treasury ' + sampleWallet].map((cmd, i) => `<div class="cli-row"><code id="cli-${i}">node cli/agent.mjs ${cmd}</code><button class="soft" data-copy="cli-${i}" aria-label="Copy ${cmd.split(' ')[0]} command">${icon('copy')}</button></div>`).join('')}</div></section>`;
}

function sourceEntries(run) {
  const d = run.data;
  if (!d) return [];
  const entries = (d.citations || []).flatMap((c) => {
    if (c.id === 'S2')
      return [...new Set(d.candidates.map((p) => p.baseMint).filter(Boolean))]
        .slice(0, 8)
        .map((m) => ({ ...c, endpoint: '/onchain/networks/solana/tokens/' + m + '/info' }));
    if (c.id === 'T1')
      return ['getBalance', 'getTokenAccountsByOwner'].map((method) => ({
        ...c,
        endpoint: 'Solana Mainnet RPC · ' + method,
      }));
    return c.endpoint === 'none' ? [] : [c];
  });
  if (run.blink) entries.push({ endpoint: run.blinkPath, id: 'Action' });
  return entries;
}
function renderEvidence() {
  const entries = historyRuns.flatMap((r) => sourceEntries(r).map((c) => ({ run: r, c })));
  $('#log-count').textContent = entries.length + ' entries';
  $('#log-body').innerHTML = entries.length
    ? table(
        ['Run / source', 'Endpoint or RPC method', 'Fetched · UTC', 'Evidence'],
        entries
          .reverse()
          .map(({ run, c }) => [
            esc(views[run.view].tab) + '<small>' + esc(run.data.runId) + '</small>',
            `<code>${esc(c.endpoint)}</code>`,
            mono(c.fetchedAt ? utc(c.fetchedAt) : 'Unreported'),
            c.id === 'Action' ? 'Blink JSON' : proof(c.id, run.seq),
          ]),
      )
    : empty('Endpoint records appear when a workflow returns source evidence.');
}
let inspectorTrigger;
function inspect(btn) {
  const run = btn.dataset.seq
    ? historyRuns.find((r) => r.seq === Number(btn.dataset.seq))
    : selected[view];
  const c = run?.data?.citations?.find((i) => i.id === btn.dataset.proof);
  if (!c) return;
  $('#inspector')?.remove();
  inspectorTrigger = btn;
  const section = document.createElement('section');
  section.id = 'inspector';
  section.className = 'inspector';
  section.tabIndex = -1;
  section.setAttribute('aria-label', 'Verifiable Evidence Inspector');
  const step = run.data.trace?.find((s) => s.tool === c.tool);
  const status =
    step?.status === 'PARTIAL' || c.endpoint === 'none'
      ? 'Partial evidence'
      : c.cached
        ? 'Cached response'
        : 'Returned source';
  section.innerHTML = `${sectionHead('Verifiable Evidence Inspector', 'link', '<button class="soft" data-close>Close</button>')}<div class="inspector-body"><div class="proof-meta"><b>[${esc(c.id)}]</b><span>${esc(c.tool || views[run.view].tab)}</span><span>${status}</span></div><dl><dt>Endpoint</dt><dd><code>${esc(c.endpoint)}</code></dd><dt>Fetched at</dt><dd class="mono">${esc(utc(c.fetchedAt))}</dd><dt>Latency</dt><dd class="mono">${Number.isFinite(c.latencyMs) ? num(c.latencyMs) + ' ms' : 'Unreported'}</dd></dl><h3>${c.proof ? 'Raw JSON proof' : 'Source metadata'}</h3><pre>${esc(JSON.stringify(c.proof ?? c, null, 2))}</pre></div>`;
  const anchor = btn.closest('#evidence,.card') || $('#results');
  anchor.after(section);
  section.focus({ preventScroll: true });
  section.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}
function closeInspector() {
  $('#inspector')?.remove();
  if (inspectorTrigger?.isConnected) inspectorTrigger.focus({ preventScroll: true });
}
function render() {
  $('#inspector')?.remove();
  const run = selected[view],
    d = run?.data;
  const item = views[view];
  document.title = item.tab + ' · GeckoGuard';
  for (const tab of $('#navigation').children) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('#workspace-heading').innerHTML = `<div><h1>${item.title}</h1><p>${item.description}</p></div>`;
  $('#form-dd .quiet').innerHTML = d?.token
    ? `${esc(d.token.name)} · <span class="mono" title="${esc(d.token.mint)}">${esc(short(d.token.mint))}</span>`
    : 'Token / Mint';
  Object.keys(views).forEach((key) => ($('#form-' + key).hidden = key !== view));
  $('#dd-presets').innerHTML = presets($('#dd-mint').value);
  const note = $('#notice');
  note.innerHTML = run?.pending
    ? `<div class="status-note">${icon('pulse')}<span>Running ${esc(item.tab)} · ${esc(short(run.target))}</span></div>`
    : run?.error
      ? `<div class="status-note">${icon('info')}<span><b>Run unavailable.</b> ${esc(run.error)}</span><button type="button" data-retry>Retry ${icon('arrow')}</button></div>`
      : '';
  const activeForm = $('#form-' + view);
  activeForm.querySelector('[type=submit]').disabled = Boolean(run?.pending);
  $('#results').innerHTML =
    view === 'dd'
      ? renderDD(d)
      : view === 'guard'
        ? renderGuard(run)
        : view === 'scout'
          ? renderScout(d)
          : renderTreasury(d);
  $('#integration').hidden = view !== 'treasury';
  renderRail();
  renderEvidence();
}
function writeUrl() {
  const u = new URL(location.href);
  u.searchParams.set('view', view);
  if (view === 'dd' || view === 'guard')
    u.searchParams.set('mint', $('#' + view + '-mint').value.trim());
  if (view === 'guard') u.searchParams.set('amountUsd', $('#form-guard').elements.tradeSizeUsd.value);
  else u.searchParams.delete('amountUsd');
  history.replaceState(null, '', u);
}
function switchView(next) {
  view = next;
  render();
  writeUrl();
}
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4500);
}
async function request(path, options = {}) {
  const res = await fetch(path, { cache: 'no-store', ...options, signal: AbortSignal.timeout(60000) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false)
    throw new Error(data?.error || data?.message || `Server returned HTTP ${res.status}.`);
  return data;
}
function readableError(e) {
  if (e.name === 'TimeoutError') return 'The request timed out.';
  if (/^(fetch failed|failed to fetch)$/i.test(e.message))
    return 'The live data source could not be reached.';
  return e.message || 'The workflow could not finish.';
}
function formValues(key) {
  return Object.fromEntries([...new FormData($('#form-' + key))].map(([k, v]) => [k, String(v).trim()]));
}
async function execute(key, values) {
  const {
    mint,
    side,
    tradeSizeUsd,
    quotedPriceUsd,
    maxDeviationPct,
    maxImpactPct,
    minLiquidityUsd,
    minGtScore,
    walletAddress,
    minStablecoinPct,
    maxSingleAssetPct,
    minReserveUsd,
    maxAgeHours,
  } = values;
  let path = '/api/agent/' + views[key].endpoint;
  let body;
  if (key === 'dd') path += '?' + new URLSearchParams({ mint });
  if (key === 'guard')
    body = {
      mint,
      side,
      tradeSizeUsd: +tradeSizeUsd,
      ...(quotedPriceUsd ? { quotedPriceUsd: +quotedPriceUsd } : {}),
      policy: {
        maxDeviationPct: +maxDeviationPct,
        maxImpactPct: +maxImpactPct,
        minLiquidityUsd: +minLiquidityUsd,
        minGtScore: +minGtScore,
      },
    };
  if (key === 'scout') path += '?' + new URLSearchParams({ minReserveUsd, maxAgeHours });
  if (key === 'treasury')
    body = { walletAddress, minStablecoinPct: +minStablecoinPct, maxSingleAssetPct: +maxSingleAssetPct };
  const run = {
    view: key,
    values,
    seq: ++runSequence,
    started: now(),
    target: mint || walletAddress || maxAgeHours + 'h',
    pending: true,
  };
  historyRuns.push(run);
  saveFeed();
  selected[key] = run;
  if (view === key) writeUrl();
  render();
  try {
    run.data = await request(
      path,
      body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {},
    );
  } catch (e) {
    run.error = readableError(e);
  }
  run.pending = false;
  saveFeed();
  render();
  if (key === 'guard' && run.data) loadBlink(run);
  return run;
}
async function loadBlink(run) {
  run.blinkError = '';
  run.blinkPath =
    '/api/actions/guard?' +
    new URLSearchParams({ mint: run.data.mint, amountUsd: run.data.tradeSizeUsd });
  try {
    run.blink = await request(run.blinkPath);
  } catch (e) {
    run.blinkError = readableError(e);
  }
  saveFeed();
  if (view === 'guard' && selected.guard === run) render();
  else renderEvidence();
}
let stressVersion = 0;
async function stressQuote(percent) {
  const form = $('#form-guard');
  if (!form.reportValidity()) return;
  const version = ++stressVersion;
  const values = formValues('guard');
  let spot;
  if (percent) {
    const matches = (r) =>
      r.view === 'guard' &&
      r.data &&
      Date.now() - Date.parse(r.started) < 20000 &&
      [r.values.mint, r.data.mint].includes(values.mint);
    const recent = historyRuns.findLast(matches);
    spot = recent?.data.marketPriceUsd;
    if (!(spot > 0)) {
      const baseline = await execute('guard', { ...values, quotedPriceUsd: '' });
      spot = baseline.data?.marketPriceUsd;
      if (
        version !== stressVersion ||
        view !== 'guard' ||
        JSON.stringify(values) !== JSON.stringify(formValues('guard'))
      )
        return;
      if (!(spot > 0)) {
        if (!baseline.error) toast('No positive spot price was returned.');
        return;
      }
    }
  }
  const quote = percent ? spot * (1 + ((values.side === 'sell' ? -1 : 1) * percent) / 100) : '';
  form.elements.quotedPriceUsd.value = quote;
  const run = await execute('guard', { ...values, quotedPriceUsd: quote });
  if (!percent && run.data && run === selected.guard && version === stressVersion) {
    form.elements.quotedPriceUsd.value = run.data.quotedPriceUsd;
  }
}
function setWallet(address) {
  const old = wallet;
  wallet = address?.toString() || '';
  $('#connect span').textContent = wallet ? short(wallet) : 'Connect Wallet';
  $('#connect').title = wallet;
  const field = $('#form-treasury').elements.walletAddress;
  if (wallet || field.value === old) field.value = wallet;
}
let currentProvider;
async function connectWallet() {
  const provider = window.phantom?.solana || window.solana || window.solflare;
  if (!provider?.connect) {
    toast('Open GeckoGuard in a browser with Phantom or Solflare to connect a wallet.');
    return;
  }
  try {
    const response = await provider.connect();
    const address = response?.publicKey || provider.publicKey;
    if (!address) throw new Error('The wallet did not return a public key.');
    setWallet(address);
    if (provider !== currentProvider) {
      provider.on?.('accountChanged', setWallet);
      provider.on?.('disconnect', () => setWallet(null));
      currentProvider = provider;
    }
    toast('Connected wallet added to the treasury audit.');
  } catch (e) {
    toast(e.message || 'Wallet connection was declined.');
  }
}
async function copyValue(id) {
  const value = document.getElementById(id)?.textContent;
  if (!value) return;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
    else {
      const field = document.createElement('textarea');
      field.value = value;
      document.body.append(field);
      field.select();
      const success = document.execCommand('copy');
      field.remove();
      if (!success) throw new Error();
    }
    toast('Copied to clipboard.');
  } catch {
    toast('Clipboard access is unavailable. Select and copy the displayed text.');
  }
}
function runToken(token, key) {
  $('#' + key + '-mint').value = token;
  if (key === 'guard') $('#form-guard').elements.quotedPriceUsd.value = '';
  view = key;
  execute(key, formValues(key));
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const a = btn.dataset;
  if (a.view) return switchView(a.view);
  if (a.token) return runToken(a.token, view === 'guard' ? 'guard' : 'dd');
  if (a.audit) {
    runToken(a.audit, 'dd');
    $('#workspace').scrollIntoView({ block: 'start' });
    return;
  }
  if (a.feed) {
    chosenFeed = a.feed;
    renderRail();
    return;
  }
  if (a.run) {
    const r = historyRuns.find((item) => item.seq === Number(a.run));
    selected[r.view] = r;
    const fields = $('#form-' + r.view).elements;
    Object.entries(r.values).forEach(([k, v]) => {
      if (fields[k]) fields[k].value = v;
    });
    switchView(r.view);
    $('#workspace').scrollIntoView({ block: 'start' });
    return;
  }
  if (a.proof) return inspect(btn);
  if ('close' in a) return closeInspector();
  if ('retry' in a) return $('#form-' + view).requestSubmit();
  if ('stress' in a) return stressQuote(Number(a.stress));
  if (a.copy) return copyValue(a.copy);
  if (a.blink) return loadBlink(historyRuns.find((r) => r.seq === Number(a.blink)));
  if (btn.id === 'sample') {
    $('#form-treasury').elements.walletAddress.value = sampleWallet;
    return;
  }
  if (btn.id === 'use-wallet' && wallet) {
    $('#form-treasury').elements.walletAddress.value = wallet;
    return;
  }
  if (btn.id === 'connect' || btn.id === 'use-wallet') return connectWallet();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#inspector')) closeInspector();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  stressVersion++;
  execute(view, formValues(view));
});
document.addEventListener('input', (e) => {
  if (e.target.closest('#form-guard')) stressVersion++;
  if (e.target.id === 'dd-mint') $('#dd-presets').innerHTML = presets(e.target.value);
});
buildForms();
matchMedia('(max-width:650px)').addEventListener('change', () => {
  const container = $('#hourly-chart');
  const data = selected.dd?.data;
  if (container) container.innerHTML = chart(data?.candles || [], data?.metrics);
});
$('#navigation').innerHTML = Object.entries(views)
  .map(([key, v]) => `<button type="button" data-view="${key}">${icon(v.icon)}${esc(v.tab)}</button>`)
  .join('');
$('#integration').innerHTML = integration();
render();
if (view === 'dd' || view === 'guard' || view === 'scout') execute(view, formValues(view));
