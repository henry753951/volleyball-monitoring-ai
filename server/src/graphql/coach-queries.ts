import { db } from '@volleyball-monitoring/db'
import { getCoachMatchState } from '../services/coach-dashboard.js'
import { coachReadCache, readCoachDocument } from '../services/coach-read-cache.js'
import { builder } from './builder.js'
import { requireIdentity } from './errors.js'

builder.queryField('coachMatchState', t =>
  t.field({
    args: {
      matchId: t.arg.id({ required: true }),
      profile: t.arg.string(),
      knownHash: t.arg.string({
        description:
          'Hash of the answer the caller already has; an equal answer comes back as {"unchanged": true}.',
      }),
    },
    nullable: true,
    type: 'JSON',
    resolve: (_root, args, context) => {
      const identity = requireIdentity(context)
      const profile =
        args.profile === 'annotation' || args.profile === 'coach' ? args.profile : 'full'
      const load = () =>
        getCoachMatchState(
          db,
          { matchId: args.matchId, userId: identity.id, role: identity.role, profile },
          context.timingManifestReader
            ? { timingManifestReader: context.timingManifestReader }
            : {},
        )
      if (args.knownHash == null) return load()
      return readCoachDocument({
        database: db,
        cache: coachReadCache,
        identity,
        matchId: args.matchId,
        kind: 'state',
        profile,
        knownHash: args.knownHash,
        load,
      })
    },
  }),
)
