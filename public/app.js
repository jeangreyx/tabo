import * as rules from './engine.js';
import { CARDS } from './cards.js';
import { SERVER } from './config.js';
import { sfx, buzz, unlock, soundOn, setSound } from './sfx.js';
import { TABO, TSINELAS, ICON } from './art.js';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app'), dlg = $('#dlg'), net = $('#net');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const now = () => performance.now();
const KINDS = { pagkain: 'Pagkain', sikat: 'Sikat', lugar: 'Lugar', buhay: 'Buhay Pinoy', palabas: 'Palabas', kahit: 'Kahit ano' };

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('tabo.' + k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem('tabo.' + k) : localStorage.setItem('tabo.' + k, JSON.stringify(v)); } catch {} },
};

// h('button.big', { onclick }, 'Text') -> element. Strings always become text, never markup.
function h(spec, props, ...kids) {
  const [tag, ...cls] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'html') el.innerHTML = v; // only ever our own art.js strings
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const say = (t) => ($('#say').textContent = t);

/* ---------- where the game lives: this phone, or a party room ---------- */

let mode = null;      // null (home), 'solo', 'party'
let solo = null;      // engine state for one-phone play
let v = null;         // the latest view
let deadline = 0, leadEnd = 0; // on this phone's own clock

function receive(view) {
  const prev = v;
  v = view;
  deadline = now() + v.left;
  leadEnd = now() + v.lead;
  stayAwake();
  render(prev);
}

function dispatch(a) {
  if (mode === 'solo') {
    if (rules.act(solo, a)) { store.set('solo', solo); if (a.t !== 'name') receive(rules.view(solo)); } // redrawing mid-edit would swallow the next tap
  } else if (mode === 'party') link.send({ t: 'act', a });
}

function loadSolo() {
  const s = store.get('solo');
  // a new deck size makes a saved shuffle meaningless
  if (!s || s.party || s.deck?.length !== CARDS.length || !s.opts || !rules.TEAMS.includes(s.teams?.length) || !s.log || !s.phase) return null;
  if (s.phase === 'play' && s.pausedLeft === null) {
    s.pausedLeft = Math.max(0, Math.min(s.endsAt - Date.now(), s.opts.secs * 1000));
    if (s.pausedLeft < 1000) s.pausedLeft = 1000;
  }
  return s;
}

/* ---------- party connection ---------- */

let server = SERVER;
// The room server's address can change; ask for the current one when we can't get through.
async function findServer() {
  try {
    const text = await (await fetch(`config.js?${Date.now()}`, { cache: 'no-store' })).text();
    server = text.match(/SERVER = '(https:[^']+)'/)?.[1] || server;
  } catch {}
}

const link = {
  ws: null, hello: null, seat: null, tries: 0, timer: 0, heard: 0,
  url() {
    const base = /github\.io$/.test(location.hostname) ? server : location.origin;
    return base && base.replace(/^http/, 'ws');
  },
  open(hello) {
    this.close();
    this.hello = hello; this.tries = 0;
    this.dial();
  },
  dial() {
    clearTimeout(this.timer);
    if (!this.hello) return;
    let ws;
    try { ws = new WebSocket(this.url()); } catch { return this.lost(null); }
    this.ws = ws;
    this.heard = now();
    ws.onopen = () => ws.send(JSON.stringify(this.hello));
    ws.onmessage = (e) => { if (ws === this.ws) { this.heard = now(); this.on(JSON.parse(e.data)); } };
    ws.onclose = () => this.lost(ws);
    ws.onerror = () => ws.close();
  },
  lost(ws) {
    if (ws !== this.ws && ws) return;
    this.ws = null;
    if (!this.hello) return;
    this.tries++;
    if (mode !== 'party' && this.tries >= 4) {
      this.close();
      return joinFailed("Can't reach the party room server. Check your internet, or play on one phone. That always works.");
    }
    if (mode === 'party') banner('Reconnecting…');
    if (this.tries >= 2) findServer();
    this.timer = setTimeout(() => this.dial(), Math.min(4000, 250 * 2 ** this.tries));
  },
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); },
  close() {
    clearTimeout(this.timer);
    this.hello = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  },
  on(m) {
    if (m.t === 'seat') {
      this.seat = { code: m.code, token: m.token };
      this.hello = { t: 'join', ...this.seat };
      this.tries = 0;
      store.set('seat', this.seat);
      mode = 'party';
      ui.force = true;
      banner('');
      dlg.open && dlg.close();
      history.replaceState(null, '', '?room=' + m.code);
    }
    if (m.t === 'state') { if (m.no) ui.force = true; receive(m.v); }
    if (m.t === 'error') {
      const why = {
        noroom: "That room isn't open. Check the code, or start a new room.",
        full: 'That room is full.',
        busy: 'The server is full right now. Play on one phone instead.',
        name: 'Type your name first.',
        out: "You're no longer in that room.",
        elsewhere: 'You opened this room in another tab, so this one stopped.',
      }[m.code] || 'Something went wrong. Try again.';
      this.close();
      if (m.code !== 'elsewhere') store.set('seat', null);
      joinFailed(why);
    }
  },
};
setInterval(() => {
  if (!link.ws) return;
  if (now() - link.heard > 14000) { const w = link.ws; w.onclose = null; w.close(); return link.lost(w); }
  link.send({ t: 'ping' });
}, 5000);

