// The rules of Tabo. Pure functions, no DOM and no network, so the same file runs the
// one-phone game in the browser and the party rooms on the server.
import { CARDS } from './cards.js';

export const SKIPS = 6;        // skips allowed per turn
export const LEAD = 3000;      // 3-2-1 before the clock starts
export const SECS = [60, 75, 90];
export const ROUNDS = [3, 5, 8]; // turns each team gets
export const TEAMS = [2, 3, 4, 5];
const NAMES = ['Team Tabo', 'Team Tsinelas', 'Team Walis', 'Team Kaldero', 'Team Payong'];

const shuffled = (n) => {
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export const create = (party = false) => ({
  party,
  phase: 'lobby',              // lobby, ready, play, recap, final
  opts: { secs: 60, rounds: 5 },
  teams: NAMES.slice(0, 2).map((name) => ({ name, score: 0 })),
  players: [],                 // party only: { id, name, team, on, turns }
  giver: null,
  turn: 0,
  deck: shuffled(CARDS.length),
  pos: 0,                      // counts every card ever drawn, so it doubles as a card id
  log: [],                     // this turn: { c: card index, r: got|bawal|skip|none, by }
  startAt: 0, endsAt: 0,
  pausedLeft: null,
});

const active = (s) => s.turn % s.teams.length;
const isTeam = (s, t) => Number.isInteger(t) && t >= 0 && t < s.teams.length;
const cardAt = (s) => s.deck[s.pos % s.deck.length];
const host = (s) => (s.players.find((p) => p.on) || {}).id;
export const points = (log) => [
  log.filter((x) => x.r === 'got').length,
  log.filter((x) => x.r === 'bawal').length,
];

function draw(s) {
  s.pos++;
  if (s.pos % s.deck.length === 0) s.deck = shuffled(CARDS.length);
}

// Whoever on the active team has given clues the fewest times goes next. Works for uneven teams.
function pickGiver(s, passed = []) {
  if (!s.party) return;
  s.passed = passed; // people who said "not me" before this turn
  const team = s.players.filter((p) => p.team === active(s));
  const rank = (p) => (passed.includes(p.id) ? 1e6 * (1 + passed.indexOf(p.id)) : 0) + (p.on ? 0 : 1e3) + p.turns;
  s.giver = team.length ? team.reduce((a, b) => (rank(b) < rank(a) ? b : a)).id : null;
}

function endTurn(s) {
  s.log.push({ c: cardAt(s), r: 'none', n: s.pos });
  draw(s);
  s.pausedLeft = null;
  s.phase = 'recap';
}

export const canStart = (s) =>
  !s.party || s.teams.every((_, t) => s.players.filter((p) => p.team === t).length >= 2);

export function roleOf(s, me) {
  if (!s.party) return 'solo';
  const p = s.players.find((x) => x.id === me);
  if (!p) return 'guesser';
  if (p.id === s.giver) return 'giver';
  return p.team === active(s) ? 'guesser' : 'watcher';
}

// Applies one action. Returns true if anything changed. Anything illegal, late or malformed is ignored.
export function act(s, a, me = null, now = Date.now()) {
  if (s.phase === 'play' && s.pausedLeft === null && now >= s.endsAt) {
    endTurn(s);
    if (a.t !== 'leave' && a.t !== 'kick') return true;
  }
  const role = roleOf(s, me);
  const boss = !s.party || me === host(s);
  const runs = boss || role === 'giver';
  const between = s.phase === 'lobby' || s.phase === 'ready';

  switch (a.t) {
    case 'opts':
      if (!boss || s.phase !== 'lobby') return false;
      if (SECS.includes(a.secs)) s.opts.secs = a.secs;
      if (ROUNDS.includes(a.rounds)) s.opts.rounds = a.rounds;
      if (TEAMS.includes(a.teams) && a.teams !== s.teams.length) {
        s.teams = NAMES.slice(0, a.teams).map((name, i) => s.teams[i] || { name, score: 0 });
        s.players.forEach((p, i) => (p.team = i % a.teams)); // deal everyone out evenly again
      }
      return true;

    case 'name': {
      const name = clean(a.name, 18);
      if (!boss || s.phase !== 'lobby' || !isTeam(s, a.team) || !name) return false;
      s.teams[a.team].name = name;
      return true;
    }

    case 'team': {
      const p = s.players.find((x) => x.id === (a.id ?? me));
      if (!p || !between || (p.id !== me && !boss) || !isTeam(s, a.team)) return false;
      p.team = a.team;
      if (s.phase === 'ready') pickGiver(s);
      return true;
    }

    case 'kick':
    case 'leave': {
      const id = a.t === 'leave' ? me : a.id;
      const i = s.players.findIndex((x) => x.id === id);
      if (i < 0 || (id !== me && !boss)) return false;
      s.players.splice(i, 1);
      if (id === s.giver) {
        if (s.phase === 'play') endTurn(s);
        if (s.phase === 'ready') pickGiver(s);
      }
      return true;
    }

    case 'start':
      if (!boss || s.phase !== 'lobby' || !canStart(s)) return false;
      s.turn = 0;
      s.teams.forEach((t) => (t.score = 0));
      s.players.forEach((p) => (p.turns = p.got = p.buzz = 0));
      s.phase = 'ready';
      pickGiver(s);
      return true;

    case 'other': // the chosen clue-giver is getting food; let someone else go
      if (!s.party || !runs || s.phase !== 'ready') return false;
      pickGiver(s, [...(s.passed || []).filter((id) => id !== s.giver), s.giver]);
      return true;

    case 'go':
      if (!runs || s.phase !== 'ready' || (s.party && !s.giver)) return false;
      s.log = [];
      s.startAt = now + LEAD;
      s.endsAt = s.startAt + s.opts.secs * 1000;
      s.phase = 'play';
      return true;

    case 'got':
    case 'skip':
    case 'bawal': {
      // a.n is the card the player was looking at, so a late tap can't hit the next card
      if (s.phase !== 'play' || s.pausedLeft !== null || now < s.startAt || a.n !== s.pos) return false;
      if (role === 'guesser' || (role === 'watcher' && a.t !== 'bawal')) return false;
      if (a.t === 'skip' && s.log.filter((x) => x.r === 'skip').length >= SKIPS) return false;
      s.log.push({ c: cardAt(s), r: a.t, by: me, n: s.pos });
      draw(s);
      return true;
    }

    case 'pause':
      if (!runs || s.phase !== 'play' || s.pausedLeft !== null || now < s.startAt) return false;
      s.pausedLeft = s.endsAt - now;
      return true;

    case 'resume':
      if (!runs || s.phase !== 'play' || s.pausedLeft === null) return false;
      s.startAt = now;
      s.endsAt = now + s.pausedLeft;
      s.pausedLeft = null;
      return true;

    case 'fix': // settle an argument after the turn
      if (!runs || s.phase !== 'recap' || !Number.isInteger(a.i) || !s.log[a.i] || !['got', 'bawal', 'skip', 'none'].includes(a.r)) return false;
      s.log[a.i].r = a.r;
      return true;

    case 'next': {
      if (!runs || s.phase !== 'recap') return false;
      const [us, them] = points(s.log);
      s.teams[active(s)].score += us;
      // Two teams: a Bawal is the other team's point. More teams: it costs your own team one.
      if (s.teams.length === 2) s.teams[1 - active(s)].score += them;
      else s.teams[active(s)].score -= them;
      const g = s.players.find((p) => p.id === s.giver);
      if (g) { g.turns++; g.got += us; }
      for (const x of s.log) {
        const b = x.r === 'bawal' && s.players.find((p) => p.id === x.by && p.team !== active(s));
        if (b) b.buzz++;
      }
      s.log = [];
      s.turn++;
      // A tie simply keeps going, one more turn each, until someone is ahead.
      const [first, second] = s.teams.map((t) => t.score).sort((a, b) => b - a);
      const over = s.turn >= s.opts.rounds * s.teams.length && active(s) === 0 && first !== second;
      s.phase = over ? 'final' : 'ready';
      if (!over) pickGiver(s);
      return true;
    }

    case 'lobby': // play again, or stop early. The deck keeps its place so cards don't repeat.
      if (!boss || s.phase === 'lobby') return false;
      if (s.phase === 'play') draw(s);
      s.phase = 'lobby';
      s.log = [];
      s.pausedLeft = null;
      return true;
  }
  return false;
}

export const clean = (v, max) =>
  typeof v === 'string' ? [...v.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, max).join('').trim() : '';

export function addPlayer(s, id, name) {
  const count = (t) => s.players.filter((p) => p.team === t).length;
  const mates = (t) => s.players.filter((p) => p.team === t).map((p) => p.turns);
  const team = s.teams.reduce((best, _, t) => (count(t) < count(best) ? t : best), 0);
  // a latecomer starts level with their team instead of being handed every turn
  s.players.push({ id, name, team, on: true, turns: Math.max(0, Math.min(...mates(team), 99) % 99), got: 0, buzz: 0 });
}

// What one phone is allowed to see. Guessers never receive the live card.
export function view(s, me = null, now = Date.now()) {
  const role = roleOf(s, me);
  const show = (i) => ({ w: CARDS[i][0], f: CARDS[i][1], k: CARDS[i][2] });
  const paused = s.pausedLeft !== null;
  return {
    party: s.party, phase: s.phase, opts: s.opts, teams: s.teams, turn: s.turn, active: active(s),
    players: s.players.map(({ id, name, team, on, got, buzz }) => ({ id, name, team, on, got, buzz })),
    me, role, boss: !s.party || me === host(s), giver: s.giver, canStart: canStart(s),
    paused,
    lead: s.phase === 'play' ? Math.max(0, s.startAt - now) : 0,
    left: s.phase === 'play' ? Math.min(s.opts.secs * 1000, paused ? s.pausedLeft : Math.max(0, s.endsAt - now)) : 0,
    n: s.pos,
    skips: SKIPS - s.log.filter((x) => x.r === 'skip').length,
    log: s.log.map((x) => ({ ...show(x.c), r: x.r, by: x.by, n: x.n })),
    card: s.phase === 'play' && role !== 'guesser' ? show(cardAt(s)) : null,
    // lets the clue-giver's phone show the next card instantly instead of waiting on the network
    next: s.phase === 'play' && role === 'giver' && (s.pos + 1) % s.deck.length ? show(s.deck[(s.pos + 1) % s.deck.length]) : null,
  };
}
