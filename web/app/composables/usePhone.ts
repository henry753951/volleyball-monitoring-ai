import { useMediaQuery } from '@vueuse/core'

/**
 * A phone held upright. It has pages of its own shape: the ways through the match lie under the
 * thumb, the film fills the width, and one thing at a time is shown below it. The style sheets of
 * the pages use the same width.
 */
export const usePhone = () => useMediaQuery('(max-width: 760px)', { ssrWidth: 1280 })
