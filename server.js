// Party rooms for Tabo, plus the static site itself. One process, rooms live in memory.
// Rooms are also saved to one small file, so a restart picks up where everyone left off.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { act, addPlayer, clean, create, view } from './public/engine.js';
import { CARDS } from './public/cards.js';

const PORT = +(process.env.PORT || 8787);
const ROOT = path.join(import.meta.dirname, 'public');
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words
const MAX_ROOMS = 300, MAX_PLAYERS = 24, IDLE = 3 * 3600e3;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
};
const rooms = new Map(); // code -> { state, tokens: Map(token -> id), socks: Map(id -> ws), timer, used }

const server = http.createServer(async (req, res) => {
  try {
    const url = req.url.split('?')[0];
    if (url === '/health') return res.writeHead(200, { 'access-control-allow-origin': '*' }).end('ok');
    const file = path.join(ROOT, decodeURIComponent(url === '/' ? '/index.html' : url));
    if (!file.startsWith(ROOT + path.sep)) throw 0;
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
    }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
});

const SAVE = process.env.STATE_DIRECTORY && path.join(process.env.STATE_DIRECTORY, 'rooms.json');
let saving;
function saveNow() {
  clearTimeout(saving); saving = null;
  if (!SAVE) return;
  try {
    writeFileSync(SAVE + '.new', JSON.stringify([...rooms].map(([code, r]) => ({ code, state: r.state, tokens: [...r.tokens], used: r.used }))));
    renameSync(SAVE + '.new', SAVE);
  } catch (e) { console.error('Could not save rooms:', e.message); }
}
function save() { saving ??= setTimeout(saveNow, 500); }
function load() {
  if (!SAVE) return;
  try {
    for (const { code, state, tokens, used } of JSON.parse(readFileSync(SAVE, 'utf8'))) {
      if (Date.now() - used > IDLE || state.deck.length !== CARDS.length) continue;
      state.players.forEach((p) => (p.on = false));
      rooms.set(code, { state, tokens: new Map(tokens), socks: new Map(), used });
    }
  } catch (e) { if (e.code !== 'ENOENT') console.error('Could not load rooms:', e.message); }
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { saveNow(); process.exit(0); });

const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));

function broadcast(code) {
  const r = rooms.get(code);
  if (!r) return;
  const now = Date.now();
  r.used = now;
  save();
  for (const [id, ws] of r.socks) send(ws, { t: 'state', code, v: view(r.state, id, now) });
  clearTimeout(r.timer);
  if (r.state.phase === 'play' && r.state.pausedLeft === null) {
    r.timer = setTimeout(() => { if (act(r.state, { t: 'tick' })) broadcast(code); }, r.state.endsAt - now + 20);
  }
}

function seat(ws, code, name, token) {
  const r = rooms.get(code);
  let id = r.tokens.get(token);
  if (id && !r.state.players.some((p) => p.id === id)) { r.tokens.delete(token); id = null; }
  if (!id) {
    if (!name) return send(ws, { t: 'error', code: token ? 'out' : 'name' });
    if (r.state.players.length >= MAX_PLAYERS) return send(ws, { t: 'error', code: 'full' });
    token = randomUUID();
    id = randomUUID().slice(0, 8);
    r.tokens.set(token, id);
    addPlayer(r.state, id, name);
  }
  const old = r.socks.get(id);
  r.socks.set(id, ws);
  ws.seat = { code, id };
  if (old && old !== ws) { old.seat = null; send(old, { t: 'error', code: 'elsewhere' }); old.close(); }
  r.state.players.find((p) => p.id === id).on = true;
  send(ws, { t: 'seat', code, token });
  broadcast(code);
}

function handle(ws, m) {
  if (m.t === 'ping') return send(ws, { t: 'pong' });
  if (m.t === 'create' && !ws.seat) {
    const name = clean(m.name, 14);
    if (!name) return send(ws, { t: 'error', code: 'name' });
    if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', code: 'busy' });
    let code;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
    rooms.set(code, { state: create(true), tokens: new Map(), socks: new Map(), used: Date.now() });
    return seat(ws, code, name);
  }
  if (m.t === 'join' && !ws.seat) {
    const code = clean(m.code, 4).toUpperCase();
    if (!rooms.has(code)) return send(ws, { t: 'error', code: 'noroom' });
    return seat(ws, code, clean(m.name, 14), typeof m.token === 'string' ? m.token : '');
  }
  if (m.t === 'act' && ws.seat && m.a && typeof m.a === 'object') {
    const { code, id } = ws.seat, r = rooms.get(code);
    if (!r) return;
    const changed = act(r.state, m.a, id);
    for (const [pid, sock] of r.socks) { // anyone who left or was removed
      if (r.state.players.some((p) => p.id === pid)) continue;
      r.socks.delete(pid);
      sock.seat = null;
      send(sock, { t: 'error', code: 'out' });
    }
    if (changed) broadcast(code);
    else send(ws, { t: 'state', code, v: view(r.state, id), no: true }); // put a phone that guessed wrong back in sync
  }
}

const wss = new WebSocketServer({ server, maxPayload: 2048 });
wss.on('connection', (ws) => {
  ws.alive = true;
  let budget = 40;
  const refill = setInterval(() => (budget = Math.min(40, budget + 20)), 1000);
  ws.on('pong', () => (ws.alive = true));
  ws.on('error', () => {});
  ws.on('message', (data) => {
    ws.alive = true;
    if (--budget < 0) return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    // one bad message must never take the other rooms down
    try { if (m && typeof m === 'object') handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => {
    clearInterval(refill);
    const r = ws.seat && rooms.get(ws.seat.code);
    if (!r || r.socks.get(ws.seat.id) !== ws) return;
    r.socks.delete(ws.seat.id);
    const p = r.state.players.find((x) => x.id === ws.seat.id);
    if (p) p.on = false;
    broadcast(ws.seat.code);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
  for (const [code, r] of rooms) {
    if (!r.socks.size && Date.now() - r.used > IDLE) { clearTimeout(r.timer); rooms.delete(code); }
  }
}, 15000);

load();
server.listen(PORT, '127.0.0.1', () => console.log(`Tabo on http://127.0.0.1:${PORT}`));
