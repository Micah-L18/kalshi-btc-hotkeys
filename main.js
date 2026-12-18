// Kalshi BTC Hotkeys - main process: stores keys locally, signs and sends Kalshi API v2 requests.
const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Keep the data folder name the same whether started with npm start or from the packaged .exe
// (Windows: %APPDATA%\kalshi-btc-hotkeys, Linux: ~/.config/kalshi-btc-hotkeys, macOS: ~/Library/Application Support/kalshi-btc-hotkeys).
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'kalshi-btc-hotkeys'));

// Kalshi 15-minute up-or-down series, one per coin; the page's Bitcoin/Ethereum switch picks which one.
// Every order call names its coin explicitly, so an order can only go to the coin on screen.
const COINS = {
  btc: { series: 'KXBTC15M', gl: 'https://btc.micahtml.com', name: 'Bitcoin', cb: 'BTC-USD' },
  eth: { series: 'KXETH15M', gl: 'https://eth.micahtml.com', name: 'Ethereum', cb: 'ETH-USD' }
};
const coinOf = c => COINS[c] ? c : 'btc';
let wsCoin = 'btc'; // the coin the live feed follows (the one on screen)
const HOSTS = {
  prod: 'https://external-api.kalshi.com',
  demo: 'https://external-api.demo.kalshi.co'
};
const API = '/trade-api/v2';
// Chart and model data: read-only public feeds from BTC.MicahTML.com / ETH.MicahTML.com.
const GL_FEEDS = {
  data: '/data',                              // price path, start price, model readings, track record
  chart: '/testing-2/chart',                  // order book over this interval, largest orders
  ovol: '/order-volume?secs=60&near=',        // order volume totals; resting counted within $near of the price
  volume: '/history?secs=900&volume=only',    // trade volume bars
  hist: '/history?secs=3600'                  // the last hour's price, finer than 1-minute candles, for recent past intervals
};
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
let cfg = { keyId: '', privateKey: '', env: 'prod' };

// Repairs a private key whose PEM formatting got mangled (lost line breaks, literal \n, missing or broken header/footer).
function normalizePem(s) {
  if (!s) return s;
  const t = String(s).replace(/^/, '').replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\r/g, '').trim().replace(/^["']+|["']+$/g, '').trim();
  try { crypto.createPrivateKey(t); return t + '\n'; } catch (e) {}
  const hdr = /-*\s*(BEGIN|END)\s+((?:RSA|EC|ENCRYPTED)\s+)?PRIVATE\s+KEY\s*-*/gi;
  const m = /BEGIN\s+((?:RSA|EC)\s+)?PRIVATE\s+KEY/i.exec(t);
  const body = t.replace(hdr, '').replace(/[^A-Za-z0-9+/=]/g, '');
  const lines = (body.match(/.{1,64}/g) || []).join('\n');
  const labels = [m && m[1] ? m[1].trim().toUpperCase() + ' PRIVATE KEY' : 'PRIVATE KEY', 'PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY'];
  for (const l of labels) {
    const pem = '-----BEGIN ' + l + '-----\n' + lines + '\n-----END ' + l + '-----\n';
    try { crypto.createPrivateKey(pem); return pem; } catch (e) {}
  }
  return s;
}

function loadCfg() {
  try {
    const raw = JSON.parse(fs.readFileSync(cfgFile(), 'utf8'));
    let pk = raw.privateKey || '';
    if (raw.enc && pk && safeStorage.isEncryptionAvailable()) {
      pk = safeStorage.decryptString(Buffer.from(pk, 'base64'));
    }
    const fixed = normalizePem(pk);
    cfg = { keyId: raw.keyId || '', privateKey: fixed, env: raw.env || 'prod', limitHit: raw.limitHit || null, dayStart: raw.dayStart || null };
    let ok = false, kt = '';
    try { kt = crypto.createPrivateKey(fixed).asymmetricKeyType; ok = true; } catch (e) { console.log('[key] still not valid:', e.message); }
    if (ok) console.log('[key] loaded ' + kt + ' key, ' + (fixed !== pk ? 'formatting repaired and re-saved' : 'already fine'));
    if (ok && fixed !== pk) saveCfg();
  } catch (e) { /* first run */ }
}

function saveCfg() {
  const enc = safeStorage.isEncryptionAvailable();
  const pk = enc ? safeStorage.encryptString(cfg.privateKey).toString('base64') : cfg.privateKey;
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true });
  fs.writeFileSync(cfgFile(), JSON.stringify({ keyId: cfg.keyId, privateKey: pk, env: cfg.env, enc, limitHit: cfg.limitHit || null, dayStart: cfg.dayStart || null }), { mode: 0o600 });
}

function sign(ts, method, p) {
  const key = crypto.createPrivateKey(cfg.privateKey);
  const msg = Buffer.from(ts + method + p.split('?')[0]);
  if (key.asymmetricKeyType === 'ed25519') return crypto.sign(null, msg, key).toString('base64');
  return crypto.sign('sha256', msg, {
    key,
    padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
    saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
  }).toString('base64');
}

