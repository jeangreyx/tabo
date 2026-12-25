import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import WebSocket from 'ws';
import { act, addPlayer, create, points, view, LEAD, SKIPS } from './public/engine.js';
import { CARDS } from './public/cards.js';

const T = 1e6;
const party = (n) => {
  const s = create(true);
  for (let i = 0; i < n; i++) addPlayer(s, 'p' + i, 'P' + i);
  return s;
};
const takeTurn = (s, got = 1) => {
  act(s, { t: 'go' }, s.giver, T);
  for (let i = 0; i < got; i++) assert.ok(act(s, { t: 'got', n: s.pos }, s.giver, T + LEAD + i));
  act(s, { t: 'tick' }, null, s.endsAt);
  assert.equal(s.phase, 'recap');
  act(s, { t: 'next' }, s.giver, s.endsAt);
};

test('one-phone turn: scoring, skips, late taps, time up, fixing a result', () => {
  const s = create();
  assert.ok(act(s, { t: 'start' }));
  assert.ok(act(s, { t: 'go' }, null, T));
  assert.ok(!act(s, { t: 'got', n: s.pos }, null, T + 100), 'no scoring during 3-2-1');
  const at = T + LEAD + 1;
  const first = s.pos;
  assert.ok(act(s, { t: 'got', n: first }, null, at));
  assert.ok(!act(s, { t: 'bawal', n: first }, null, at), 'a late tap cannot hit the next card');
  assert.ok(act(s, { t: 'bawal', n: s.pos }, null, at));
  for (let i = 0; i < SKIPS; i++) assert.ok(act(s, { t: 'skip', n: s.pos }, null, at));
  assert.ok(!act(s, { t: 'skip', n: s.pos }, null, at));
  act(s, { t: 'got', n: s.pos }, null, s.endsAt);
  assert.equal(s.phase, 'recap', 'a tap after the bell ends the turn');
  assert.deepEqual(points(s.log), [1, 1]);
  assert.ok(act(s, { t: 'fix', i: s.log.length - 1, r: 'got' }));
  act(s, { t: 'next' });
  assert.deepEqual(s.teams.map((t) => t.score), [2, 1]);
  assert.equal(s.turn, 1);
});

test('pause keeps the remaining time and blocks play', () => {
  const s = create();
  act(s, { t: 'start' }); act(s, { t: 'go' }, null, T);
  act(s, { t: 'pause' }, null, s.startAt + 10000);
  assert.ok(!act(s, { t: 'got', n: s.pos }, null, s.endsAt + 5000));
  act(s, { t: 'resume' }, null, T * 2);
  assert.equal(s.endsAt, T * 2 + 50000);
});

test('ties play on, then a winner ends it, and cards never repeat until the deck runs out', () => {
  const s = create();
  act(s, { t: 'opts', rounds: 3 }); act(s, { t: 'start' });
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    act(s, { t: 'go' }, null, T);
    seen.add(s.deck[s.pos % s.deck.length]);
    act(s, { t: 'got', n: s.pos }, null, T + LEAD); act(s, { t: 'tick' }, null, s.endsAt);
    act(s, { t: 'next' });
  }
  assert.equal(s.phase, 'ready', 'tied after the last round');
  assert.equal(seen.size, 6);
  takeTurnSolo(s, 2); takeTurnSolo(s, 0);
  assert.equal(s.phase, 'final');
  for (let i = 0; i < CARDS.length * 2; i++) { act(s, { t: 'lobby' }, null, T); act(s, { t: 'start' }, null, T); act(s, { t: 'go' }, null, T); assert.ok(view(s, null, T).card.w); }
});
function takeTurnSolo(s, got) {
  act(s, { t: 'go' }, null, T);
  for (let i = 0; i < got; i++) act(s, { t: 'got', n: s.pos }, null, T + LEAD);
  act(s, { t: 'tick' }, null, s.endsAt); act(s, { t: 'next' });
}

