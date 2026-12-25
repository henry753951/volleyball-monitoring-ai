# ADR 0061: Automatic rally results, set ends and side changes

- Status: Accepted
- Date: 2026-12-25
- Extends: ADR 0058 and ADR 0059

## Context

A scanned match had every rally and contact but no winner. Scores stayed at 0:0 and coach pages had
nothing to show. ADR 0059 left automatic submission open until there was evidence about winners.

Measured against human results, with every human result, set end and side change removed first:

| Match                                | Winner right | Set number right |
| ------------------------------------ | ------------ | ---------------- |
| Fixed camera, Iran vs Algeria        | 105 of 105   | 117 of 117       |
| Fixed camera, Iran vs Taipei         | 124 of 125   | 128 of 128       |
| Broadcast footage, three single sets | 28 of 28     | 139 of 140       |
| Broadcast footage with missing parts | 167 of 193   | 47 of 221        |

## Decision

- The team that serves a rally won the one before. This is the main rule (`next_serve`). It needs a
  server at the baseline, the same video, and at most 150 seconds between the rallies.
- The last rally of a set goes to the only team that could close the set (`set_point`).
- Otherwise the model's group activity decides, but only when at least 80 % of it points to one team
  (`team_activity`). The pages call this a guess. Without clear evidence the result stays unknown.
- Teams are told apart by appearance (OSNet averages per court side). When two rallies in a row show
  the teams swapped, the set before them ends; in the fifth set only the sides change.
- Automatic winners are stored beside the submission, never in its human fields. A human result
  always wins.
- Set ends and side changes are worked out again from all rallies each time and replaced as a whole,
  so the order in which analyses finish does not matter. As soon as a person places or removes one
  (`Match.layoutByHumanAt`), automation leaves both alone for that match for good. It also moves
  nothing before a rally whose winner a person already decided.
- A scan can be started as fully automatic. It marks and submits every rally found in the session of
  the person who started it, and stops with a message when that session
  ends. Passing failures are tried again after 30 seconds.

## Consequences

- While a match runs, the newest rally waits for the next serve.
- A missed rally can shift a point to the wrong team. A fifth set without a change of sides after the
  fourth is not recognised. Both need a person.
- Player names are not filled in. By appearance alone 34 to 45 % were right, so an unnamed hit is
  shown under its team instead.
- Removing the feature leaves unused columns and needs no data repair.
