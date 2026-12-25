# ADR 0059: Reviewable AI rally proposals from continuous footage

- Status: Accepted
- Date: 2026-12-23
- Extends: ADR 0029, ADR 0031, ADR 0036 and ADR 0037
- Changed by: ADR 0061 (automatic submission)

## Context

Every rally still starts with an operator finding two boundaries by hand. Provider analysis cannot
help because it only runs on the clip of an already submitted rally. Fixed-camera footage has no
broadcast cuts or readable scoreboard, so boundaries must come from what the players and ball do.

## Decision

- Provider Work gains the additive kind `RALLY_SCAN` with Rally Scan Job/Result `1.0.0`. Envelope,
  realtime, callback and capability versions do not change; a worker that does not advertise the
  capability is never offered the job.
- A scan is started explicitly by an operator for one DVR program. Central tiles the program into
  core ranges of five minutes and adds 45 seconds of context on both sides. The provider returns
  only rallies whose midpoint lies in the core, so a rally on a boundary has exactly one owner.
- Results are `RallyProposal` rows. They are not Rally rows, never affect score, order, clips or
  analytics, and disappear from view when they overlap a rally that already exists.
- Accepting a proposal replays `START_RALLY` and `END_RALLY` through the annotation command service
  under the accepting operator and device session. Frame resolution, overlap, ownership and
  revision rules therefore stay in one place. A rejected END voids the half-open rally.
- Acceptance never submits. Winner, contacts, ball-event kinds and results remain human decisions.
- `RALLY_SCAN` is offered only when no other compatible work is queued, so a whole-match scan does
  not delay the analysis of a submitted rally.
- `confidence_permille` is an integer because the content hash must be identical in Python and
  JavaScript.

## Consequences

- The migration only adds an enum value and three tables; rolling back the images leaves unused
  rows and needs no data repair.
- Starting a scan again creates a new run. Accepted and dismissed history stays with its own run.
- Automatic submission would need separate evidence about winners and contacts and a new decision.
