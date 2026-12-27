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
