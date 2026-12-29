# Server

`../AGENTS.md` first.

- `domain` decides, `services` do it in one transaction, `graphql`, `routes` and `realtime` only let
  people in. Every way in checks membership and role.
- Several workers and restarts are normal: claim with compare-and-set, make every write repeatable.
- Reads that a page repeats must not grow with the number of rallies.
- The GraphQL schema is made from the code: `bun run graphql:schema` after a change.
