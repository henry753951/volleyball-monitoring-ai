import { gzipSync } from 'node:zlib'

export interface HtmlResponse {
  body?: unknown
  headers?: Record<string, string | undefined>
}

/** Nothing in front of the web server compresses the page itself; on a slow line it costs a second. */
export function gzipHtml(response: HtmlResponse, acceptEncoding: string | undefined, path = '') {
  // The error page is asked for inside the server, which reads the answer as text.
  if (path.startsWith('/__nuxt_error')) return
  if (typeof response.body !== 'string' || response.headers?.['content-encoding']) return
  response.headers = { ...response.headers, vary: 'accept-encoding' }
  if (!/\bgzip\b(?!\s*;\s*q=0(?:\.0*)?(?:,|$))/.test(acceptEncoding ?? '')) return
  response.body = gzipSync(response.body)
  response.headers['content-encoding'] = 'gzip'
}