// 429 backoff: reads (GET) and orders (POST) are paused separately. Retry-After is honoured (seconds or a date);
// without it the pause doubles each time (1s, 2s, 4s ... 60s) and resets after a success. While paused, polls fail
// here without touching the network, and the page keeps showing the last good data.
const RL = { read: { until: 0, n: 0 }, write: { until: 0, n: 0 } };
const rlMsg = ms => '429 Kalshi rate limit - waiting ' + Math.max(1, Math.ceil(ms / 1000)) + 's';
async function kalshi(method, p, body, auth = true, opts = {}) {
  const full = API + p;
  const bucket = method === 'GET' ? RL.read : RL.write;
  const wait = bucket.until - Date.now();
  // urgent = a read you asked for with a key press (an order's price check, X-to-close); it skips the read pause once.
  if (wait > 0 && !(opts.urgent && method === 'GET')) throw new Error(rlMsg(wait));
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    if (!cfg.keyId || !cfg.privateKey) throw new Error('Enter your API key ID and private key first');
    const ts = Date.now().toString();
    headers['KALSHI-ACCESS-KEY'] = cfg.keyId;
    headers['KALSHI-ACCESS-TIMESTAMP'] = ts;
    try { headers['KALSHI-ACCESS-SIGNATURE'] = sign(ts, method, full); }
    catch (e) { throw new Error('the saved private key will not load, so the request could not be signed and nothing was sent - paste the key again in API key setup (' + e.message + ')'); }
  }
  const res = await fetch(HOSTS[cfg.env] + full, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 429) {
    const ra = (res.headers.get('retry-after') || '').trim();
    let ms = NaN;
    if (ra) ms = /^\d+(\.\d+)?$/.test(ra) ? Number(ra) * 1000 : Date.parse(ra) - Date.now();
    const back = Math.min(60000, 1000 * 2 ** bucket.n++);
    bucket.until = Date.now() + Math.max(Number.isFinite(ms) ? ms : 0, back);
    console.log('[429] ' + method + ' ' + p.split('?')[0] + (ra ? ' Retry-After ' + ra : '') + ' - pausing ' + (method === 'GET' ? 'reads' : 'orders') + ' ' + Math.round((bucket.until - Date.now()) / 1000) + 's');
    throw new Error(rlMsg(bucket.until - Date.now()));
  }
  if (res.ok) bucket.n = 0;
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (e) { data = { raw: text }; }
  if (!res.ok) {
    // Kalshi's whole answer: HTTP status, its error code, message and details (nothing trimmed but very long bodies)
    const er = data && typeof data.error === 'object' && data.error ? data.error : (data && (data.code || data.message) ? data : null);
    let why = er ? [er.code, er.message, er.details].filter(Boolean).join(' - ') : (data && typeof data.error === 'string' ? data.error : (text || res.statusText || ''));
    why = 'Kalshi said ' + res.status + ' ' + String(why).replace(/\s+/g, ' ').trim().slice(0, 600);
    console.log('[kalshi] ' + method + ' ' + p.split('?')[0] + ' -> ' + why);
    throw new Error(why);
  }
  return data;
}

// Current open 15-min market: the open one closing soonest (auto-rolls when it closes).
async function currentMarket(coin, urgent) {
  const d = await kalshi('GET', '/markets?series_ticker=' + COINS[coinOf(coin)].series + '&status=open&limit=50', null, false, { urgent: !!urgent });
  const now = Date.now();
  const ms = (d.markets || []).filter(m => new Date(m.close_time).getTime() > now)
    .sort((a, b) => new Date(a.close_time) - new Date(b.close_time));
  return ms[0] || null;
}

