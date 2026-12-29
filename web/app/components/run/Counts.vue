<script setup lang="ts">
import { doubtsOf } from '~/utils/annotate/rallyReview'

/**
 * How many rallies there are and how many wait for a person. It reads the whole state of a match,
 * so it is only used for a match on which something happens now.
 */
const props = defineProps<{ matchId: string }>()
/** Figures do not have to be there within two seconds. */
const state = useCoachMatchState(() => props.matchId, { refreshIntervalMs: 6_000 })
const rallies = computed(() => state.data.value?.match.rallies ?? null)
const checks = usePointChecks(computed(() => state.data.value?.match ?? null))
const counts = computed(
  () =>
    rallies.value && {
      found: rallies.value.length,
      ready: rallies.value.filter(item => item.submission.analysis?.status === 'completed').length,
      doubts: doubtsOf(rallies.value, checks.value).size,
    },
)
</script>

<template>
  <span class="run-found"
    ><template v-if="counts"
      ><b>{{ counts.found }}</b> 球<small v-if="counts.ready < counts.found"
        >分析好 {{ counts.ready }}</small
      ></template
    ></span
  >
  <span class="run-doubts"
    ><NuxtLink v-if="counts?.doubts" :to="`/annotate/${matchId}`"
      ><b>{{ counts.doubts }}</b> 球要確認</NuxtLink
    ></span
  >
</template>
