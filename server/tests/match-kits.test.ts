import { UserRole } from '@volleyball-monitoring/db/client'
import type { PrismaClient } from '@volleyball-monitoring/db'
import { expect, it, vi } from 'vitest'
import { parseMatchKits, setMatchKits } from '../src/services/match-kits.js'

const [one, two, other] = [1, 2, 3].map(n => `00000000-0000-4000-8000-00000000000${n}`) as [
  string,
  string,
  string,
]
const actor = { id: other, role: UserRole.OPERATOR }
const database = () => {
  const executed = vi.fn().mockResolvedValue(1)
  return {
    executed,
    client: {
      match: {
        findFirst: vi.fn().mockResolvedValue({ matchTeams: [{ teamId: one }, { teamId: two }] }),
      },
      $executeRaw: executed,
      $queryRaw: vi.fn().mockResolvedValue([{ kitColors: null }]),
    } as unknown as PrismaClient,
  }
}

it('reads only two whole colours', () => {
  expect(parseMatchKits(null)).toBeNull()
  expect(parseMatchKits({ by: 'person', colors: { [one]: 'red', [two]: '#00ff00' } })).toBeNull()
  expect(parseMatchKits({ colors: { [one]: '#112233', [two]: '#00ff00' } })?.by).toBe('shirts')
})

it('takes colours only for the two teams of the match', async () => {
  const { client, executed } = database()
  const input = { matchId: other, colors: ['#112233', '#445566'], read: false }
  await setMatchKits(client, actor, { ...input, teamIds: [one, two] })
  expect(executed).toHaveBeenCalledOnce()
  await expect(setMatchKits(client, actor, { ...input, teamIds: [one, other] })).rejects.toThrow(
    '兩隊都要有一個顏色',
  )
  await expect(
    setMatchKits(client, { ...actor, role: UserRole.VIEWER }, { ...input, teamIds: [one, two] }),
  ).rejects.toThrow('Insufficient role')
})
