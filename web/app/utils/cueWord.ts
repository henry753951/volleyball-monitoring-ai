/** What one more press on something does: the first prepares, the second puts it on air. */
export const cueWord = (state: { next: boolean; air: boolean }) =>
  state.air ? (state.next ? '再點一下重播' : '播出中') : state.next ? '再點一下播出' : '點一下預備'
