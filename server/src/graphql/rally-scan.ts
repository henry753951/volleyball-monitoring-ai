import type { PlaybackWindowDescriptor } from '@volleyball-monitoring/contracts'
import { db } from '@volleyball-monitoring/db'
import { GraphQLError } from 'graphql'
import {
  acceptRallyProposals,
  cancelRallyScan,
  dismissRallyProposals,
  getRallyScan,
  setAutoScan,
  startRallyScan,
  type AcceptRallyProposalDependencies,
  type RallyScanIdentity,
} from '../services/rally-scan.js'
import { builder } from './builder.js'
import { requireIdentity } from './errors.js'

export type RallyWindowFactory = (
  captureSessionId: string,
  captureTimeUs: bigint,
  identity: RallyScanIdentity,
) => Promise<PlaybackWindowDescriptor>

let dependencies: AcceptRallyProposalDependencies | null = null

export function configureRallyScanGraphQL(value: AcceptRallyProposalDependencies): void {
  dependencies = value
}

builder.queryField('rallyScan', t =>
  t.field({
    args: {
      matchId: t.arg.id({ required: true }),
      captureSessionId: t.arg.id({ required: true }),
    },
    nullable: true,
    type: 'JSON',
    resolve: (_root, args, context) => getRallyScan(db, requireIdentity(context), args),
  }),
)

builder.mutationFields(t => ({
  startRallyScan: t.field({
    args: {
      matchId: t.arg.id({ required: true }),
      captureSessionId: t.arg.id({ required: true }),
      automatic: t.arg.boolean({ required: false }),
    },
    type: 'ID',
    resolve: (_root, { automatic, ...args }, context) => {
      const identity = requireIdentity(context)
      if (automatic && !context.deviceSessionId)
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        })
      return startRallyScan(db, identity, {
        ...args,
        automaticDeviceSessionId: automatic ? context.deviceSessionId! : null,
      })
    },
  }),
  setAutoScan: t.field({
    args: {
      matchId: t.arg.id({ required: true }),
      captureSessionId: t.arg.id({ required: true }),
      enabled: t.arg.boolean({ required: true }),
    },
    type: 'Boolean',
    resolve: (_root, args, context) => setAutoScan(db, requireIdentity(context), args),
  }),
  cancelRallyScan: t.field({
    args: { scanRunId: t.arg.id({ required: true }) },
    type: 'Boolean',
    resolve: (_root, args, context) =>
      cancelRallyScan(db, requireIdentity(context), args.scanRunId),
  }),
  acceptRallyProposals: t.field({
    args: { proposalIds: t.arg.idList({ required: true }) },
    type: 'JSON',
    resolve: (_root, args, context) => {
      if (!context.user || !context.deviceSessionId)
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        })
      if (!dependencies)
        throw new GraphQLError('Rally scan service is unavailable', {
          extensions: { code: 'SERVICE_UNAVAILABLE' },
        })
      return acceptRallyProposals(
        db,
        dependencies,
        {
          deviceSessionId: context.deviceSessionId,
          role: context.user.role,
          userId: context.user.id,
        },
        args.proposalIds,
      )
    },
  }),
  dismissRallyProposals: t.field({
    args: { proposalIds: t.arg.idList({ required: true }) },
    type: 'Int',
    resolve: (_root, args, context) =>
      dismissRallyProposals(db, requireIdentity(context), args.proposalIds),
  }),
}))
