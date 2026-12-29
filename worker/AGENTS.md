# Worker

`../AGENTS.md` first.

- One file in `roles` for each kind of work, put together in `workflow-composition.ts`. A role can be
  stopped at any moment and goes on where it was.
- Pieces of one recording stay in order; recordings do not wait for each other.
- A piece that cannot be read is a failure that is written down, never a finished one.
- Nothing heavy runs while a match is live if it can wait until afterwards.
