import { copyFile, readdir, stat, utimes } from 'node:fs/promises'
import { join } from 'node:path'

const day = 24 * 60 * 60 * 1000
// Only fingerprinted client assets. Never copy public pages, build metadata or server code.
const asset = /^(?:[\w.-]+\.)?[\w-]{8,}\.(?:js|css|woff2|svg|png|webp)(?:\.(?:br|gz))?$/u

/** Keep a previous tab's lazy imports resolvable in Nitro during a rolling update. */
export async function retainAssets(previous: string, current: string) {
  const present = new Set(await readdir(current))
  const cutoff = Date.now() - day
  for (const entry of await readdir(previous, { withFileTypes: true })) {
    const file = entry.name
    if (!entry.isFile() || !asset.test(file) || present.has(file)) continue
    // Never pair an old compressed variant with current contents.
    if (present.has(file.replace(/\.(?:br|gz)$/u, ''))) continue
    const from = join(previous, file)
    const info = await stat(from)
    if (info.mtimeMs < cutoff) continue
    const to = join(current, file)
    await copyFile(from, to)
    await utimes(to, info.atime, info.mtime)
  }
}
