# ADR 0066: Shared reception scouting

- Status: Accepted
- Date: 2026-12-27
- Extends ADR 0060

## Decision

A rally has one receiving team. Store one shared, editable observation per rally in
`RallyScouting` with its team, author, update time and a bounded integer version. A team correction
replaces the observation on the same rally. A new analysis or a corrected submission of that rally
retains the observation. A voided rally is hidden and deleting a rally cascades to its observation.
No inference result, immutable submission, score or annotation revision changes.

Two additive Pothos fields use the existing coach JSON scalar. Existing documents, AI contracts
and provider SDK versions stay unchanged. Apply migration `20261227030000_rally_scouting` before
enabling either field. Older clients and servers can ignore this table.

- `scoutingNotes(matchId)` returns `{canEdit, items}` for submitted, non-voided rallies in display
  order. A match member may read. Both account and membership roles must permit edits (neither can
  be VIEWER). An administrator can read and edit any match. Matches awaiting deletion are hidden.
- `saveScoutingNote(matchId, rallyId, teamId, expectedVersion, note)` replaces the entire manual
  observation and returns the saved item. Each item contains `matchId`, `rallyId`, `teamId`,
  `version`, `updatedAt` (ISO UTC) and `note`. The actor always comes from the authenticated session.
- Version zero means create. PostgreSQL either inserts a new row or updates exactly the expected
  version and increments it. Concurrent editors get a GraphQL `CONFLICT` error on a stale save and
  must reload before retrying. Clearing writes `{}` and retains the version to prevent stale writes.
  For a cleared observation the stored team no longer overrides the likely receiving team.

## Manual fields

The JSON object contains only human edits. Absent fields follow analysis. Explicit nulls record
unknown observations. A false stage flag means the corresponding action did not happen.
The web client can refresh the small observation list without reloading media or analysis.

- `teamId`, when supplied, must match the selected team. Each of `receiverId`, `setterId`,
  `targetId` and `attackerId` is a nullable match roster entry ID for that team. `lineup`
  has six positional slots with distinct roster IDs or nulls. Nothing restricts who can set.
- `hasReception`, `hasSet` and `hasAttack` are nullable booleans. `organization` accepts
  `normal`, `repair` or null independently of quality and roster positions.
- `quality`, `receiveType`, `rotation`, `occurrence`, `attackPosition`, `attackType`,
  `landing`, `result` and `ruleVersion` accept up to 100 characters each. `notes` accepts 1000. Text is trimmed and empty values become null. The classification vocabulary remains
  open. The observed attack result is independent of the rally winner.

The service checks match, rally, team and roster identifiers on every save. Individual roster
references in JSON have no foreign keys. Consumers must show unavailable roster entries as
unknown instead of assigning their numbers to a replacement player. The integration fixture in
`server/tests/coach-reads.integration.test.ts` covers team changes, clears and competing writes.
