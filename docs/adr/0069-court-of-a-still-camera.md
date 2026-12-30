# 0069 A still camera shows its court by itself

Everything depends on where the court is: who stands on which side, who serves, who won. The perception
model takes the lines of basketball for the court and knows no view from behind an end line. Until now a
person had to lock the court (0063).

- A camera that stands still shows the empty hall when the middle of some minutes is taken. The engine lays
  every possible court on the lines of that floor and keeps the one that is complete, that a real camera can
  see and on which people are as tall as people are. The question is a `RALLY_SCAN` job with the recipe
  `court-find/empty-hall-v1`. A camera that moves and a film with cuts get no answer.
- The server asks for the first three minutes of a recording, for the next three while nothing was found, and
  every ten minutes afterwards, because somebody may move the camera.
- What was found is stored in `Match.courtLines.seen` and goes the way of a lock. A person's lock always
  stands above it, and `mode` stays `auto`.
- What was searched and analysed before is done again once: rallies that are there already are not marked
  twice, and what a person decided stays.
- Recordings that ended more than an hour ago are left as they are.