function banner(text) { net.textContent = text; net.hidden = !text; }
function joinFailed(text) {
  banner('');
  goHome();
  ask(text, [['OK']]);
}

/* ---------- small shared pieces ---------- */

function ask(title, buttons, body) {
  dlg.replaceChildren(h('form', { method: 'dialog' }, h('h2', null, title), body,
    h('.stack', null, buttons.map(([text, fn, cls = '']) =>
      h('button.btn' + (cls && '.' + cls), { onclick: fn && (() => setTimeout(fn)) }, text)))));
  if (!dlg.open) dlg.showModal();
  dlg.inert = true; // a double tap must not answer the question it just opened
  setTimeout(() => (dlg.inert = false), 350);
}

function howTo() {
  ask('How to play', [['Got it', null, 'go']], h('.rules', null,
    h('p', null, 'Get your team to say the big word on the card. You can’t say the five words under it, any part of the big word, or act it out.'),
    h('dl', null,
      h('dt.got', null, 'Got it'), h('dd', null, 'They guessed it. One point for your team.'),
      h('dt.bawal', null, 'Bawal'), h('dd', null, 'You said a forbidden word. The other team gets the point. With 3 or more teams, your team loses one instead.'),
      h('dt.skip', null, 'Skip'), h('dd', null, `No points. You get ${rules.SKIPS} each turn.`)),
    h('p', null, 'Tagalog, English, Taglish, all allowed. If there’s an argument, you can change any result when the turn ends.')));
}

const soundButton = () => {
  const b = h('button.icon', { 'aria-label': 'Sound', 'aria-pressed': String(soundOn()), html: soundOn() ? ICON.sound : ICON.mute });
  b.onclick = () => { setSound(!soundOn()); b.innerHTML = soundOn() ? ICON.sound : ICON.mute; b.setAttribute('aria-pressed', String(soundOn())); };
  return b;
};

const quitButton = () => h('button.icon', {
  'aria-label': mode === 'solo' ? 'Back to start' : 'Leave room', html: ICON.close,
  onclick: () => mode === 'solo'
    ? ask('Go back to the start?', [['Go back', goHome, 'bad'], ['Keep playing']], h('p', null, 'Your game is saved on this phone.'))
    : ask('Leave the room?', [['Leave', leave, 'bad'], ['Stay']], h('p', null, 'The others can keep playing without you.')),
});
function leave() { link.send({ t: 'act', a: { t: 'leave' } }); store.set('seat', null); setTimeout(() => { link.close(); goHome(); }, 60); }

const minus = (n) => String(n).replace('-', '−');
const slabs = (vw) => h('.slabs' + (vw.teams.length > 2 ? '.many' : ''), null, vw.teams.map((t, i) =>
  h(`.slab.t${i}` + (vw.phase === 'ready' && vw.active === i ? '.on' : ''), null, h('span', null, t.name), h('b', null, minus(t.score)))));

function radios(name, label, values, fmt, current, disabled, onpick) {
  return h('fieldset.pick', { disabled }, h('legend', null, label), h('.seg', null, values.map((x) => {
    const input = h('input', { type: 'radio', name, value: x, id: `${name}${x}`, onchange: () => onpick(x) });
    input.checked = x === current;
    return h('label', { for: `${name}${x}` }, input, h('span', null, fmt(x)));
  })));
}

function cardFace(c, cls = '') {
  return h('.card' + cls, { 'data-k': c.k },
    h('.band', null, h('span.kind', null, KINDS[c.k]), h('.word', null, c.w)),
    h('ul', { 'aria-label': 'Forbidden words' }, c.f.map((x) => h('li', null, x))));
}
function cardBack(text) {
  return h('.card.back', null, h('.lozenge', null, h('i', { html: TABO }), text && h('span', null, text)));
}
// Shrink the big word until it fits its band.
function fit(card) {
  const w = $('.word', card), band = $('.band', card);
  if (!w || !band.clientWidth) return card;
  let size = Math.min(76, band.clientWidth * 0.23);
  do w.style.fontSize = size + 'px';
  while ((w.scrollWidth > w.clientWidth || w.offsetTop + w.offsetHeight > band.clientHeight - 6) && (size -= 2) > 18);
  return card;
}

/* ---------- screens ---------- */

let last = '';
function render(prev) {
  if (v.phase === 'play') { last = ''; return play(); }
  const key = JSON.stringify({ ...v, left: 0, lead: 0 });
  if (key === last) return;
  last = key;
  const changed = prev?.phase !== v.phase || prev?.turn !== v.turn;
  if (prev?.phase === 'play' && v.phase === 'recap') { sfx.gong(); buzz([90, 60, 90]); say("Time's up"); }
  if (v.phase === 'final' && prev && prev.phase !== 'final') { sfx.win(); buzz([60, 50, 60, 50, 160]); }
  ui = {};
  const f = document.activeElement;
  const keep = f && f.id && f.tagName === 'INPUT' && f.type === 'text' ? [f.id, f.value, f.selectionStart] : null;
  const scroll = changed ? 0 : $('.scroll')?.scrollTop || 0;
  app.replaceChildren({ lobby, ready, recap, final }[v.phase]());
  if ($('.scroll')) $('.scroll').scrollTop = scroll;
  if (keep && $('#' + keep[0])) { const i = $('#' + keep[0]); i.value = keep[1]; i.focus(); i.setSelectionRange(keep[2], keep[2]); i.onblur = i.onchange; }
  if (v.phase === 'final' && changed) confetti();
  if (changed && prev) { // excited thumbs are still tapping when a screen changes; don't let them press the new button
    app.inert = true;
    clearTimeout(render.t);
    render.t = setTimeout(() => (app.inert = false), prev.phase === 'play' ? 900 : 400);
  }
}