// ---- Kalshi live feed (WebSocket): quotes the moment they change, and a nudge on every fill or position change.
// Kalshi requires the API key for this connection; without one the app keeps polling the REST API as before.
const WS_HOSTS = { prod: 'wss://external-api-ws.kalshi.com', demo: 'wss://external-api-ws.demo.kalshi.co' };
const WS_PATH = '/trade-api/ws/v2';
let win = null, ws = null, wsState = 'off', wsWhy = 'needs your API key', wsTicker = null, wsId = 0, wsRetry = 0, wsTimer = null, wsGen = 0, tickerSid = null;
function toPage(ch, v) { if (win && !win.isDestroyed()) win.webContents.send(ch, v); }
function setWs(s, why) { wsState = s; wsWhy = why || ''; toPage('feed', { state: s, why: wsWhy }); }
const wsSend = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(Object.assign({ id: ++wsId }, o))); };
function wsConnect() {
  clearTimeout(wsTimer); wsTimer = null;
  const gen = ++wsGen;
  if (ws) { try { ws.close(); } catch (e) {} ws = null; }
  tickerSid = null; wsTicker = null;
  if (!cfg.keyId || !cfg.privateKey) return setWs('off', 'needs your API key');
  try { crypto.createPrivateKey(cfg.privateKey); } catch (e) { return setWs('off', 'needs the private key pasted again in API key setup'); }
  let sock;
  try {
    const ts = Date.now().toString();
    sock = new WebSocket(WS_HOSTS[cfg.env] + WS_PATH, { headers: {
      'KALSHI-ACCESS-KEY': cfg.keyId, 'KALSHI-ACCESS-TIMESTAMP': ts, 'KALSHI-ACCESS-SIGNATURE': sign(ts, 'GET', WS_PATH) } });
  } catch (e) { setWs('down', e.message); return wsLater(gen); }
  ws = sock; setWs('connecting');
  sock.onopen = () => {
    if (gen !== wsGen) return;
    wsRetry = 0; setWs('live');
    wsSend({ cmd: 'subscribe', params: { channels: ['fill', 'market_positions'] } });
    wsWatch();
  };
  sock.onmessage = ev => { if (gen === wsGen) wsMsg(ev.data); };
  sock.onerror = () => {};
  sock.onclose = ev => { if (gen !== wsGen) return; ws = null; setWs('down', 'closed ' + ev.code + (ev.reason ? ' ' + ev.reason : '')); wsLater(gen); };
}
function wsLater(gen) {
  if (gen !== wsGen) return;
  const d = Math.min(30000, 1000 * 2 ** wsRetry++);
  wsTimer = setTimeout(() => { if (gen === wsGen) wsConnect(); }, d);
}
// Follow the current 15-minute market: subscribe to its ticker, drop the old one when it rolls.
async function wsWatch(ticker) {
  if (!ws || ws.readyState !== 1) return;
  if (!ticker) { try { const m = await getMarket(wsCoin); ticker = m && m.ticker; } catch (e) { return; } }
  if (!ticker || ticker === wsTicker) return;
  wsTicker = ticker;
  if (tickerSid != null) { wsSend({ cmd: 'unsubscribe', params: { sids: [tickerSid] } }); tickerSid = null; }
  wsSend({ cmd: 'subscribe', params: { channels: ['ticker'], market_ticker: ticker } });
}
setInterval(() => wsWatch(), 5000);
function wsMsg(raw) {
  let d; try { d = JSON.parse(raw); } catch (e) { return; }
  const m = d.msg || {};
  if (d.type === 'ticker') {
    if (m.market_ticker !== wsTicker) return;
    toPage('quote', { ticker: m.market_ticker, yes_bid: m.yes_bid_dollars, yes_ask: m.yes_ask_dollars, last: m.price_dollars, ts: m.ts_ms || Date.now() });
  } else if (d.type === 'subscribed' && m.channel === 'ticker') tickerSid = m.sid;
  else if (d.type === 'fill' || d.type === 'market_position' || d.type === 'market_positions') {
    hist.dirty = true; ivFillsChanged(); acct.dirty = true; if (d.type === 'fill') acct.fillsDirty = true; toPage('account', d.type); daySoon();
  }
  else if (d.type === 'error') { console.log('[ws] error', JSON.stringify(m)); toPage('feed', { state: wsState, why: m.msg || 'error' }); }
}
ipcMain.handle('feedState', () => ({ state: wsState, why: wsWhy }));

ipcMain.handle('getConfig', () => ({ keyId: cfg.keyId, hasKey: !!cfg.privateKey, env: cfg.env }));
ipcMain.handle('setConfig', (e, c) => {
  if (c.keyId !== undefined) cfg.keyId = c.keyId.trim();
  if (c.privateKey) {
    const pem = normalizePem(c.privateKey.trim());
    crypto.createPrivateKey(pem); // validate PEM, throws if bad
    cfg.privateKey = pem;
  }
  if (c.env && HOSTS[c.env]) cfg.env = c.env;
  saveCfg();
  wsConnect();
  // another key or Production/Demo: today's numbers belong to a different account now
  hist.dirty = true; day.data = null; day.at = 0; daySoon(300);
  return { ok: true };
});

