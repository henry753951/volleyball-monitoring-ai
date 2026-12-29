import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const TYPES: Record<string, string> = {
  json: 'application/json',
  bin: 'application/octet-stream',
  webp: 'image/webp',
  txt: 'text/plain; charset=utf-8',
}

/**
 * The bodies, skins and hair of the virtual hall. They are not part of this repository; a host that
 * has them names their folder in PEOPLE_DIR. Without them the hall draws figures of its own.
 */
export default defineEventHandler(async event => {
  const file = getRouterParam(event, 'file') ?? ''
  const type = /^\w+\.(\w+)$/.exec(file)?.[1]
  const root = process.env.PEOPLE_DIR
  const body =
    root && type && TYPES[type] ? await readFile(join(root, file)).catch(() => null) : null
  if (!body) throw createError({ statusCode: 404 })
  setResponseHeaders(event, {
    'content-type': TYPES[type!],
    // Every file but the list is asked for with the version of the list.
    'cache-control': getQuery(event).v ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  return body
})
