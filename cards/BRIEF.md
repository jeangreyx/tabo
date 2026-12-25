# Tabo card brief

Tabo is a private family party game in the Philippines, played like Taboo: one player gets
teammates to say the WORD without saying the 5 forbidden words (or any part of the WORD).
Players: a mixed room of Filipino and Fil-Am adults of different ages. Many speak Taglish.

## Output
A JSON file: an array of [word, [f1, f2, f3, f4, f5], category].
category is one of: "pagkain" (food), "sikat" (famous people and characters), "lugar" (places),
"buhay" (Pinoy life, customs, objects, sayings), "palabas" (music, TV, film, games),
"kahit" (anything universal, or light American).

## What makes a good card
- Everyone in that room has a real chance of guessing it. Prefer the thing the whole
  country knows over the thing a fan knows. No obscure trivia.
- The 5 forbidden words are the FIRST five things a person would say out loud, ordered by how
  obvious they are, in whichever language they would say them. That is what makes it hard and fun.
  Never pad with weak ones. Synonyms and translations of the word are often the best.
- The card must still be possible: leave some route to describe it.
- Forbidden entries do not contain the guess word or a piece of it (that is already illegal).
  Exactly 5, all different, each 1-2 words where possible and at most 16 characters.
- WORD at most 18 characters, normally 1-3 words. Sentence/proper-name case. Correct Tagalog
  spelling and correct facts. Use ñ where it belongs. No emoji.
- Funny is welcome (tsinelas discipline, chismis, videoke, titas, exes, inuman). Cheeky is fine,
  nothing explicit.
- Real people: public figures known for their work only. Forbidden words are neutral (their job, shows,
  songs, team, nickname). No scandals, relationships gossip, illnesses, deaths, body remarks,
  and no politicians or election topics. Only use facts you are sure of.
- Do not copy cards from the commercial Taboo game.

Before finishing, validate with a short node script: valid JSON, 5 distinct forbidden, length limits,
no duplicate words, no overlap between word and forbidden. Then reread every card once as a
tita and once as a young Fil-Am, and replace weak cards.
