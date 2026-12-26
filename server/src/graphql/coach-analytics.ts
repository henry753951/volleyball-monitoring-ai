import { wantNames } from '../services/names-wanted.js'
import { setHitKind } from '../services/hit-kinds.js'
import { db } from '@volleyball-monitoring/db'
import {
  assignTrackIdentity,
  clearTrackIdentity,
  getCoachMatchAnalytics,
  swapTrackGidRosterBindings,
} from '../services/coach-analytics.js'
import { coachReadCache, readCoachDocument } from '../services/coach-read-cache.js'
import { applyReidAutomaticAssignments } from '../services/reid-automatic-assignment.js'
import {
  getReidAssociationRerunRequest,
  requestReidAssociationRerun,
} from '../services/reid-association-rerun.js'
import {
  getReidFeatureRebuildRequest,
  requestReidFeatureRebuild,
} from '../services/reid-feature-rebuild.js'
import {
  applyReidJerseySuggestion,
  getReidJerseySuggestionRun,
  requestReidJerseySuggestions,
} from '../services/reid-jersey-suggestions.js'
import { builder } from './builder.js'
import { requireIdentity } from './errors.js'

let publishMatchInvalidation: ((matchId: string) => void) | null = null
export function configureCoachAnalyticsGraphQL(publish: (matchId: string) => void) {
  publishMatchInvalidation = publish
}

builder.queryField('coachMatchAnalytics', t =>
  t.field({
    args: {
      matchId: t.arg.id({ required: true }),
      profile: t.arg.string({
        description:
          '"summary" leaves out tracks and unassigned tracks, "tracks" only the unassigned ones.',
      }),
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
        args.profile === 'summary' || args.profile === 'tracks' ? args.profile : 'full'
      const load = () =>
        getCoachMatchAnalytics(db, {
          matchId: args.matchId,
          userId: identity.id,
          role: identity.role,
          profile,
        })
      if (args.knownHash == null) return load()
      return readCoachDocument({
        database: db,
        cache: coachReadCache,
        identity,
        matchId: args.matchId,
        kind: 'analytics',
        profile,
        knownHash: args.knownHash,
        load,
      })
    },
  }),
)
builder.mutationField('setHitKind', t =>
  t.field({
    args: {
      analysisRunId: t.arg.id({ required: true }),
      contactId: t.arg.id({ required: true }),
      /** serve, receive, set, spike, block; without it the AI decides again. */
      kind: t.arg.string(),
    },
    type: 'Boolean',
    resolve: async (_root, args, context) => {
      const matchId = await setHitKind(db, requireIdentity(context), {
        analysisRunId: args.analysisRunId,
        contactId: args.contactId,
        kind: args.kind ?? null,
      })
      wantNames(matchId)
      publishMatchInvalidation?.(matchId)
      return true
    },
  }),
)
builder.mutationField('assignTrackIdentity', t =>
  t.field({
    args: {
      analysisRunId: t.arg.id({ required: true }),
      trackId: t.arg.int({ required: true }),
      rosterEntryId: t.arg.id({ required: true }),
      identityMode: t.arg.string(),
    },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await assignTrackIdentity(db, {
        analysisRunId: args.analysisRunId,
        trackId: args.trackId,
        rosterEntryId: args.rosterEntryId,
        identityMode: args.identityMode,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)
builder.mutationField('clearTrackIdentity', t =>
  t.field({
    args: { analysisRunId: t.arg.id({ required: true }), trackId: t.arg.int({ required: true }) },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await clearTrackIdentity(db, {
        analysisRunId: args.analysisRunId,
        trackId: args.trackId,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)
builder.mutationField('applyReidAutomaticAssignments', t =>
  t.field({
    args: { analysisRunId: t.arg.id({ required: true }) },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await applyReidAutomaticAssignments(db, {
        analysisRunId: args.analysisRunId,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)
builder.mutationField('swapTrackGidRosterBindings', t =>
  t.field({
    args: {
      analysisRunId: t.arg.id({ required: true }),
      trackId: t.arg.int({ required: true }),
      targetPersonClusterId: t.arg.id({ required: true }),
      reason: t.arg.string(),
    },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await swapTrackGidRosterBindings(db, {
        analysisRunId: args.analysisRunId,
        trackId: args.trackId,
        targetPersonClusterId: args.targetPersonClusterId,
        reason: args.reason,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)

builder.mutationField('requestReidFeatureRebuild', t =>
  t.field({
    args: {
      requestId: t.arg.id({ required: true }),
      analysisRunId: t.arg.id({ required: true }),
      reason: t.arg.string(),
    },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await requestReidFeatureRebuild(db, {
        requestId: args.requestId,
        analysisRunId: args.analysisRunId,
        reason: args.reason,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)

builder.queryField('reidFeatureRebuildRequest', t =>
  t.field({
    args: { requestId: t.arg.id({ required: true }) },
    nullable: true,
    type: 'JSON',
    resolve: (_root, args, context) => {
      const identity = requireIdentity(context)
      return getReidFeatureRebuildRequest(db, {
        requestId: args.requestId,
        role: identity.role,
      })
    },
  }),
)

builder.mutationField('requestReidAssociationRerun', t =>
  t.field({
    args: {
      requestId: t.arg.id({ required: true }),
      analysisRunId: t.arg.id({ required: true }),
      reason: t.arg.string(),
    },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await requestReidAssociationRerun(db, {
        requestId: args.requestId,
        analysisRunId: args.analysisRunId,
        reason: args.reason,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)

builder.queryField('reidAssociationRerunRequest', t =>
  t.field({
    args: { requestId: t.arg.id({ required: true }) },
    nullable: true,
    type: 'JSON',
    resolve: (_root, args, context) => {
      const identity = requireIdentity(context)
      return getReidAssociationRerunRequest(db, {
        requestId: args.requestId,
        role: identity.role,
      })
    },
  }),
)

builder.mutationField('requestReidJerseySuggestions', t =>
  t.field({
    args: {
      runId: t.arg.id({ required: true }),
      analysisRunId: t.arg.id({ required: true }),
    },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await requestReidJerseySuggestions(db, {
        runId: args.runId,
        analysisRunId: args.analysisRunId,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)

builder.queryField('reidJerseySuggestionRun', t =>
  t.field({
    args: { runId: t.arg.id({ required: true }) },
    nullable: true,
    type: 'JSON',
    resolve: (_root, args, context) => {
      const identity = requireIdentity(context)
      return getReidJerseySuggestionRun(db, {
        runId: args.runId,
        userId: identity.id,
        role: identity.role,
      })
    },
  }),
)

builder.mutationField('applyReidJerseySuggestion', t =>
  t.field({
    args: { suggestionId: t.arg.id({ required: true }) },
    type: 'JSON',
    resolve: async (_root, args, context) => {
      const identity = requireIdentity(context)
      const result = await applyReidJerseySuggestion(db, {
        suggestionId: args.suggestionId,
        userId: identity.id,
        role: identity.role,
      })
      wantNames(result.match_id)
      publishMatchInvalidation?.(result.match_id)
      return result
    },
  }),
)
