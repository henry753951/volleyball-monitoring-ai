# ADR 0062: The AI follows every capture while its media arrives

- Status: Accepted
- Date: 2026-12-26
- Extends: ADR 0050, ADR 0059 and ADR 0061

## Decision

- Uploads, web videos and live streams share one path. As soon as media of a capture is stored, one
  follower per DVR program asks for a `RALLY_SCAN` of what is new. `CaptureSession.autoScan` is on
  for captures made after this release and can be switched off on the marking page.
- A range starts at the first undecided moment and ends where stored media ends. A rally counts once
  it has been over for four seconds; an unfinished one is shown as being played and looked at again.
  Ranges are at most five minutes long, so an endless warm-up cannot stop the follower.
- Found rallies are marked and submitted in the name of the match editor who was here last. Rallies
  marked by people always win, as in ADR 0061.
- The provider keeps what it saw of each stored piece, so a repeated look costs almost nothing.
  Followers are offered before other work because they are short.
- Live recordings are stored every 15 seconds instead of 60. This is about 240 pieces per hour,
  still far from the 1,800 that ADR 0050 removed.
- A worker outside the cluster adds `public_base` to its WebSocket address. Its inputs and results
  then go through that address with signed, expiring links. Storage stays private.

## Evidence

Replaying 143 hand-marked fixed-camera rallies in 15-second pieces, with classifiers that never saw
the match day, found 280 of 286 (two phases); looking at whole recordings found 141 of 143. A rally
was known 11 seconds (median) after its end, before queueing and inference.
