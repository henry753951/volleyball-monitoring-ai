import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parseScoutingNote } from '../src/services/scouting.js'

const teamId = randomUUID()
const [receiverId, setterId, targetId, attackerId] = Array.from({ length: 4 }, () =>
  randomUUID(),
) as [string, string, string, string]

describe('scouting observations', () => {
  it('keeps positions, open labels, human unknowns and unedited fields distinct', () => {
    const lineup = [receiverId, setterId, null, targetId, null, attackerId]
    const { note, players } = parseScoutingNote(
      {
        teamId,
        hasReception: true,
        receiverId,
        quality: null,
        receiveType: ' 原始球種 ',
        rotation: '輪一',
        occurrence: '2',
        lineup,
        organization: 'repair',
        hasSet: true,
        setterId,
        targetId,
        hasAttack: true,
        attackerId,
        attackPosition: '右側',
        landing: null,
        result: '對方接起',
        ruleVersion: '自訂 v1',
        notes: ' ',
      },
      teamId,
    )
    expect(note).toMatchObject({
      lineup,
      quality: null,
      receiveType: '原始球種',
      targetId,
      attackerId,
      notes: null,
    })
    expect(note).not.toHaveProperty('attackType')
    expect(players).toEqual([receiverId, setterId, targetId, attackerId])
  })
  it('retains a pass when no attack followed and allows clearing the observation', () => {
    const note = {
      hasReception: null,
      receiverId: null,
      hasSet: true,
      setterId,
      targetId,
      hasAttack: false,
      attackerId: null,
    }
    expect(parseScoutingNote(note, teamId).note).toEqual(note)
    expect(parseScoutingNote({}, teamId)).toEqual({ note: {}, players: [] })
  })
  it.each([
    null,
    [],
    { teamId: randomUUID() },
    { lineup: [null] },
    { lineup: [null, null, null, receiverId, null, receiverId.toUpperCase()] },
    { organization: 'automatic' },
    { receiverId: '11' },
    { hasAttack: 'true' },
    { notes: 'x'.repeat(1001) },
    { attackType: 'x'.repeat(101) },
    { result: 'x\0' },
    { scoreTeamId: teamId },
  ])('rejects invalid or unrecognised data %j', value => {
    expect(() => parseScoutingNote(value, teamId)).toThrow()
  })
})
