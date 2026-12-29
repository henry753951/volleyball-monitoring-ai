import { expect, it } from 'vitest'
import { GraphQLRequestError } from './coreDomain'
import { ConnectionError } from './netRequest'
import { noteRead, noteReadFailure, readState } from './readState'

const refusal = (code: string) => new GraphQLRequestError([{ message: 'No', extensions: { code } }])

it('tells an ended session from a dead line, until a read succeeds again', () => {
  noteReadFailure(new ConnectionError('NETWORK'))
  expect(readState.value).toBe('ok')
  noteReadFailure(refusal('INTERNAL_SERVER_ERROR'))
  expect(readState.value).toBe('refused')
  noteReadFailure(refusal('UNAUTHENTICATED'))
  expect(readState.value).toBe('ended')
  noteReadFailure(new ConnectionError('TIMEOUT'))
  expect(readState.value).toBe('ended')
  noteRead()
  expect(readState.value).toBe('ok')
})
