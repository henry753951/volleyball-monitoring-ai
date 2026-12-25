import { db } from '@volleyball-monitoring/db'
import { createAnalysisDomainReader } from '../media/analysis-domain-reader.js'
import { createBallTrackReader } from '../services/ball-track.js'
import { getCoachRallyReplay } from '../services/coach-replay.js'
import { builder } from './builder.js'
import { requireIdentity } from './errors.js'

const ballTrack = createBallTrackReader(db, createAnalysisDomainReader())

builder.queryField('coachRallyReplay', t =>
  t.field({
    args: { rallyId: t.arg.id({ required: true }) },
    nullable: true,
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const replay = await getCoachRallyReplay(db, {
        rallyId: args.rallyId,
        userId: identity.id,
        role: identity.role,
      })
      if (!replay?.analysis) return replay
      // The replay is complete without it, so a storage that does not answer is no error.
      const track = await ballTrack(replay.analysis.id).catch(() => null)
      return { ...replay, analysis: { ...replay.analysis, ball_track: track } }
    },
  }),
)