// ---- Kalshi REST, kept light (Kalshi answers 429 when asked too often). The page asks every 2s; this answers from cache:
//  * market (ticker, close time, prices): fetched every 3s while the live feed is down, every 15s while it is live
//    (prices then come from the WebSocket), and straight away when the 15-minute market rolls over.
//  * balance and positions: every 5s, or after 2s when the live feed reports a fill or position change, or after an order.
//  * fills: only when the positions changed or a fill came in.
//  * only the coin on screen is polled, so switching to Ethereum never adds requests; overlapping asks share one request.
const MKT_TTL_POLL = 3000, MKT_TTL_LIVE = 15000, ACCT_TTL = 5000, ACCT_MIN = 2000;
const mkt = { coin: null, m: null, at: 0, job: null, jobCoin: null };
const acct = { coin: null, at: 0, job: null, dirty: false, fillsDirty: false, balance: null, positionsValue: null, positions: [], fills: [], fillKey: '', err: null };
function getMarket(coin) {
  const now = Date.now(), ttl = wsState === 'live' ? MKT_TTL_LIVE : MKT_TTL_POLL;
  if (mkt.coin !== coin) { mkt.coin = coin; mkt.m = null; mkt.at = 0; }
  const rolled = mkt.m && new Date(mkt.m.close_time).getTime() <= now;
  if (mkt.m && !rolled && now - mkt.at < ttl) return Promise.resolve(mkt.m);
  if (mkt.job && mkt.jobCoin === coin) return mkt.job;
  const job = currentMarket(coin).then(x => { if (mkt.coin === coin) { mkt.m = x; mkt.at = Date.now(); } return x; })
    .finally(() => { if (mkt.job === job) mkt.job = null; });
  mkt.job = job; mkt.jobCoin = coin;
  return job;
}
async function loadAccount(coin) {
  const series = COINS[coin].series;
  let err = null;
  try {
    const b = await kalshi('GET', '/portfolio/balance');
    acct.balance = b.balance_dollars != null ? b.balance_dollars : b.balance != null ? b.balance / 100 : null;
    // value of open positions, for the portfolio total in the corner
    acct.positionsValue = b.portfolio_value_dollars != null ? b.portfolio_value_dollars : b.portfolio_value != null ? b.portfolio_value / 100 : null;
    acct.balAt = Date.now();
  } catch (e) { err = 'Balance: ' + e.message; }
  let positionsOk = false;
  try {
    const p = await kalshi('GET', '/portfolio/positions?count_filter=position&limit=100');
    if (acct.coin === coin) { acct.positions = (p.market_positions || []).filter(x => x.ticker.startsWith(series) && Number(x.position_fp) !== 0); positionsOk = true; }
  } catch (e) { err = 'Positions: ' + e.message; }
  if (acct.coin !== coin) return;
  const key = acct.positions.map(x => x.ticker + ':' + x.position_fp).sort().join(',');
  if (!acct.positions.length) { if (positionsOk) { acct.fills = []; acct.fillKey = ''; acct.fillsDirty = false; } }
  else if (key !== acct.fillKey || acct.fillsDirty) {
    // Fills for the markets you hold: when and at what price you got in (for the chart marks and average entry).
    try {
      const f = await kalshi('GET', '/portfolio/fills?ticker=' + acct.positions.map(x => x.ticker).join(',') + '&limit=200');
      if (acct.coin !== coin) return;
      acct.fills = (f.fills || []).map(x => {
        let side = x.outcome_side || x.side;
        if (side === 'bid') side = 'yes'; else if (side === 'ask') side = 'no';
        return {
          ticker: x.ticker || x.market_ticker, side, count: Number(x.count_fp != null ? x.count_fp : x.count),
          yes: Number(x.yes_price_dollars), no: Number(x.no_price_dollars),
          t: x.created_time ? Date.parse(x.created_time) / 1000 : Number(x.ts)
        };
      });
      acct.fillKey = key; acct.fillsDirty = false;
    } catch (e) { err = 'Fills: ' + e.message; }
  }
  acct.err = err;
}
async function getAccount(coin) {
  if (acct.coin !== coin) { acct.coin = coin; acct.at = 0; acct.positions = []; acct.fills = []; acct.fillKey = ''; acct.err = null; }
  const now = Date.now(), first = !acct.at;
  const due = now - acct.at >= ACCT_TTL || (acct.dirty && now - acct.at >= ACCT_MIN);
  if (due && !acct.job) {
    acct.dirty = false; acct.at = now;
    const job = loadAccount(coin).catch(e => { acct.err = e.message; }).finally(() => { if (acct.job === job) acct.job = null; });
    acct.job = job;
    if (first) await job; // first look at a coin: wait so the page has something to show
  }
  return acct;
}

ipcMain.handle('refresh', async (e, coin) => {
  coin = coinOf(coin); wsCoin = coin;
  const out = { coin, market: null, balance: null, positions: [], fills: [], error: null };
  try { out.market = await getMarket(coin); }
  catch (e) { out.market = mkt.coin === coin && mkt.m && new Date(mkt.m.close_time).getTime() > Date.now() ? mkt.m : null; out.error = 'Market: ' + e.message; }
  if (out.market) wsWatch(out.market.ticker);
  if (cfg.keyId && cfg.privateKey) {
    const a = await getAccount(coin);
    if (a.coin === coin) {
      out.balance = a.balance; out.positionsValue = a.positionsValue; out.positions = a.positions; out.fills = a.fills;
      if (a.err) out.error = a.err;
    }
  }
  return out;
});

