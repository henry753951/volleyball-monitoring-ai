import { db } from '@volleyball-monitoring/db'
import { saveScoutingNote, scoutingNotes } from '../services/scouting.js'
import { builder } from './builder.js'
import { requireIdentity } from './errors.js'

builder.queryField('scoutingNotes', t =>
  t.field({
    type: 'JSON',
    args: { matchId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) => scoutingNotes(db, requireIdentity(context), args.matchId),
  }),
)

builder.mutationField('saveScoutingNote', t =>
  t.field({
    type: 'JSON',
    args: {
      matchId: t.arg.id({ required: true }),
      rallyId: t.arg.id({ required: true }),
      teamId: t.arg.id({ required: true }),
      expectedVersion: t.arg.int({ required: true }),
      note: t.arg({ type: 'JSON', required: true }),
    },
    resolve: (_root, args, context) =>
      saveScoutingNote(db, requireIdentity(context), { ...args, note: args.note }),
  }),
)
