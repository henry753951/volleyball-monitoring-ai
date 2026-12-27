# 0065 Shared player rendering and calibrated replays

The motion v1 media and original analysis chunks described in ADR 0064 remain
the inputs. Model-specific joint names, units, axis order, source times and
track matching belong in the private producer. A new producer should first
export those same observations for the identical video and analysis run.
No provider weights or recordings belong in this repository.

## Shared scene

The card, close-up and rotating court use the same player geometry, skinning
and COCO joint order. The squad reuses geometry with a separate skeleton per
player. The portrait takes a single pose from the identified player's actual
contact and checks the run, track and roster assignment. A missing assignment
never authorizes guessing a jersey. Phone cue selection is local until Take.

The renderer accepts metres with x along the 18 m dimension, y towards the
near sideline and z up. Three uses (x, z, y). Source UV observations are
pixels, event ball positions are fractions of the picture, and court
landmarks use the chunk's 16-bit image coordinates. The Mono ball remains
the trajectory source. Display filters, ground alignment and arm constraints
produce temporary poses. They must never write to court_pos, motion data,
manual annotations, scores or the original replay events.

## Camera and timing

Use the observed floor intersections and a fixed lens for the side-view
contact. Use the same film crop and off-axis projection at the dissolve.
Keep contact on one resolved sample while the camera moves. Flight resumes
on the video clock. Return to the video on a reception or a landing. A
missing fit, contradictory hand assignment or missing graphics support
keeps the video available. Reduced motion skips the orbit.

For a model update compare identical clips and timestamps. Check a static
stance, approach, jump apex, contact, reception, floor bounce, track change
and a missing frame. Check the same action in a portrait, wide court and
close-up. Report image reprojection, frame-to-frame jitter, hand-to-ball
distance and the number of rejected associations separately. Residuals
after fitting are not a measurement of real-world 3D accuracy.

## Views and replay transitions

MotionLayer is the shared compositor for annotation, coaching and presentation.
useMotionMedia loads the selected run and discards superseded requests.
The renderer accepts the same poses in every view. The framing functions work
in clip time, so scrubbing and slow playback reproduce the same camera path.
They never write to the analysis. A brief isolated ball excursion can be
interpolated for the virtual court. The numerical display retains the original
Mono position. Keep the selected clip, analysis run and shot together when
reusing a canvas.

| Surface               | Source view                                          | Follow or 3D                                                                   | At a replay boundary                                        |
| --------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Annotation            | Source geometry for picking                          | Picking uses the original camera                                               | Never advances the programme                                |
| Match and replay      | Source annotations and optional movable court        | Crop and annotations use the same transform, or render the 3D scene            | No reprise by default. Manual replay restores the transport |
| Programme and preview | Score, calls and data register with the stage layout | Project calls and trails with the film crop. Virtual views draw their own ball | Keep the scoreboard and the route through the close-up      |

Use showsOriginalView and allowsMotionOption for visibility decisions.
The replay pages share useCoachPlayback and ReplayLayerPicker. The stage owns
its playlist and useStageCloseUp. It never inherits coach playback choices.
A failed orbit check must allow playback to continue. The viewport, selected
subject and layout are display decisions. They do not establish the accuracy
of the underlying measurements.

When adding an overlay, check both replay surfaces and the paired programme
with all overlays on. Include a seek during the first frame, pause at contact,
skip the reprise, change rallies and inspect the final restored frame. A new
camera or a pending clip must not inherit graphics from the outgoing shot.

## Graphic hierarchy

Use the same compact field layout across the three clients. The coach's
optional inspector owns tracking numbers, probabilities and metric coordinate
tables. The picture reserves space for the scoreboard, team names, court,
inset, ball state and the selected player's action. A lower priority label
that cannot fit is omitted. Keep exactly one typographic accent in the
programme's impact hold. The render pass isolates the actor and ball from
the background veil. An ordinary replay and the annotation canvas never
request that typography.

## Display timing

Use the presented video sample for identities, hit decisions, annotations and
measurements. Use the display refresh for a moving camera, rendered poses and
the ball. The media clock can fall on either side of a presentation callback.
Use the adjacent interval from the clip timeline, or the clip rate when no
timeline exists. Never extrapolate through a missing sample or across a change
of identity. A seek or pause returns to the observed sample. A held impact
supplies its own camera ticks while the video stays still.

Coalesce display invalidations in useMotionPaint. Keep ordinary overlays on
the media cadence and stop continuous drawing in hidden previews. Switching
back must paint the current sample without restarting the programme.

## Shot continuity

Play a selected rally or each reel segment in its chosen view first. Append
at most one close-up when enabled and eligible, before proceeding to the
next scene or repeating. The first pass uses the programme speed. Only the
close-up uses its own speed. The film compositor supplies the actual image
rectangle for follow graphics. Smooth boxes before projection so a camera
move cannot pull a label off its player. Keep measured ball data with the
court when available. Predicted results never compete with the scoreboard.

Use the same film crop and timing for the projection, its slow-motion fallback
and the return to video. Hold briefly at the destination, then release once.

Use the existing bounded analysis cache to frame a flight across adjacent
chunks. Camera guides can hold through a dropout or ease wide on a discontinuity.
They must not change measured ball positions or decide whether a hit occurred.
Only the programme advances a paired reel. The local monitor follows its clip
selection without treating ordinary clock drift as a request to seek.