// ---- betting history: your fills on the 15-minute markets since a given time, plus each market's result.
// Kalshi can't filter fills by series, so this reads all fills since then (up to 10 pages of 1000) and keeps the
// 15-minute ones; results come from the public market list, 100 tickers per request. Cached 15s per start time.
const HIST_TTL = 15000, HIST_PAGES = 10;
const hist = { key: null, at: 0, data: null, job: null };
const histMarkets = {}; // ticker -> result, kept for the session
const flip = s => s === 'yes' ? 'no' : s === 'no' ? 'yes' : s;
function normFill(x) {
  // outcome_side: the outcome this fill leaves you positioned for (buy YES / sell NO = yes; buy NO / sell YES = no)
  let side = x.outcome_side || (x.book_side === 'bid' ? 'yes' : x.book_side === 'ask' ? 'no' : null);
  if (!side && (x.side === 'yes' || x.side === 'no')) side = x.action === 'sell' ? flip(x.side) : x.side;
  const num = (d, c) => d != null ? Number(d) : c != null ? Number(c) / 100 : NaN;
  return {
    ticker: x.ticker || x.market_ticker, side,
    n: Number(x.count_fp != null ? x.count_fp : x.count),
    yes: num(x.yes_price_dollars, x.yes_price), no: num(x.no_price_dollars, x.no_price),
    fee: Number(x.fee_cost) || 0,
    t: x.created_time ? Date.parse(x.created_time) / 1000 : Number(x.ts)
  };
}
// History is not urgent: when Kalshi says slow down (429), wait out the pause and try again, up to 6 times.
async function patientGet(p, auth) {
  for (let i = 0; ; i++) {
    const wait = RL.read.until - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait + 50));
    try { return await kalshi('GET', p, null, auth); }
    catch (e) { if (!/^429/.test(e.message) || i >= 5) throw e; }
  }
}
async function loadHistory(since) {
  const ours = t => t && Object.values(COINS).some(c => t.startsWith(c.series + '-'));
  const fills = []; let cursor = '', more = false;
  for (let page = 0; page < HIST_PAGES; page++) {
    const d = await patientGet('/portfolio/fills?limit=1000&min_ts=' + since + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), true);
    const got = d.fills || [];
    for (const x of got) if (ours(x.ticker || x.market_ticker)) fills.push(normFill(x));
    cursor = d.cursor || '';
    more = !!cursor && got.length >= 1000;
    if (!more) break;
  }
  const markets = {}, tickers = [];
  for (const t of new Set(fills.map(f => f.ticker))) { const k = histMarkets[t]; if (k && (k.result === 'yes' || k.result === 'no')) markets[t] = k; else tickers.push(t); }
  for (let i = 0; i < tickers.length; i += 100) {
    // finished markets never change, so only ask about ones not already known
    const d = await patientGet('/markets?limit=100&tickers=' + tickers.slice(i, i + 100).join(','), false);
    for (const m of d.markets || []) markets[m.ticker] = histMarkets[m.ticker] = { result: m.result || '', status: m.status, close: m.close_time,
      yesBid: Number(m.yes_bid_dollars), yesAsk: Number(m.yes_ask_dollars), last: Number(m.last_price_dollars) };
  }
  return { since, fills: fills.filter(f => f.side && f.n > 0 && Number.isFinite(f.yes)), markets, truncated: more };
}
ipcMain.handle('history', async (e, since) => {
  const now = Math.floor(Date.now() / 1000);
  since = Math.max(now - 40 * 86400, Math.min(now, Math.floor(Number(since)) || now - 86400));
  if (!cfg.keyId || !cfg.privateKey) throw new Error('Enter your API key ID and private key first');
  if (hist.key === since && hist.data && Date.now() - hist.at < HIST_TTL && !hist.dirty) return hist.data;
  if (hist.job && hist.jobKey === since) return hist.job;
  const job = loadHistory(since).then(d => { hist.key = since; hist.data = d; hist.at = Date.now(); hist.dirty = false; return d; })
    .finally(() => { if (hist.job === job) hist.job = null; });
  hist.job = job; hist.jobKey = since;
  return job;
});

