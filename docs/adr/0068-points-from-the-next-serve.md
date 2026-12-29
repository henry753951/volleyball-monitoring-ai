# 0068 A point is given when the next serve is seen

The team that wins a rally serves the next one. Waiting for the analysis of that next rally cost the
whole rally and half a minute more. The search for rallies looks at new media every few seconds
anyway and sees who stands behind the end line, so its result carries `serving_side`, also for the
rally that is still being played (`RallyScanRun.openServingSide`). On marked matches the side was
known 4.5 seconds after the serve and right 103 times of 107. The analysis replaces it as soon as it is
there, and what a person decided is never touched.

Sets are read from the same serves. Some competitions let the teams stay on their sides after a set,
so a set also ends by its points; the rule that the other team opens the next set settles who got
the last one.
