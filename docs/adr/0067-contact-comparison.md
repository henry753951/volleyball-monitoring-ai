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
build. Its shape is `Comparison` in `web/app/utils/replay/contactComparison.ts` excluding the two file
availability flags. Optional `report.pdf` and `report.xlsx` belong beside it. Keep this directory out
of Git, public assets and release images. A build without a snapshot omits the launcher.
On the development host, `VOLLEY_COMPARISON_DIR` can point all web builds at the same
private snapshot directory. Leave this build-time variable unset in published images.

Nitro serves the three files only after checking the signed-in viewer's access to both match IDs
via the domain API. `NUXT_COMPARISON_GRAPHQL` selects the internal GraphQL endpoint. The route
uses private, non-cacheable responses. The snapshot carries only selected observations. Media
and tracking data stay on their original authorized endpoints.

## Re-evaluating saved observations

An optional third column records a repeat of contact assignment and classification on the
saved per-frame observations at the same contact timestamps. It has no independent recording
or analysis run. Scores and filters use the selected pair. A separate control can store the
decision from the same code with the fine-action weight disabled.

Repaired track numbers are local to the repeat. Never look them up in either recorded run.
Load only the selected rally's short subject tracks from the same authenticated route
(`boxes-<updated rally UUID>.json`). Samples are zero-based frame indices followed by
x, y, width and height in the 1920 × 1080 video viewport. Missing frames have no box.
The ball overlay and replay clock still come from the second recording.