test('party: roles, secrecy, and fair turns with uneven teams', () => {
  const s = party(7);
  assert.ok(!act(s, { t: 'start' }, 'p1'), 'only the host starts');
  act(s, { t: 'opts', rounds: 8 }, 'p0'); act(s, { t: 'start' }, 'p0');
  act(s, { t: 'go' }, s.giver, T);
  const mate = s.players.find((p) => p.team === 0 && p.id !== s.giver).id;
  const rival = s.players.find((p) => p.team === 1).id;
  const hidden = CARDS[s.deck[s.pos % s.deck.length]][0];
  assert.equal(view(s, mate).card, null);
  assert.ok(!JSON.stringify(view(s, mate)).includes(JSON.stringify(hidden)), 'guessers are never sent the word');
  assert.equal(view(s, rival).card.w, hidden);
  assert.equal(view(s, rival).next, null);
  assert.ok(!act(s, { t: 'got', n: s.pos }, mate, T + LEAD));
  assert.ok(!act(s, { t: 'got', n: s.pos }, rival, T + LEAD));
  assert.ok(act(s, { t: 'bawal', n: s.pos }, rival, T + LEAD));
  act(s, { t: 'tick' }, null, s.endsAt); act(s, { t: 'next' }, s.giver);
  while (s.turn < 12) takeTurn(s, 1);
  const by = (t) => s.players.filter((p) => p.team === t).map((p) => p.turns);
  assert.deepEqual(by(1), [2, 2, 2]);
  assert.ok(Math.max(...by(0)) - Math.min(...by(0)) <= 1);
});

test('five pairs: everyone dealt out, order, Bawal costs a point, ties at the top play on', () => {
  const s = party(10);
  act(s, { t: 'opts', teams: 5, rounds: 3 }, 'p0');
  assert.deepEqual(s.teams.map((_, t) => s.players.filter((p) => p.team === t).length), [2, 2, 2, 2, 2]);
  assert.ok(act(s, { t: 'start' }, 'p0'));
  for (let i = 0; i < 15; i++) {
    assert.equal(s.players.find((p) => p.id === s.giver).team, i % 5);
    assert.equal(s.players.filter((p) => view(s, p.id).role === 'guesser').length, 1);
    act(s, { t: 'go' }, s.giver, T);
    if (i === 2) act(s, { t: 'bawal', n: s.pos }, s.players.find((p) => p.team === 4).id, T + LEAD);
    act(s, { t: 'tick' }, null, s.endsAt); act(s, { t: 'next' }, s.giver);
  }
  assert.deepEqual(s.teams.map((t) => t.score), [0, 0, -1, 0, 0]);
  assert.equal(s.phase, 'ready', 'a tie for first plays another round');
  for (let i = 0; i < 5; i++) takeTurn(s, i === 3 ? 2 : 0);
  assert.equal(s.phase, 'final');
  act(s, { t: 'lobby' }, 'p0'); act(s, { t: 'opts', teams: 2 }, 'p0');
  assert.ok(s.players.every((p) => p.team < 2));
});

test('party: "let someone else go" works through the whole team', () => {
  const s = party(8);
  act(s, { t: 'start' }, 'p0');
  const asked = [s.giver];
  for (let i = 0; i < 3; i++) { act(s, { t: 'other' }, 'p0'); asked.push(s.giver); }
  assert.equal(new Set(asked).size, 4);
  act(s, { t: 'other' }, 'p0');
  assert.equal(s.giver, asked[0]);
});

test('party: people leaving, joining late, and hostile input never break a room', () => {
  const s = party(4);
  act(s, { t: 'start' }, 'p0'); act(s, { t: 'go' }, s.giver, T);
  act(s, { t: 'leave' }, s.giver, T + LEAD);
  assert.equal(s.phase, 'recap');
  act(s, { t: 'next' }, 'p1');
  addPlayer(s, 'late', 'Late');
  const kinds = ['opts', 'name', 'team', 'kick', 'start', 'other', 'go', 'got', 'skip', 'bawal', 'pause', 'resume', 'fix', 'next', 'lobby', 'tick', '__proto__', undefined];
  const junk = [undefined, null, -1, 0, 1, 1e9, NaN, '', 'x', {}, [], 'p1', 'late', '__proto__'];
  const any = (a) => a[Math.floor(Math.random() * a.length)];
  let now = T;
  for (let i = 0; i < 60000; i++) {
    now += Math.random() * 3000;
    if (!s.players.length) addPlayer(s, any(['p1', 'late']), 'Back');
    const a = { t: any(kinds), n: Math.random() < 0.6 ? s.pos : any(junk), id: any(junk), team: any(junk), i: any(junk), r: any(['got', 'bawal', 'x', null]), name: any(junk), secs: any(junk), rounds: any(junk), teams: any([2, 3, 4, 5, 'x', null]) };
    act(s, a, any(['p0', 'p1', 'p2', 'p3', 'late', 'nobody', null]), now);
    const v = view(s, 'p1', now);
    assert.ok(['lobby', 'ready', 'play', 'recap', 'final'].includes(v.phase) && Number.isFinite(v.left));
    assert.ok(s.teams.every((t) => Number.isInteger(t.score) && t.name));
  }
});

