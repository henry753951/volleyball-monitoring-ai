// @vitest-environment node
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { gzipHtml, type HtmlResponse } from './utils/gzipHtml'

const page = (): HtmlResponse => ({
  body: '<p>回合</p>'.repeat(100),
  headers: { 'content-type': 'text/html;charset=utf-8' },
})

it('compresses the page only for a browser that can read it', () => {
  const packed = page()
  gzipHtml(packed, 'gzip, deflate, br')
  expect(gunzipSync(packed.body as Buffer).toString()).toBe(page().body)
  expect(packed.headers).toMatchObject({
    'content-encoding': 'gzip',
    'content-type': 'text/html;charset=utf-8',
    vary: 'accept-encoding',
  })
  for (const accept of [undefined, 'br', 'gzip;q=0, br']) {
    const plain = page()
    gzipHtml(plain, accept)
    expect(plain.body).toBe(page().body)
    expect(plain.headers?.['content-encoding']).toBeUndefined()
  }
})

it('leaves the error page as text, because the server itself reads it', () => {
  const response = page()
  gzipHtml(response, 'gzip', '/__nuxt_error?statusCode=404')
  expect(response).toEqual(page())
})