// ---------------------------------------------------------------------------------------------------------------
// Today: profit or loss on the 15-minute markets since midnight (this computer's clock), and the daily limit.
// A market counts for the day it closes. Settled markets count at their result, sold ones at what you sold for,
// and what you still hold at what you could sell it for right now (best bid), so the number is never flattering.
// The percent is of what the account was worth at midnight: cash + positions now, minus today's result. Worked out
// whenever nothing from today is still open (then it is exact) and kept for the day, so price moves do not shift it.
// Requests: none of its own for the balance (it uses the account poll's), and today's fills only every 15s while
// something is open, every 60s when flat, and 2s after a fill or order.
// The limit is checked here, just before an order is sent, so nothing in the page can get around it.
// Once it is hit it stays hit until midnight (kept in the config file, so restarting the app does not clear it).
// Only new bets are blocked: selling and closing, by key or auto cash-out, always work.
// ---------------------------------------------------------------------------------------------------------------
const DAY_TTL_OPEN = 15000, DAY_TTL_FLAT = 60000, DAY_STALE = 90000;
const day = { at: 0, job: null, data: null, err: null, timer: null };
let limit = { on: false, down: null, up: null };
function midnight(t = Date.now()) { const d = new Date(t); d.setHours(0, 0, 0, 0); return Math.floor(d.getTime() / 1000); }
function dayName(t = Date.now()) { const d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
function dayResult(h, mid) {
  const by = {};
  for (const f of h.fills) {
    const b = by[f.ticker] || (by[f.ticker] = { q: 0, cash: 0, fee: 0 });
    const s = f.side === 'yes' ? 1 : -1; // counted in YES: a NO contract is minus one YES
    b.q += s * f.n; b.cash -= s * f.n * f.yes; b.fee += f.fee;
  }
  let pl = 0, fees = 0, bets = 0, open = 0, unknown = 0;
  for (const t in by) {
    const b = by[t], m = h.markets[t];
    if (!m) { unknown++; continue; }
    if (m.close && Date.parse(m.close) / 1000 <= mid) continue; // closed before midnight: yesterday's
    const q = Math.abs(b.q) < 1e-9 ? 0 : b.q;
    let worth;
    if (m.result === 'yes') worth = q; else if (m.result === 'no') worth = 0;
    else {
      if (q) open++;
      const ok = v => Number.isFinite(v) && v > 0 && v < 1;
      const live = ['open', 'active'].includes(m.status);
      // still trading: sell Up at the YES bid, sell Down by buying YES back at the YES ask. Settling: the last trade.
      const px = q > 0 ? (live && ok(m.yesBid) ? m.yesBid : !live && ok(m.last) ? m.last : 0)
                       : (live && ok(m.yesAsk) ? m.yesAsk : !live && ok(m.last) ? m.last : 1);
      worth = q * px;
    }
    pl += b.cash + worth - b.fee; fees += b.fee; bets++;
  }
  return { pl, fees, bets, open, unknown };
}
async function loadDay() {
  const mid = midnight();
  // fills from 20 minutes before midnight, so a market that closes just after midnight is counted whole
  const h = await loadHistory(mid - 1200);
  let cash = acct.balance, posv = acct.positionsValue;
  if (cash == null || !(Date.now() - (acct.balAt || 0) < 10000)) {
    const b = await patientGet('/portfolio/balance', true);
    cash = b.balance_dollars != null ? b.balance_dollars : b.balance / 100;
    posv = b.portfolio_value_dollars != null ? b.portfolio_value_dollars : b.portfolio_value != null ? b.portfolio_value / 100 : 0;
  }
  cash = Number(cash); posv = Number(posv) || 0;
  const r = dayResult(h, mid), today = dayName(), est = cash + posv - r.pl;
  let st = cfg.dayStart && cfg.dayStart.day === today && cfg.dayStart.env === cfg.env ? cfg.dayStart : null;
  if (Number.isFinite(est) && (!st || (!r.open && Math.abs(st.value - est) > 0.005) || (!st.exact && !r.open))) {
    st = cfg.dayStart = { day: today, env: cfg.env, value: est, exact: !r.open };
    try { saveCfg(); } catch (e) { /* kept in memory */ }
  }
  const start = st ? st.value : est;
  return Object.assign(r, { day: today, start, pct: start > 0 ? r.pl / start : null, cash, posv, truncated: h.truncated });
}
function limitState(d) {
  const today = dayName();
  if (cfg.limitHit && cfg.limitHit.day !== today) { cfg.limitHit = null; try { saveCfg(); } catch (e) { /* kept in memory */ } }
  if (!limit.on) return { blocked: false };
  if (cfg.limitHit && (cfg.limitHit.env || 'prod') === cfg.env) return { blocked: true, why: cfg.limitHit.why };
  if (d && d.day === today && d.pct != null) {
    const pc = d.pct * 100;
    let why = null;
    if (limit.down != null && pc <= -limit.down) why = 'down ' + (-pc).toFixed(1) + '% today (limit ' + limit.down + '%)';
    else if (limit.up != null && pc >= limit.up) why = 'up ' + pc.toFixed(1) + '% today (limit ' + limit.up + '%)';
    if (why) { cfg.limitHit = { day: today, env: cfg.env, why, down: limit.down, up: limit.up }; try { saveCfg(); } catch (e) { /* kept in memory */ } return { blocked: true, why }; }
  }
  return { blocked: false };
}
function dayView() {
  const d = day.data && day.data.day === dayName() ? day.data : null;
  return Object.assign({ at: day.at, err: day.err, limit }, d || {}, limitState(d));
}
function refreshDay() {
  if (day.job) return day.job;
  if (!cfg.keyId || !cfg.privateKey) { day.data = null; day.err = null; toPage('day', dayView()); return Promise.resolve(null); }
  const job = loadDay().then(d => { day.data = d; day.at = Date.now(); day.err = null; return d; },
    e => { day.err = e.message; return null; })
    .finally(() => { day.job = null; toPage('day', dayView()); });
  day.job = job;
  return job;
}
function daySoon(ms = 2000) { clearTimeout(day.timer); day.timer = setTimeout(refreshDay, ms); }
setInterval(() => { if (Date.now() - day.at >= (day.data && day.data.open ? DAY_TTL_OPEN : DAY_TTL_FLAT)) refreshDay(); }, 5000);
ipcMain.handle('day', () => dayView());
ipcMain.handle('setLimit', (e, l) => {
  const pct = (v, hi) => { v = Number(v); return v === null || !Number.isFinite(v) || v <= 0 ? null : Math.min(hi, v); };
  l = l && typeof l === 'object' ? l : {};
  const next = { on: !!l.on, down: l.down == null || l.down === '' ? null : pct(l.down, 100), up: l.up == null || l.up === '' ? null : pct(l.up, 10000) };
  // changing the numbers starts the check over: the day's latch only holds for the limits it was set under
  if (cfg.limitHit && (cfg.limitHit.down !== next.down || cfg.limitHit.up !== next.up)) { cfg.limitHit = null; try { saveCfg(); } catch (e) { /* kept in memory */ } }
  limit = next;
  toPage('day', dayView());
  return dayView();
});
// Before a new bet: with the limit on, today's result must be known and recent, or the bet is refused.
async function limitCheck() {
  if (!limit.on) return;
  let st = limitState(day.data);
  if (st.blocked) throw new Error('refused by the app, nothing sent - daily limit reached: ' + st.why + '. New bets are blocked until midnight; selling and closing still work');
  if (!day.data || day.data.day !== dayName() || Date.now() - day.at > DAY_STALE) {
    await Promise.race([refreshDay(), new Promise(r => setTimeout(r, 5000))]);
    if (!day.data || day.data.day !== dayName() || Date.now() - day.at > DAY_STALE)
      throw new Error('refused by the app, nothing sent - the daily limit is on but today\'s result could not be checked' + (day.err ? ' (' + day.err + ')' : '') + '. Try again in a moment, or turn the limit off in Settings');
    st = limitState(day.data);
    if (st.blocked) throw new Error('refused by the app, nothing sent - daily limit reached: ' + st.why + '. New bets are blocked until midnight; selling and closing still work');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// One 15-minute interval, for the chart (current or past): Kalshi's market for it (ticker, target price, result),
// your fills in it (buys and sells), and for past ones the price as 1-minute candles from Coinbase (public data;
// the price feed only keeps the last hour). Finished intervals are kept for the session; the current one's fills
// are re-read at most every 10s, and straight away after a fill or an order.
// ---------------------------------------------------------------------------------------------------------------
const ivMkt = new Map(), ivFills = new Map(), ivCandles = new Map();
const IV_LIVE_TTL = 10000;
function ivFillsChanged() { for (const [k, v] of ivFills) if (!v.final) ivFills.delete(k); }
async function ivMarket(coin, start) {
  const key = coin + ':' + start, c = ivMkt.get(key), end = start + 900;
  if (c && (c.final || Date.now() - c.at < 60000)) return c.m;
  const d = await patientGet('/markets?series_ticker=' + COINS[coin].series + '&min_close_ts=' + (end - 60) + '&max_close_ts=' + (end + 60) + '&limit=5', false);
  const x = (d.markets || []).find(m => Math.abs(Date.parse(m.close_time) / 1000 - end) < 2);
  const m = x ? { ticker: x.ticker, result: x.result || '', status: x.status, strike: Number(x.floor_strike) || null } : null;
  ivMkt.set(key, { m, at: Date.now(), final: !!(m && (m.result === 'yes' || m.result === 'no')) });
  return m;
}
async function ivMyFills(ticker, final) {
  const c = ivFills.get(ticker);
  if (c && (c.final || Date.now() - c.at < IV_LIVE_TTL)) return c.fills;
  const d = await patientGet('/portfolio/fills?ticker=' + ticker + '&limit=1000', true);
  const fills = (d.fills || []).map(normFill).filter(f => f.side && f.n > 0 && Number.isFinite(f.yes)).sort((a, b) => a.t - b.t);
  ivFills.set(ticker, { fills, at: Date.now(), final });
  return fills;
}
async function ivCandlesFor(coin, start) {
  const key = coin + ':' + start, c = ivCandles.get(key);
  if (c && (c.final || Date.now() - c.at < 20000)) return c.rows;
  const iso = t => new Date(t * 1000).toISOString();
  const res = await fetch('https://api.exchange.coinbase.com/products/' + COINS[coin].cb + '/candles?granularity=60&start=' + iso(start) + '&end=' + iso(start + 840),
    { headers: { 'User-Agent': 'kalshi-btc-hotkeys' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('Coinbase ' + res.status);
  // [time, low, high, open, close, volume], newest first
  const rows = (await res.json()).filter(r => Array.isArray(r) && r[0] >= start && r[0] < start + 900).sort((a, b) => a[0] - b[0]);
  ivCandles.set(key, { rows, at: Date.now(), final: start + 900 < Date.now() / 1000 - 120 && rows.length >= 14 });
  return rows;
}
ipcMain.handle('interval', async (e, coin, start, want) => {
  coin = coinOf(coin); start = Math.floor(Number(start) / 900) * 900;
  const now = Date.now() / 1000;
  if (!(start > now - 40 * 86400 && start < now)) throw new Error('No such interval');
  want = want || {};
  const out = { coin, start, market: null, fills: null, candles: null, errs: [] };
  try { out.market = await ivMarket(coin, start); } catch (x) { out.errs.push('Kalshi market: ' + x.message); }
  if (want.fills && out.market && cfg.keyId && cfg.privateKey) {
    const final = out.market.result === 'yes' || out.market.result === 'no';
    try { out.fills = await ivMyFills(out.market.ticker, final); } catch (x) { out.errs.push('Your fills: ' + x.message); }
  }
  if (want.candles) { try { out.candles = await ivCandlesFor(coin, start); } catch (x) { out.errs.push('Price: ' + x.message); } }
  return out;
});

// Chart and model feeds, fetched here so the page's content security policy can stay 'self' only.
// near: whole dollars, 1 to 1000 (the feed caps it at 1000). The page sends the distance to the target in that mode.
ipcMain.handle('gl', async (e, what, coin, opt) => {
  const host = COINS[coinOf(coin)].gl;
  let p = GL_FEEDS[what];
  if (!p) throw new Error('Unknown feed');
  if (what === 'ovol') { const n = Math.round(Number(opt && opt.near)); p += n >= 1 && n <= 1000 ? n : 50; }
  const res = await fetch(host + p, { headers: { 'User-Agent': 'kalshi-btc-hotkeys' }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(host.replace('https://', '') + ' ' + res.status);
  return res.json();
});

// dir 'up' buys YES at the YES ask; 'down' buys NO at the NO ask (= selling YES at the YES bid).
// Immediate-or-cancel limit at the current best price, so nothing is left resting.
ipcMain.handle('bet', async (e, { dir, count, coin }) => {
  if (!COINS[coin]) throw new Error('No coin chosen');
  await limitCheck();
  let m;
  try { m = await currentMarket(coin, true); }
  catch (e) { throw new Error('could not read the ' + COINS[coin].name + ' market just before ordering, so nothing was sent - ' + e.message); }
  if (!m) throw new Error('refused by the app, nothing sent - no open ' + COINS[coin].name + ' 15-minute market right now');
  const n = Math.max(1, Math.min(500, parseInt(count, 10) || 1)); // settings allow up to 500 per order
  let side, price;
  if (dir === 'up') { side = 'bid'; price = Number(m.yes_ask_dollars); }
  else { side = 'ask'; price = 1 - Number(m.no_ask_dollars); }
  if (!(price > 0 && price < 1)) throw new Error('refused by the app, nothing sent - no ' + (dir === 'up' ? 'Up (YES)' : 'Down (NO)') + ' ask to buy at on ' + m.ticker + ' right now (YES ask ' + m.yes_ask_dollars + ', NO ask ' + m.no_ask_dollars + ')');
  const body = {
    ticker: m.ticker,
    side,
    count: String(n),
    price: price.toFixed(4),
    time_in_force: 'immediate_or_cancel',
    self_trade_prevention_type: 'taker_at_cross',
    client_order_id: 'hk-' + crypto.randomUUID()
  };
  let r;
  try { r = await kalshi('POST', '/portfolio/events/orders', body); }
  catch (e) { throw new Error(e.message + '  [order was ' + (dir === 'up' ? 'Up' : 'Down') + ' x' + n + ' at ' + Math.round((dir === 'up' ? price : 1 - price) * 100) + 'c on ' + m.ticker + ']'); }
  hist.dirty = true; ivFillsChanged(); acct.dirty = acct.fillsDirty = true; daySoon(1500);
  return { ticker: m.ticker, dir, count: n, price: dir === 'up' ? price : 1 - price, res: r };
});

// X key: close every open 15m position on the coin on screen (BTC or ETH) at the best price this second (immediate-or-cancel, reduce-only,
// so it can only shrink a position, never open or flip one, and nothing is left resting).
// opts (from the settings' custom actions): { ticker } only that market; { frac } sell that share (rounded down, at least 1);
// { count } sell that many. Never more than is held, always reduce-only.
ipcMain.handle('closeAll', async (e, coin, opts) => {
  opts = opts && typeof opts === 'object' ? opts : {};
  if (!COINS[coin]) throw new Error('No coin chosen');
  const SERIES = COINS[coin].series;
  const p = await kalshi('GET', '/portfolio/positions?count_filter=position&limit=100', null, true, { urgent: true });
  const held = (p.market_positions || []).filter(x => x.ticker.startsWith(SERIES) && Number(x.position_fp) !== 0 && (!opts.ticker || x.ticker === opts.ticker));
  const results = [];
  for (const x of held) {
    const n = Number(x.position_fp), qty = Math.abs(n), ticker = x.ticker, up = n > 0;
    let sell = qty;
    const frac = Number(opts.frac), cnt = Math.floor(Number(opts.count));
    if (frac > 0 && frac < 1) sell = Math.min(qty, Math.max(1, Math.floor(qty * frac)));
    else if (cnt >= 1) sell = Math.min(qty, cnt);
    let m;
    try { m = (await kalshi('GET', '/markets/' + ticker, null, false, { urgent: true })).market; } catch (e) { results.push({ ticker, up, error: e.message }); continue; }
    if (!m || !['open', 'active'].includes(m.status) || new Date(m.close_time).getTime() <= Date.now()) { results.push({ ticker, up, skipped: 'market closed, settling' }); continue; }
    // Holding Up (YES): sell YES at the YES bid. Holding Down (NO): buy YES back at the YES ask (= selling NO at the NO bid).
    const side = up ? 'ask' : 'bid', price = up ? Number(m.yes_bid_dollars) : Number(m.yes_ask_dollars);
    if (!(price > 0 && price < 1)) { results.push({ ticker, up, error: 'no bid to sell into right now' }); continue; }
    const body = {
      ticker, side, count: sell.toFixed(2), price: price.toFixed(4),
      time_in_force: 'immediate_or_cancel', reduce_only: true, self_trade_prevention_type: 'taker_at_cross',
      client_order_id: 'hk-x-' + crypto.randomUUID()
    };
    try { const r = await kalshi('POST', '/portfolio/events/orders', body); results.push({ ticker, up, count: sell, held: qty, price: up ? price : 1 - price, res: r }); }
    catch (e) { results.push({ ticker, up, error: e.message }); }
  }
  hist.dirty = true; ivFillsChanged(); acct.dirty = acct.fillsDirty = true; daySoon(1500);
  return { results };
});

app.whenReady().then(() => {
  loadCfg();
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640, title: 'Kalshi BTC Hotkeys', backgroundColor: '#090a0c',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setMenuBarVisibility(false);
  // Page errors go to the terminal when started from one (nothing is shown otherwise).
  win.webContents.on('console-message', (e, level, message, line) => { if (level >= 2) console.log('[page]', message, 'line', line); });
  win.loadFile('index.html');
  wsConnect();
});
app.on('window-all-closed', () => app.quit());