test('server: ten phones, reconnects, redaction, bad messages', async (t) => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const dir = mkdtempSync(path.join(tmpdir(), 'tabo-'));
  let proc;
  const boot = () => {
    proc = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: port, STATE_DIRECTORY: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
    return new Promise((ok) => proc.stdout.once('data', ok));
  };
  t.after(() => { proc.kill(); rmSync(dir, { recursive: true }); });
  await boot();
  const connect = async (hello) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`), c = { ws, v: null, seat: null, err: null, n: 0 };
    ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'state') { c.v = m.v; c.n++; } if (m.t === 'seat') c.seat = m; if (m.t === 'error') c.err = m.code; });
    await new Promise((ok) => ws.on('open', ok));
    ws.send(JSON.stringify(hello));
    c.act = (a) => ws.send(JSON.stringify({ t: 'act', a }));
    return c;
  };
  const until = async (f, what) => { for (let i = 0; i < 300; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('timed out: ' + what); };
  const host = await connect({ t: 'create', name: 'Ate Joy' });
  await until(() => host.v, 'room opens');
  const code = host.seat.code;
  const rest = await Promise.all(Array.from({ length: 9 }, (_, i) => connect({ t: 'join', code: code.toLowerCase(), name: i ? 'Pinsan ' + i : '<img src=x>' })));
  const all = [host, ...rest];
  await until(() => all.every((c) => c.v?.players.length === 10), 'everyone sees ten players');
  host.act({ t: 'start' }); await until(() => all.every((c) => c.v.phase === 'ready'), 'ready');
  const giver = all.find((c) => c.v.role === 'giver');
  giver.act({ t: 'go' }); await until(() => all.every((c) => c.v.phase === 'play'), 'play');
  assert.equal(all.filter((c) => c.v.card).length, 6, 'the giver and five rivals see the card');
  await new Promise((r) => setTimeout(r, LEAD + 50));
  const n = giver.v.n;
  all.filter((c) => c.v.role === 'watcher').forEach((c) => c.act({ t: 'bawal', n })); // everyone slams the buzzer at once
  await until(() => all.every((c) => c.v.n === n + 1), 'one card moves');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(giver.v.log.length, 1, 'five buzzes cost one card');
  giver.ws.terminate();
  await until(() => host === giver || host.v.players.some((p) => !p.on), 'drop is noticed');
  const back = await connect({ t: 'join', code, token: giver.seat.token });
  await until(() => back.v?.role === 'giver', 'the giver gets their seat back');
  assert.equal(back.v.log.length, 1);
  const w = all.find((c) => c.v.role === 'watcher');
  ['', 'null', '[]', '{"t":"act"}', '{"t":"act","a":null}', '{"t":"act","a":{"t":"got","n":{}}}', '{"t":"join"}', '{"t":"create"}', '{"t":"act","a":{"t":"name","team":"length","name":"x"}}', '{"t":"act","a":{"t":"fix","i":"length","r":"got"}}'].forEach((x) => w.ws.send(x));
  const lost = await connect({ t: 'join', code: 'AAAA', name: 'x' });
  await until(() => lost.err === 'noroom', 'unknown room is reported');
  const noName = await connect({ t: 'join', code, name: '  ' });
  await until(() => noName.err === 'name', 'a name is required');
  const big = await connect({ t: 'ping' }); big.ws.on('error', () => {}); big.ws.send('x'.repeat(9000));
  await until(() => big.ws.readyState === 3, 'oversized messages are cut off');
  for (const p of ['/..%2fserver.js', '/%2e%2e/package.json', '/%', '/nope']) assert.equal((await fetch(`http://127.0.0.1:${port}${p}`)).status, 404);
  await new Promise((ok) => { const c = net.connect(port, '127.0.0.1', () => c.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')); c.on('data', () => {}); c.on('close', ok); });
  assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 200);
  proc.kill(); await new Promise((ok) => proc.on('exit', ok)); // restart in the middle of a turn
  await boot();
  const again = await connect({ t: 'join', code, token: giver.seat.token });
  await until(() => again.v?.role === 'giver' && again.v.phase === 'play' && again.v.log.length === 1, 'the turn survives a restart');
  again.ws.terminate();
  [...all, back, noName, lost].forEach((c) => c.ws.terminate());
});
