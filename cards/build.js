// Merges the card files into public/cards.js and refuses to build a broken deck.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const dir = import.meta.dirname, KINDS = ['pagkain', 'sikat', 'lugar', 'buhay', 'palabas', 'kahit'];
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/ +/g, ' ').trim();
const seen = new Map(), bad = [], out = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  for (const card of JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))) {
    const [w, no, k] = card, say = (m) => bad.push(`${f}: ${w}: ${m}`);
    if (card.length !== 3 || !w || w.length > 18) say('word missing or over 18 characters');
    if (!KINDS.includes(k)) say(`unknown category ${k}`);
    if (!Array.isArray(no) || no.length !== 5 || new Set(no.map(norm)).size !== 5) say('needs 5 different forbidden words');
    else for (const x of no) {
      if (!x || x.length > 16) say(`"${x}" is over 16 characters`);
      if (norm(w).split(' ').some((p) => p.length > 3 && norm(x).split(' ').includes(p)) || norm(x) === norm(w)) say(`"${x}" repeats the word`);
    }
    if (seen.has(norm(w))) say(`already in ${seen.get(norm(w))}`);
    seen.set(norm(w), f);
    out.push(card);
  }
}
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
writeFileSync(`${dir}/../public/cards.js`, `// Built by cards/build.js from cards/*.json. Edit those, then run: npm run cards\nexport const CARDS = [\n${out.map((c) => JSON.stringify(c)).join(',\n')}\n];\n`);
console.log(`${out.length} cards`, Object.fromEntries(KINDS.map((k) => [k, out.filter((c) => c[2] === k).length])));
