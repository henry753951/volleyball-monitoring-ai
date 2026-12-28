interface Review {
  versions: { key: string; match: string }[]
  rows: { results: Record<string, unknown> }[]
}

/** The page shows only the versions whose match the reader may open. */
export default defineEventHandler(async event => {
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  if (getRouterParam(event, 'file') !== 'review.json') throw createError({ statusCode: 404 })
  const cookie = getRequestHeader(event, 'cookie')
  if (!cookie) throw createError({ statusCode: 401 })
  const review = await useStorage('assets:comparison').getItem<Review>('review.json')
  if (!review?.versions?.length) throw createError({ statusCode: 404 })
  const allowed = await Promise.all(
    review.versions.map(async ({ match }) => {
      const { data } = await $fetch<{ data?: { match?: { id: string } | null } }>(
        useRuntimeConfig(event).comparisonGraphql,
        {
          method: 'POST',
          headers: { cookie },
          redirect: 'error',
          timeout: 8000,
          body: {
            query: 'query ComparisonAccess($id:ID!) { match(id:$id){id} }',
            variables: { id: match },
          },
        },
      )
      return data?.match?.id === match
    }),
  )
  const versions = review.versions.filter((_, index) => allowed[index])
  // The film and the marks are those of the first version.
  if (!allowed[0] || versions.length < 2) throw createError({ statusCode: 403 })
  if (versions.length === review.versions.length) return review
  const open = new Set(versions.map(version => version.key))
  return {
    ...review,
    versions,
    rows: review.rows.map(row => ({
      ...row,
      results: Object.fromEntries(Object.entries(row.results).filter(([key]) => open.has(key))),
    })),
  }
})
