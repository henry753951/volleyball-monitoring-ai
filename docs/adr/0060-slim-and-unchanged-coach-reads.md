# ADR 0060: Smaller coach reads that can answer "unchanged"

- Status: Accepted
- Date: 2026-12-24
- Extends: ADR 0004 and ADR 0008

## Context

Coach pages, the director's desk and the big screen poll `coachMatchState` and
`coachMatchAnalytics`. For one match of 128 rallies the two answers are about 0.5 MB and 3 MB before
compression, and they are sent again on every poll although nothing changed. On a weak line in the
hall this delays the pictures. Work finished by the worker never reached `/ws/coach`, so pages
could not poll more slowly.

## Decision

- Both queries gain optional arguments. A caller that sends none of them gets the same document as
  before, so older pages and other clients keep working.
- `profile` leaves out what a page does not read: `coach` for the state; `summary` or `tracks` for
  the analytics. `annotation` and the full document are unchanged. The annotation workstation must
  not use `coach`.
- `knownHash` is the `content_hash` of the last answer to the same query and profile, or an empty
  string the first time. An equal answer is `{ "unchanged": true, "content_hash": "..." }`.
- Requests with `knownHash` share one read per match and profile for at most one second. Membership
  is still checked for every request, and a coach push clears the shared read first.
- The server looks for recently updated rows every 1.5 seconds while a coach socket is open and
  sends the existing `match_state_invalidated` message with the existing reason
  `analysis_state_updated`. The socket message keeps its shape.
- A client that gets an unknown-argument error from an older server repeats the query without the
  arguments. It does not decide by version number.

## Consequences

- Rolling back the server or the web app alone is safe; there is no migration.
- An unchanged poll still reads the database. It saves the transfer, not the read.
- Draft keystrokes, roster edits, capture health and AI percentages are not pushed, so pages keep a
  slow poll.
- Pages still open on an older version reload the state and the full analytics on every push. This
  is more traffic than before for them until they are reloaded.
