# Web app

`../AGENTS.md` first. `DESIGN.md` has the look, `PRODUCT.md` who it is for.

- A page only puts parts together. State lives in a composable, decisions in `utils` as pure functions.
- What one screen can do, the others can too where it makes sense: live page, replay, director's desk,
  big screen and phone share `replay`, `court` and `media`. Change the shared piece, not a copy.
- Nothing on the big screen may stutter, overlap or change by itself while something is moving: parts
  take their place from `utils/stage/stageLayout.ts` and wait with `useStageGate`.
- Work per picture stays out of Vue's rendering: draw on a canvas from a plain function.
- Everything must hold on a small Safari window and on a phone.

`bun run typecheck && bun run test && bun run build`, then look at the page.
