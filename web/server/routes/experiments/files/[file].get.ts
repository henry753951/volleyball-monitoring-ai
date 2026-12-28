/** Private attachments to a frozen evaluation. Always check access to BOTH recordings. */
export default defineEventHandler(async event => {
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  const file = getRouterParam(event, 'file')
  if (!file) throw createError({ statusCode: 404 })
  const track = /^boxes-([a-f0-9-]{36})\.json$/.exec(file)?.[1]
  if (!track && file !== 'review.json' && file !== 'report.pdf' && file !== 'report.xlsx')
    throw createError({ statusCode: 404 })
  const cookie = getRequestHeader(event, 'cookie')
  if (!cookie) throw createError({ statusCode: 401 })
  const assets = useStorage('assets:comparison')
  const report = await assets.getItem<{
    originalId: string
    updatedId: string
    rows: { updated: { rally: string } }[]
  }>('review.json')
  if (!report) throw createError({ statusCode: 404 })
  const { originalId, updatedId } = report
  const { data } = await $fetch<{ data?: { a?: { id: string }; b?: { id: string } } }>(
    useRuntimeConfig(event).comparisonGraphql,
    {
      method: 'POST',
      headers: { cookie },
      redirect: 'error',
      timeout: 8000,
      body: {
        query: 'query ComparisonAccess($a:ID!, $b:ID!) { a:match(id:$a){id} b:match(id:$b){id} }',
        variables: { a: originalId, b: updatedId },
      },
    },
  )
  if (!originalId || !updatedId || data?.a?.id !== originalId || data?.b?.id !== updatedId)
    throw createError({ statusCode: 403 })
  if (track) {
    if (!report.rows.some(row => row.updated.rally === track))
      throw createError({ statusCode: 404 })
    const boxes = await assets.getItem(file)
    if (!boxes) throw createError({ statusCode: 404 })
    return boxes
  }
  if (file === 'review.json')
    return {
      ...report,
      pdf: await assets.hasItem('report.pdf'),
      excel: await assets.hasItem('report.xlsx'),
    }
  const bytes = await assets.getItemRaw<Uint8Array>(file)
  if (!bytes) throw createError({ statusCode: 404 })
  setResponseHeader(
    event,
    'Content-Type',
    file === 'report.pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="U17-${file}"`)
  return bytes
})
