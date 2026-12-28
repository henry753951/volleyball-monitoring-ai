import { matchLandings } from '../services/ball-landings.js'
import { loadCanonicalMatchProjection } from '../services/canonical-match-projection.js'
import { db } from '@volleyball-monitoring/db'
import { createAnalysisDomainReader } from '../media/analysis-domain-reader.js'
import { createBallTrackReader } from '../services/ball-track.js'
import { matchFlights } from '../services/ball-flights.js'
import { getCoachMatchAnalytics } from '../services/coach-analytics.js'
import { getCoachRallyReplay } from '../services/coach-replay.js'
import { builder } from './builder.js'
import { requireIdentity } from './errors.js'

const ballTrack = createBallTrackReader(db, createAnalysisDomainReader())

/** Every serve and attack of the match through the air, for a picture of all of them. */
builder.queryField('coachBallFlights', t =>
  t.field({
    args: { matchId: t.arg.id({ required: true }) },
    nullable: true,
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const analytics = await getCoachMatchAnalytics(db, {
        matchId: args.matchId,
        userId: identity.id,
        role: identity.role,
        profile: 'summary',
      })
      return analytics && matchFlights(analytics.action_events, ballTrack)
    },
  }),
)

builder.queryField('coachBallLandings', t =>
  t.field({
    args: { matchId: t.arg.id({ required: true }) },
    nullable: true,
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const analytics = await getCoachMatchAnalytics(db, {
        matchId: args.matchId,
        userId: identity.id,
        role: identity.role,
        profile: 'summary',
      })
      if (!analytics) return null
      const { segmentById } = await loadCanonicalMatchProjection(db, args.matchId)
      return matchLandings(
        analytics.action_events,
        rallyId => {
          const sides = segmentById.get(rallyId)
          return sides?.leftTeamId && sides.rightTeamId
            ? { left: sides.leftTeamId, right: sides.rightTeamId }
            : null
        },
        ballTrack,
      )
    },
  }),
)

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
      const path = await ballTrack(replay.analysis.id).catch(() => null)
      return {
        ...replay,
        analysis: {
          ...replay.analysis,
          ball_track: path?.points ?? null,
          ball_whole: path?.whole ?? false,
          ball_landing: path?.landing ?? null,
        },
      }
    },
  }),
)