function goHome() {
  app.inert = false;
  mode = null; v = null; last = ''; ui = {};
  history.replaceState(null, '', location.pathname);
  home();
}

function home(code = '') {
  const saved = loadSolo();
  const inGame = saved && saved.phase !== 'lobby' && saved.phase !== 'final';
  const spill = ['Kilig|kahit', 'Adobo|pagkain', 'Chismis|buhay'].map((x) => x.split('|'));
  app.replaceChildren(h('section.home.scroll', null,
    h('.corner', null, soundButton()),
    h('.hero', null,
      h('.pour', { 'aria-hidden': 'true' },
        spill.map(([w, k], i) => h(`.drop.d${i}`, { 'data-k': k }, w)), h('.dipper', { html: TABO })),
      h('h1', null, 'Tabo!'),
      h('p', null, 'The Pinoy party game of words you’re not allowed to say.')),
    h('.stack', null,
      inGame && h('button.btn.go', { onclick: () => { link.close(); banner(''); mode = 'solo'; solo = saved; receive(rules.view(solo)); } }, 'Continue your game'),
      h('button.btn' + (inGame ? '' : '.go'), { onclick: () => inGame ? ask('Start a new game?', [['Start new game', startSolo, 'bad'], ['Keep my game']], h('p', null, 'This erases the score of the game you left.')) : startSolo() }, 'Play on one phone', h('small', null, 'Pass it around. Works without wifi.')),
      h('button.btn', { onclick: () => partyDialog(code) }, 'Play on everyone’s phones', h('small', null, 'One of you starts a room, the rest join.')),
      h('button.text', { onclick: howTo }, 'How to play'))));
}

function startSolo() {
  link.close(); banner('');
  const old = loadSolo();
  solo = rules.create();
  if (old) { // keep names, settings and our place in the deck, so cards don't repeat
    Object.assign(solo, { deck: old.deck, pos: old.pos + (old.phase === 'play' ? 1 : 0), opts: old.opts });
    solo.teams = old.teams.map((t) => ({ name: t.name, score: 0 }));
  }
  mode = 'solo';
  store.set('solo', solo);
  receive(rules.view(solo));
}

