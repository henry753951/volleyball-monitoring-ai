// @vitest-environment node
import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { retainAssets } from './retainAssets'

it('keeps recent lazy imports for one day across builds without replacing current assets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'director-assets-'))
  const previous = join(root, 'previous')
  const current = join(root, 'current')
  try {
    await mkdir(previous)
    await mkdir(current)
    const old = 'Director.0j2THF_E.css'
    const stale = 'DWoYro_3.js'
    const shared = 'BEh6tXga.js'
    for (const file of [
      old,
      stale,
      shared,
      shared + '.br',
      'DaSY5R_9.js.gz',
      'index.html',
      'secret.txt',
      'latest.json',
      'sw.js',
    ])
      await writeFile(join(previous, file), 'old')
    await symlink(join(previous, 'secret.txt'), join(previous, 'D3s2o431.js'))
    await writeFile(join(current, shared), 'active')
    await utimes(join(previous, stale), 1, 1)
    const before = await stat(join(previous, old))
    await retainAssets(previous, current)
    expect((await readdir(current)).sort()).toEqual([old, shared, 'DaSY5R_9.js.gz'].sort())
    expect(await readFile(join(current, shared), 'utf8')).toBe('active')
    expect(Math.abs((await stat(join(current, old))).mtimeMs - before.mtimeMs)).toBeLessThan(2)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
