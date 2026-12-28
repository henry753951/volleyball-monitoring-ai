# 0067 Comparing two analyses of one recording

The experimental review at `/experiments/compare` uses a fixed set of contacts so that a
spreadsheet link leads back to the observation used in its calculation. It reuses the existing
authenticated replay and frame chunk services. No inference job runs when a reader opens the page.

## Evaluation

Pair identical clip hashes and submission capture times. Check that sequence, anchor frame and clip
time match in both submissions. Use explicitly human-labelled actions only. For each class, divide
matching final labels by the number of human examples including unassigned contacts. The initial
label comes from the selected actor's multi-frame vote. The final label includes contextual rules.
Both are taken before coach edits to avoid substituting a human correction for a prediction.

A link names the updated rally and the zero-based sequence. The viewer seeks one video using its
submission clip time. Both overlays use the same frame clock and their own run-local track IDs.
Split view copies the decoded image. The manual column uses the recorded action and optional
jersey. It never synthesizes a human box from either prediction.

## Publishing

An operator supplies the private snapshot at `web/.data/comparison/review.json` before the web
build. Its shape is `Comparison` in `web/app/utils/contactComparison.ts` excluding the two file
availability flags. Optional `report.pdf` and `report.xlsx` belong beside it. Keep this directory out
of Git, public assets and release images. A build without a snapshot omits the launcher.

Nitro serves the three files only after checking the signed-in viewer's access to both match IDs
via the domain API. `NUXT_COMPARISON_GRAPHQL` selects the internal GraphQL endpoint. The route
uses private, non-cacheable responses. The snapshot carries only selected observations. Media
and tracking data stay on their original authorized endpoints.
