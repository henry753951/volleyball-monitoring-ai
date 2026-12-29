import { readonly, ref } from 'vue'
import { isUnauthenticated } from '~/utils/app/authBoundary'
import { ConnectionError } from './netRequest'

export type ReadState = 'ok' | 'refused' | 'ended'
const state = ref<ReadState>('ok')

/**
 * What the server said to the last read of match data. The push channel stays open after a logout
 * in another window, so an open channel alone does not mean that the data on the page is new.
 */
export const readState = readonly(state)

export function noteRead() {
  state.value = 'ok'
}
/** A line that failed is the business of netHealth. */
export function noteReadFailure(cause: unknown) {
  if (cause instanceof ConnectionError) return
  state.value = isUnauthenticated(cause) ? 'ended' : 'refused'
}
