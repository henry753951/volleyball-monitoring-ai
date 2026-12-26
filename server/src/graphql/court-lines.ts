import { db } from '@volleyball-monitoring/db'
import { createJsonReader } from '../media/analysis-domain-reader.js'
import { retryProcessing } from '../services/capture-processing.js'
import {
  findCourtLines,
  getCourtLines,
  readCourtSearch,
  rerunCourtLines,
  setCourtLines,
} from '../services/court-lines.js'
import { builder } from './builder.js'
import { requireIdentity } from './errors.js'

const readJson = createJsonReader()

builder.queryFields(t => ({
  courtLines: t.field({
    args: { matchId: t.arg.id({ required: true }) },
    type: 'JSON',
    resolve: (_root, args, context) => getCourtLines(db, requireIdentity(context), args.matchId),
  }),
  courtSearch: t.field({
    args: { matchId: t.arg.id({ required: true }), jobId: t.arg.id({ required: true }) },
    type: 'JSON',
    resolve: (_root, args, context) =>
      readCourtSearch(db, requireIdentity(context), args, readJson),
  }),
}))

builder.mutationFields(t => ({
  setCourtLines: t.field({
    args: {
      matchId: t.arg.id({ required: true }),
      /** auto or locked; locked without a court goes back to the one that was locked before. */
      mode: t.arg.string({ required: true }),
      courtToImage: t.arg.floatList(),
      /** Only from this moment of the recording on; without it for the whole match. */
      captureSessionId: t.arg.id(),
      fromUs: t.arg.string(),
    },
    type: 'JSON',
    resolve: (_root, args, context) => setCourtLines(db, requireIdentity(context), args),
  }),
  /** Asks the model for the court at one moment; courtSearch has the answer. */
  findCourtLines: t.field({
    args: {
      matchId: t.arg.id({ required: true }),
      captureSessionId: t.arg.id({ required: true }),
      atUs: t.arg.string({ required: true }),
    },
    type: 'ID',
    resolve: (_root, args, context) => findCourtLines(db, requireIdentity(context), args),
  }),
  rerunCourtLines: t.field({
    args: { matchId: t.arg.id({ required: true }) },
    type: 'JSON',
    resolve: (_root, args, context) => {
      const actor = requireIdentity(context)
      return rerunCourtLines(db, actor, args.matchId, rallyId =>
        retryProcessing(db, actor, rallyId, ''),
      )
    },
  }),
}))
