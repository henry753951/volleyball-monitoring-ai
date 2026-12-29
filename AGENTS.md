# Working on VollyAI

Live volleyball: video comes in, rallies are found and analysed by an external engine
(`volleyball-analysis-engine`, a repository of its own), coaches and the big screen show the result.

The code is the documentation. Folder, file and function names say what is where; an ADR in
`docs/adr/` says why something surprising is the way it is. When both differ, the code counts and the
ADR gets a successor. Do not write new guides; make the code say it.

## Where things are

| You look for                                  | Go to                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| anything somebody sees                        | `web/app/pages`, then the part it belongs to                           |
| a part of the web app                         | the same folder name in `components`, `composables`, `utils` and `lib` |
| what a rule of the game or of a match decides | `server/src/domain` (pure functions, no database)                      |
| one use case with its transaction             | `server/src/services`                                                  |
| how it is reached                             | `server/src/graphql`, `routes` (files, callbacks), `realtime`          |
| work that goes on by itself                   | `worker/src/roles`, one file for each kind of work                     |
| video in and out                              | `worker/src/media`, `packages/media`                                   |
| what crosses a process                        | `packages/contracts`, `sdk` for the engine                             |
| tables                                        | `packages/db/prisma`                                                   |

Parts of the web app: `annotate` marking page, `coach` players and statistics, `court` the court and its
camera, `director` control desk, `match` list, setup and run, `media` films and playback, `replay` what a
rally shows, `scout`, `stage` big screen, `app` session, network and device. Components take the folder
as first part of their name: `<StageFeed>` is `components/stage/StageFeed.vue`.

## A request is a direction, not the whole order

Requests are short. Deliver what the finished feature needs, at the level of the ones beside it:

1. Find the closest existing feature and read it from the page to the table. Reuse its pieces.
2. Decide what the request leaves open the way that feature decided it: loading, empty, error, live,
   offline, phone and big screen, permissions, undo.
3. Build it through all layers it touches. No second way to do something that exists: change the
   existing one and move every user of it.
4. Remove what it replaces in the same change: code, setting, column, test and text. No compatibility
   path, no switch for the old behaviour, no unused export.
5. Prove it: the checks below, then the real thing in a browser with real data. Look at the picture.
6. Say in plain words what changed, what was measured and what was not checked.

Ask only when two readings lead to different products. Otherwise choose, build and say what you chose.

## Style

- KISS and SOLID: one reason to change for each file, plain functions before classes, values handed in
  instead of reached for. Rules are pure and tested; pages and services only connect them.
- Names in whole words. A comment says why, never what. Numbers have a unit and a name.
- A file that needs a table of contents is two files.
- `structure.test.ts` in `web/app` keeps the folders. If it stops you, the code is in the wrong place.
- Text for people: short, plain Traditional Chinese, no internal names or codes, nothing the picture
  already shows. `web/DESIGN.md` has the look.

## What the code cannot tell you

- A `RallySubmission` never changes. Corrections make a new draft; analyses refer to submissions.
- The browser's time is a guess. The server turns it into capture time, PTS and frame.
- What a person decided is never overwritten by automation.
- The engine owns `court_pos`. It may lie outside 0..1; never clamp or project it again.
- Track ids mean something within one analysis only.
- 64-bit numbers are `bigint` in TypeScript and decimal strings on the wire.
- Films and overlays never go through GraphQL.
- The model of the ball, the perception model, addresses and keys are private: never in this repository.

## Checks

```text
bun run format && bun run lint && bun run typecheck
bun run test        # database tests need DATABASE_URL to an empty Postgres with pgvector
bun run validate:all && bun run graphql:schema:check
bun run checksums:refresh   # last, before the commit
```

Conventional Commits; commit only your own files, others may work in the same checkout. A change of a
contract moves the schema, its fixtures, the SDK and every user together.
