# GraphQL implementation

- Source of truth: Pothos code in this directory.
- Server: GraphQL Yoga mounted on Fastify.
- Prisma integration: `@pothos/plugin-prisma` with generated Pothos types from `packages/db`.
- Generated artifact: `packages/contracts/graphql/schema.graphql` via `bun run graphql:schema`.
- Domain reads and low-frequency mutations use GraphQL.
- Annotation key presses/revision ACKs use `/ws/annotations`, not GraphQL subscriptions.
- Media/HLS, playback cursor resolve, AI callback and FlatBuffers use REST/binary endpoints.

Do not hand-edit the generated SDL.

## Polled coach documents

`coachMatchState` and `coachMatchAnalytics` take two optional arguments. Callers without them get
the complete, unchanged document.

- `profile`: `coach` (state) or `summary` / `tracks` (analytics) leaves out what coach pages do not read.
- `knownHash`: the `content_hash` of the last answer to the same query and profile, or `""` for the
  first one. An equal answer is only `{ "unchanged": true, "content_hash": "..." }`. These callers
  share one database read per second and match; every coach push clears it.
