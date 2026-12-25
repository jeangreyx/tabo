# Tabo!

A Pinoy party game: get your team to say the word without saying the five forbidden ones.
Play it at **https://jeangreyx.github.io/tabo/** on any phone. Nothing to install.

- **One phone:** pass it around. Works without internet after the first visit.
- **Everyone's phones:** one person starts a room, the rest scan the code.

Fan-made for family game night. Not connected to Hasbro or the board game Taboo.

## Change it

- Cards are in `cards/*.json`: `["Word", ["five", "words", "you", "can't", "say"], "category"]`. Then run `npm run cards`.
- `public/engine.js` holds the rules, `public/app.js` the screens, `server.js` the party rooms.
- `npm install`, `npm start`, then open http://127.0.0.1:8787
- `npm test` checks the deck, the rules and the server. `./deploy.sh` publishes.

Fonts: Bagel Fat One and Onest (SIL Open Font License). QR codes: qrcode-generator by Kazuhiko Arase (MIT).
