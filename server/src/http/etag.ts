/** `If-None-Match` compares weakly and may list several tags. */
export function matchesEtag(header: string | undefined, etag: string) {
  const bare = (value: string) => value.trim().replace(/^W\//, '')
  return (header ?? '').split(',').some(value => bare(value) === bare(etag))
}