function partyDialog(code = '') {
  const name = h('input', { type: 'text', id: 'pname', maxlength: 14, autocomplete: 'given-name', autocapitalize: 'words', enterkeyhint: 'go', required: true });
  const room = h('input.code', { type: 'text', id: 'pcode', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go' });
  name.value = store.get('name') || '';
  room.value = code;
  const err = h('p.err', { role: 'alert' });
  let busy = false;
  const go = (join) => {
    if (busy) return;
    const n = name.value.trim(), c = room.value.trim().toUpperCase();
    if (!n) { err.textContent = 'Type your name first.'; return name.focus(); }
    if (join && c.length !== 4) { err.textContent = 'The room code has 4 letters.'; return room.focus(); }
    if (!link.url()) return (err.textContent = "Party rooms aren't switched on yet. Play on one phone.");
    busy = true;
    err.textContent = 'Connecting…';
    store.set('name', n);
    const seat = store.get('seat');
    link.open(join ? { t: 'join', code: c, name: n, token: seat?.code === c ? seat.token : undefined } : { t: 'create', name: n });
  };
  dlg.replaceChildren(h('form', { onsubmit: (e) => { e.preventDefault(); go(!!room.value.trim()); } },
    h('h2', null, code ? `Join room ${code}` : 'Play on everyone’s phones'),
    h('label', null, 'Your name', name),
    code ? room.value && h('span', { hidden: true }, room) : h('label', null, 'Room code, if someone already started one', room),
    err,
    h('.stack', null,
      h('button.btn.go', { type: 'submit' }, code ? 'Join' : 'Join room'),
      !code && h('button.btn', { type: 'button', onclick: () => go(false) }, 'Start a new room'),
      h('button.text', { type: 'button', onclick: () => { link.close(); dlg.close(); goHome(); } }, 'Cancel'))));
  if (!code) {
    const submit = $('.go', dlg);
    const sync = () => (submit.hidden = !room.value.trim());
    room.oninput = sync; sync();
  }
  if (!dlg.open) dlg.showModal();
  if (!name.value) name.focus();
}

function lobby() {
  const locked = !v.boss;
  const set = (a) => dispatch({ t: 'opts', ...a });
  const url = `${location.origin}${location.pathname}?room=${link.seat?.code}`;
  const mine = v.players.find((p) => p.id === v.me);
  const teamName = (i) => h('input', {
    type: 'text', id: `team${i}`, maxlength: 18, value: v.teams[i].name, disabled: locked, 'aria-label': `Team ${i + 1} name`,
    onchange: (e) => e.target.value.trim() ? dispatch({ t: 'name', team: i, name: e.target.value }) : (e.target.value = v.teams[i].name),
  });
  return h('section.lobby', null,
    h('header.bar', null, quitButton(), h('h2', null, v.party ? 'Your room' : 'Set up the game'), soundButton()),
    h('.scroll', null,
      v.party && h('.invite', null,
        h('.qr', { role: 'img', 'aria-label': 'QR code to join this room' }, qr(url)),
        h('div', null, h('p', null, 'Room code'), h('strong', null, link.seat.code),
          h('button.btn.small', { onclick: (e) => share(url, e.currentTarget) }, 'Send link'))),
      radios('teams', v.party ? 'Teams (changing this deals everyone out again)' : 'Teams', rules.TEAMS, String, v.teams.length, locked, (teams) => set({ teams })),
      h('.teams', null, v.teams.map((_, i) => h(`.team.t${i}`, null, teamName(i),
        v.party && h('ul', null, v.players.filter((p) => p.team === i).map((p) => h('li' + (p.on ? '' : '.off'), null,
          v.boss && p.id !== v.me
            ? h('button', { onclick: () => managePlayer(p) }, p.name, h('small', null, p.on ? 'Move' : 'Offline'))
            : h('span', null, p.name, p.id === v.me && h('small', null, 'You'))))),
        v.party && mine && mine.team !== i && h('button.btn.small', { onclick: () => dispatch({ t: 'team', team: i }) }, 'Join this team')))),
      radios('secs', 'Seconds per turn', rules.SECS, String, v.opts.secs, locked, (secs) => set({ secs })),
      radios('rounds', 'Rounds', rules.ROUNDS, String, v.opts.rounds, locked, (rounds) => set({ rounds })),
      h('p.hint', null, `Each team gives clues ${v.opts.rounds} times. About ${Math.round(v.opts.rounds * v.teams.length * (v.opts.secs + 30) / 300) * 5} minutes in all.`)),
    h('footer', null,
      v.boss
        ? h('button.btn.go', { disabled: !v.canStart, onclick: () => { document.activeElement?.blur?.(); dispatch({ t: 'start' }); } }, v.canStart ? 'Start the game' : 'Each team needs 2 players')
        : h('p.wait', null, `Waiting for ${hostName()} to start the game.`)));
}
const nameOf = (id) => v.players.find((p) => p.id === id)?.name || 'someone';
const hostName = () => v.players.find((p) => p.on)?.name || 'the host';

function managePlayer(p) {
  ask(p.name, [
    ...v.teams.map((t, i) => [`Move to ${t.name}`, () => dispatch({ t: 'team', id: p.id, team: i })]).filter((_, i) => i !== p.team),
    ['Remove from the room', () => dispatch({ t: 'kick', id: p.id }), 'bad'], ['Cancel', null, 'text']]);
}

async function share(url, b) {
  const text = 'Join our Tabo! room';
  try { if (navigator.share) return await navigator.share({ title: 'Tabo!', text, url }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } catch { ask('Send them this link', [['Done']], h('p.url', null, url)); }
}

let qrLib;
function qr(url) {
  const box = h('div');
  const paint = () => {
    const q = qrLib(0, 'M'); q.addData(url); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    box.innerHTML = `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
  };
  if (qrLib) paint(); else import('./qr.js').then((m) => { qrLib = m.default; paint(); }).catch(() => {});
  return box;
}

function ready() {
  const N = v.teams.length, us = v.teams[v.active].name, them = N === 2 ? v.teams[1 - v.active].name : 'the other teams';
  const extra = v.turn >= v.opts.rounds * N;
  const mineToGive = v.role === 'giver';
  let title, text;
  if (!v.party) {
    title = `Pass the phone to ${us}`;
    text = `Pick someone to give clues. ${N === 2 ? them : 'Everyone else'}, stand behind them and watch for forbidden words.`;
  } else if (!v.giver) {
    title = `${us} has no players`; text = 'Someone needs to switch teams.';
  } else if (mineToGive) {
    title = `You’re up, ${nameOf(v.me)}`; text = `Only you and ${them} will see the card. Get ${us} to guess it.`;
  } else if (v.role === 'watcher') {
    title = `${nameOf(v.giver)} gives the clues`; text = 'You’ll see the card too. Hit the buzzer if you hear a forbidden word.';
  } else {
    title = `${nameOf(v.giver)} gives the clues`; text = 'You’re guessing. Shout out everything you can think of.';
  }
  const runs = !v.party || mineToGive || v.boss;
  return h(`section.ready.t${v.active}`, null,
    h('header.bar', null, quitButton(), h('p', null, extra ? 'Tabla! One more turn each.' : `Round ${Math.floor(v.turn / N) + 1} of ${v.opts.rounds}`), soundButton()),
    slabs(v),
    h('.call', null, h('h2', null, title), h('p', null, text)),
    h('footer.stack', null,
      !v.party || mineToGive ? h('button.btn.go', { onclick: () => dispatch({ t: 'go' }) }, v.party ? 'Start my turn' : 'Start the turn')
        : h('p.wait', null, v.giver ? `Waiting for ${nameOf(v.giver)} to start.` : ''),
      v.party && runs && v.giver && h('button.text', { onclick: () => dispatch({ t: 'other' }) }, 'Let someone else go'),
      v.party && v.players.length > 0 && !v.giver && h('button.btn', { onclick: () => dispatch({ t: 'team', team: v.active }) }, `Join ${us}`)));
}

const RESULT = { got: ['Got it', '+1'], bawal: ['Bawal', '+1 them'], skip: ['Skipped', '0'], none: ['No point', '0'] };
function recap() {
  const [us, them] = rules.points(v.log);
  const runs = v.boss || v.role === 'giver';
  const done = v.log.length;
  const N = v.teams.length, pair = N === 2;
  const finalTurn = v.turn + 1 >= v.opts.rounds * N && (v.turn + 1) % N === 0;
  return h(`section.recap.t${v.active}`, null,
    h('header.bar', null, h('span'), h('h2', null, 'Time’s up!'), h('span')),
    h('.tally' + (pair ? '' : '.one'), null,
      h(`.t${v.active}`, null, h('b', null, pair || us >= them ? `+${pair ? us : us - them}` : minus(us - them)), h('span', null, v.teams[v.active].name)),
      pair && h(`.t${1 - v.active}`, null, h('b', null, `+${them}`), h('span', null, v.teams[1 - v.active].name))),
    h('p.hint', null, runs ? 'Any arguments? Tap a result to change it.' : `${nameOf(v.giver)} can change a result if there’s an argument.`),
    h('ol.scroll', null, v.log.map((x, i) => {
      const [text, pts] = RESULT[x.r];
      const order = ['got', 'bawal', i === done - 1 && x.r !== 'skip' ? 'none' : 'skip'];
      const nextR = order[(order.indexOf(x.r) + 1) % 3];
      return h('li', { 'data-k': x.k }, h('span', null, x.w, x.r === 'bawal' && x.by && x.by !== v.giver && h('small', null, `Buzzed by ${nameOf(x.by)}`)),
        h(`button.${x.r}`, { disabled: !runs, 'aria-label': `${x.w}: ${text}. Change`, onclick: () => { sfx.lift(); dispatch({ t: 'fix', i, r: nextR }); } }, text, h('small', null, x.r === 'bawal' && !pair ? '−1' : pts)));
    })),
    h('footer', null, runs
      ? h('button.btn.go', { onclick: () => dispatch({ t: 'next' }) }, finalTurn ? 'See the score' : `Next up: ${v.teams[(v.active + 1) % N].name}`)
      : h('p.wait', null, `Waiting for ${nameOf(v.giver)} to continue.`)));
}

function final() {
  const [first, second] = v.teams.map((t) => t.score).sort((a, b) => b - a);
  const w = v.teams.findIndex((t) => t.score === first);
  const top = (k) => v.players.reduce((a, b) => ((b[k] || 0) > (a?.[k] || 0) ? b : a), null);
  const talk = top('got'), guard = top('buzz');
  return h(`section.final.t${w}`, null,
    h('header.bar', null, quitButton(), h('span'), soundButton()),
    h('.call', null, h('.dipper', { html: TABO }), h('h2', null, `Panalo ang ${v.teams[w].name}!`),
      h('p', null, `By ${plural(first - second, 'point', 'points')}.`)),
    slabs(v),
    (talk || guard) && h('.awards', null,
      talk && h('p', null, h('b', null, 'Pinakamadaldal'), `${talk.name}, ${plural(talk.got, 'card', 'cards')} guessed`),
      guard && h('p', null, h('b', null, 'Bantay sarado'), `${guard.name}, ${plural(guard.buzz, 'catch', 'catches')}`)),
    h('footer', null, v.boss ? h('button.btn.go', { onclick: () => dispatch({ t: 'lobby' }) }, 'Play again')
      : h('p.wait', null, `Waiting for ${hostName()} to start another.`)));
}

function confetti() {
  if (calm.matches) return;
  const box = h('.confetti', { 'aria-hidden': 'true' });
  for (let i = 0; i < 44; i++) {
    const p = h('i', { 'data-k': Object.keys(KINDS)[i % 6], style: `left:${Math.random() * 100}%` });
    box.append(p);
    p.animate([{ transform: 'translateY(-60px) rotate(0)' }, { transform: `translate(${Math.random() * 120 - 60}px, 110vh) rotate(${Math.random() * 900 - 450}deg)` }],
      { duration: 2200 + Math.random() * 2200, delay: Math.random() * 900, easing: 'cubic-bezier(.3,.1,.7,1)', fill: 'both' });
  }
  app.append(box);
  setTimeout(() => box.remove(), 5600);
}

/* ---------- the turn itself ---------- */

let ui = {}; // live elements for the turn on screen

function play() {
  if (ui.turn !== v.turn || ui.role !== v.role || ui.boss !== v.boss || !ui.root) mount();
  // 1. put every finished card where it belongs
  for (const e of v.log) {
    const c = ui.cards.get(e.n);
    if (c?.r === e.r) continue;
    if (c) { c.el?.remove(); ui.cards.delete(e.n); } // our guess was overruled, e.g. they buzzed first
    land(e, ui.live);
  }
  // 2. show the current card, unless this phone has already moved ahead of the server
  const ahead = ui.n > v.n && !ui.force && !v.paused && now() - ui.tapped < 2500;
  if (!ahead && (ui.n !== v.n || (!ui.card && v.card))) {
    for (const [n, c] of ui.cards) if (n >= v.n) { c.el?.remove(); ui.cards.delete(n); }
    ui.skips = v.skips;
    // someone else changed the card: ignore thumbs that were aimed at the last one
    if (v.party && ui.live && ui.card) ui.lock = now() + 700;
    show(v.card, v.n);
  }
  if (!ahead) ui.skips = v.skips;
  ui.force = false;
  ui.live = true;
  ui.paused.hidden = !v.paused;
  ui.root.classList.toggle('stopped', v.paused);
  ui.slot.inert = ui.dock.inert = v.paused;
  paintCounts();
  clock();
}

function mount() {
  const giver = v.role === 'solo' || v.role === 'giver';
  const btn = (r, text, small) => h(`button.key.${r}`, { onclick: () => tap(r) }, text, small);
  const el = ui = { turn: v.turn, role: v.role, boss: v.boss, cards: new Map(), n: -1, live: false, lock: 0, tapped: 0, skips: v.skips, streak: 0, secs: null };
  el.root = h(`section.play.t${v.active}.${v.role}`, null,
    h('header.bar', null,
      v.boss || giver ? h('button.icon', { 'aria-label': 'Pause', html: ICON.pause, onclick: () => dispatch({ t: 'pause' }) }) : h('span'),
      el.time = h('b.time', { role: 'timer' }), h('span')),
    el.flags = h('.flags', { 'aria-hidden': 'true' }, Array.from({ length: 12 }, (_, i) => h('i', { style: `--i:${i}` }))),
    el.slot = h('.slot'),
    h('.table', null,
      el.pBawal = h('.pile.bawal', null, h('b'), h('span', null, 'Bawal')),
      el.pGot = h('.pile.got', null, h('b'), h('span', null, v.teams[v.active].name))),
    el.felt = h('.felt', { 'aria-hidden': 'true' }),
    el.dock = h('.dock', null, giver
      ? [btn('skip', 'Skip', el.skipN = h('small')), btn('bawal', 'Bawal!'), btn('got', 'Got it!')]
      : v.role === 'watcher' ? h('button.buzzer', { onclick: () => tap('bawal') }, h('span', null, 'Bawal!'))
        : h('p.wait', null, `${nameOf(v.giver)} is giving clues. Shout your guesses!`)),
    el.lead = h('.lead', null, h('b'), h('p', null, giver ? 'Get ready' : `${nameOf(v.giver)} is about to start`)),
    el.paused = h('.paused', { hidden: true }, h('h2', null, 'Paused'),
      h('.stack', null,
        v.boss || giver ? h('button.btn.go', { onclick: () => dispatch({ t: 'resume' }) }, 'Keep going') : h('p', null, 'Hang on, they’ll be right back.'),
        v.boss && h('button.btn', { onclick: () => ask('End this game?', [['End the game', () => dispatch({ t: 'lobby' }), 'bad'], ['Keep playing']]) }, 'End the game'),
        h('button.text', { onclick: howTo }, 'How to play'), soundButton())));
  app.replaceChildren(el.root);
}

function show(card, n) {
  ui.n = n;
  const isNew = ui.card !== card || !card;
  ui.card = card;
  if (!isNew) return;
  const el = card ? cardFace(card, '.top') : cardBack(v.role === 'guesser' ? 'Hulaan mo!' : '');
  el.classList.add('top');
  ui.slot.replaceChildren(h('.under', { 'aria-hidden': 'true' }), el);
  ui.top = fit(el);
  if (card && (v.role === 'solo' || v.role === 'giver')) grab(el);
  if (ui.live && !calm.matches) el.animate([{ transform: 'translateY(16px) scale(.93)' }, { transform: 'none' }], { duration: 230, easing: 'cubic-bezier(.2,1.5,.4,1)' });
}

function tap(r) {
  const t = now();
  if (t < ui.lock || v.paused || t < leadEnd || !ui.card) return false;
  if (r === 'skip' && ui.skips <= 0) {
    ui.dock.querySelector('.skip')?.animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 160 });
    if (ui.top && !calm.matches) settleBack(ui.top);
    buzz(20);
    return true;
  }
  ui.lock = t + 330; // one tap, one card, even with excited thumbs
  if (!v.party) { dispatch({ t: r, n: ui.n }); return true; }
  if (v.role === 'watcher') { sfx.smack(); buzz(40); dispatch({ t: r, n: ui.n }); return true; }
  // Clue-giver in a party room: move now, let the server catch up.
  const n = ui.n;
  ui.tapped = t;
  if (r === 'skip') ui.skips--;
  land({ ...ui.card, r, n }, true);
  show(v.n === n ? v.next : null, n + 1);
  paintCounts();
  dispatch({ t: r, n });
  return true;
}

/* A finished card lifts, drops, and slaps onto its pile. The card that lands is the card that was
   in your hand, so nothing is swapped mid-air. */
function land(e, animate) {
  const rec = { r: e.r, el: null, down: !animate };
  ui.cards.set(e.n, rec);
  if (e.r === 'none') return;
  const from = ui.top && ui.live ? getComputedStyle(ui.top).transform : 'none';
  if (e.r === 'skip') {
    ui.streak = 0;
    if (!animate) return;
    sfx.skip(); buzz(12);
    if (calm.matches) return;
    const el = place(e);
    return void (el.animate([{ transform: from }, { transform: 'translate(-125%, 24px) rotate(-16deg)' }], { duration: 230, easing: 'cubic-bezier(.4,0,1,.8)' }).onfinish = () => el.remove());
  }
  const el = rec.el = place(e);
  const pile = e.r === 'got' ? ui.pGot : ui.pBawal;
  const to = restingSpot(el, pile);
  el.style.transform = to;
  el.classList.add('down');
  // only the top few cards of a pile are ever visible
  const old = [...ui.cards.values()].filter((c) => c.r === e.r && c.el);
  if (old.length > 7) { old[0].el.remove(); old[0].el = null; }
  if (!animate) return;
  say(e.r === 'got' ? `${e.w}. Got it` : `Bawal! ${e.w}`);
  const good = e.r === 'got';
  ui.streak = good ? ui.streak + 1 : 0;
  const streak = ui.streak;
  const root = ui.root;
  const hit = () => {
    rec.down = true;
    if (good) { sfx.slam(streak); buzz(28); } else { buzz([70, 40, 120]); }
    paintCounts();
    if (calm.matches || !root.isConnected) return;
    pile.animate([{ transform: 'scale(1.13,.86)' }, { transform: 'scale(.97,1.05)' }, { transform: 'none' }], { duration: 230, easing: 'ease-out' });
    root.animate([{ transform: 'translateY(5px)' }, { transform: 'translateY(-2px)' }, { transform: 'none' }], { duration: 150 });
    const ring = h('.ring');
    pile.append(ring);
    ring.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0.9 }, { transform: 'translate(-50%,-50%) scale(1.5)', opacity: 0 }], { duration: 340, easing: 'ease-out' }).onfinish = () => ring.remove();
  };
  if (!good) slipper();
  if (calm.matches) return hit();
  sfx.lift();
  const lift = from === 'none' ? 'translateY(-16px) scale(1.04) rotate(-1.5deg)' : `${from} scale(1.05)`;
  const frames = good
    ? [{ transform: from, easing: 'ease-out' }, { transform: lift, offset: 0.3, easing: 'cubic-bezier(.55,0,1,.7)' }, { transform: to }]
    : [{ transform: from }, { transform: from, offset: 0.28 }, { transform: 'translate(-14px,8px) rotate(-9deg) scale(.98)', offset: 0.45, easing: 'cubic-bezier(.55,0,1,.7)' }, { transform: to }];
  el.style.zIndex = 5;
  el.animate(frames, { duration: good ? 270 : 480 }).onfinish = () => { el.style.zIndex = ''; hit(); };
}

function place(e) {
  const s = ui.slot.getBoundingClientRect(), f = ui.root.getBoundingClientRect();
  const el = cardFace(e);
  el.style.cssText = `position:absolute;left:${s.left - f.left}px;top:${s.top - f.top}px;width:${s.width}px;height:${s.height}px`;
  ui.felt.append(el);
  return fit(el);
}

function restingSpot(el, pile) {
  const s = ui.slot.getBoundingClientRect(), p = pile.getBoundingClientRect();
  const scale = Math.min((p.height * 1.12) / s.height, (p.width * 0.52) / s.width);
  const jx = Math.random() * 12 - 6, jy = Math.random() * 8 - 4, turn = Math.random() * 26 - 13;
  const dx = p.left + p.width * 0.33 + jx - (s.left + s.width / 2), dy = p.top + p.height * 0.54 + jy - (s.top + s.height / 2);
  return `translate(${dx}px, ${dy}px) rotate(${turn}deg) scale(${scale})`;
}

function slipper() {
  setTimeout(() => sfx.smack(), calm.matches ? 0 : 130);
  sfx.buzz();
  const s = h('.slipper', { html: TSINELAS }), flash = h('.flash');
  ui.root.append(flash);
  flash.animate([{ opacity: 0 }, { opacity: 0.55, offset: 0.3 }, { opacity: 0 }], { duration: 520 }).onfinish = () => flash.remove();
  if (calm.matches) return;
  ui.root.append(s);
  s.animate([
    { transform: 'translate(70vw,-30vh) rotate(80deg)', easing: 'cubic-bezier(.5,0,1,.6)' },
    { transform: 'translate(0,0) rotate(-24deg)', offset: 0.3 }, { transform: 'translate(0,4px) rotate(-20deg)', offset: 0.5 },
    { transform: 'translate(60vw,-10vh) rotate(50deg)' }], { duration: 520 }).onfinish = () => s.remove();
}

const settleBack = (el) => {
  const at = getComputedStyle(el).transform;
  el.style.transform = '';
  el.dataset.pull = '';
  el.animate([{ transform: at }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,1.6,.4,1)' });
};

// Drag the card down (or right) to lay it on the table, left to skip.
function grab(el) {
  let id = null, x0, y0, t0, dx, dy;
  const wish = () => {
    const reach = Math.max(-dx, dx, dy), fast = reach > 34 && reach / (now() - t0) > 0.6;
    if (-dx > 90 || (fast && -dx > Math.abs(dy))) return 'skip';
    if (dy > 90 || dx > 90 || (fast && (dy > 34 || dx > 34))) return 'got';
    return '';
  };
  el.onpointerdown = (e) => {
    if (id !== null || e.button || now() < leadEnd) return;
    id = e.pointerId; x0 = e.clientX; y0 = e.clientY; t0 = now(); dx = dy = 0;
    el.getAnimations().forEach((a) => a.cancel());
    try { el.setPointerCapture(id); } catch {}
  };
  el.onpointermove = (e) => {
    if (e.pointerId !== id) return;
    dx = e.clientX - x0; dy = e.clientY - y0;
    el.style.transform = `translate(${dx}px, ${dy < 0 ? dy * 0.3 : dy}px) rotate(${dx * 0.05}deg)`;
    el.dataset.pull = wish();
  };
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    const r = e.type === 'pointerup' ? wish() : '';
    if (r && tap(r)) return;
    if (dx || dy) settleBack(el);
  };
  el.onpointerup = el.onpointercancel = end;
}

function paintCounts() {
  if (!ui.root) return;
  const count = (r) => [...ui.cards.values()].filter((c) => c.r === r && c.down).length;
  $('b', ui.pGot).textContent = count('got');
  $('b', ui.pBawal).textContent = count('bawal');
  if (ui.skipN) {
    ui.skipN.textContent = `${Math.max(0, ui.skips)} left`;
    ui.dock.querySelector('.skip').classList.toggle('spent', ui.skips <= 0);
  }
}

function clock() {
  if (!v || v.phase !== 'play' || !ui.root) return;
  const t = now(), lead = v.paused ? 0 : leadEnd - t;
  if (lead > 0) {
    const s = Math.ceil(lead / 1000);
    ui.lead.hidden = false;
    if (ui.leadS !== s) {
      ui.leadS = s;
      const b = $('b', ui.lead);
      b.textContent = s;
      sfx.count(); buzz(15);
      if (!calm.matches) b.animate([{ transform: 'scale(1.5)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,1.4,.4,1)' });
    }
  } else if (!ui.lead.hidden) {
    ui.lead.hidden = true;
    if (ui.leadS) sfx.go();
  }
  const total = v.opts.secs * 1000;
  const left = v.paused ? v.left : Math.min(total, Math.max(0, deadline - t));
  const s = Math.ceil(left / 1000);
  if (s !== ui.secs) {
    if (ui.secs !== null && s < ui.secs && s <= 10 && s > 0 && !v.paused) sfx.tick(s <= 3);
    ui.secs = s;
    ui.time.textContent = s;
    ui.root.classList.toggle('hot', s <= 10);
    const flags = ui.flags.children, up = Math.ceil((left / total) * flags.length);
    for (let i = 0; i < flags.length; i++) flags[i].classList.toggle('gone', i >= up);
  }
  if (left <= 0 && mode === 'solo' && !v.paused) dispatch({ t: 'tick' });
}
setInterval(clock, 100);

/* ---------- phone manners ---------- */

let lock;
async function stayAwake() {
  try { if (v && document.visibilityState === 'visible' && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen'); } catch {}
}
// Safari only counts the end of a touch as a real tap when it decides whether sound may start.
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) document.addEventListener(type, (e) => {
  if (!e.isTrusted) return; // the vibration trick clicks too, but only a real finger may start sound
  if (type !== 'pointerdown') unlock();
  stayAwake();
}, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (mode === 'solo' && v?.phase === 'play') {
      if (now() < leadEnd) { solo.startAt = Date.now(); solo.endsAt = solo.startAt + solo.opts.secs * 1000; }
      dispatch({ t: 'pause' });
    }
  } else {
    stayAwake();
    if (link.hello && !link.ws) { link.tries = 0; link.dial(); }
    else if (link.ws?.readyState === 1) { link.heard = Math.max(link.heard, now() - 11000); link.send({ t: 'ping' }); }
  }
});
matchMedia('(orientation: landscape) and (max-height: 500px) and (min-width: 560px)').addEventListener('change', (e) => {
  if (e.matches && mode === 'solo') dispatch({ t: 'pause' });
});
addEventListener('online', () => { if (link.hello && !link.ws) link.dial(); });
addEventListener('resize', () => {
  if (!ui.root) return;
  if (ui.top) fit(ui.top);
  for (const c of ui.cards.values()) {
    if (!c.el) continue;
    const s = ui.slot.getBoundingClientRect(), f = ui.root.getBoundingClientRect();
    Object.assign(c.el.style, { left: `${s.left - f.left}px`, top: `${s.top - f.top}px`, width: `${s.width}px`, height: `${s.height}px` });
    c.el.style.transform = restingSpot(c.el, c.r === 'got' ? ui.pGot : ui.pBawal);
    fit(c.el);
  }
});
document.addEventListener('gesturestart', (e) => e.preventDefault());

const invited = (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4);
const seat = store.get('seat');
home(invited);
if (seat?.token && (!invited || invited === seat.code)) {
  banner('Rejoining your room…');
  link.open({ t: 'join', ...seat });
} else if (invited) partyDialog(invited);

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const had = navigator.serviceWorker.controller;
  // a new version arrived: use it straight away, but never in the middle of anything
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !mode && !link.hello && !dlg.open) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
