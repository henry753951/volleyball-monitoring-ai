import { expect, it } from 'vitest'
import { unpack, type Table } from './album'

/** Steps from point to point, column by column: all low bytes, then all high ones. */
function pack(values: number[], width: number) {
  const coded: number[] = []
  for (let column = 0; column < width; column++) {
    let before = 0
    for (let i = column; i < values.length; i += width) {
      const step = values[i]! - before
      before = values[i]!
      coded.push(((step << 1) ^ (step >> 31)) & 65_535)
    }
  }
  return [...coded.map(value => value & 255), ...coded.map(value => value >> 8)]
}

it('reads columns of steps, one after the other, and adds the body they start from', () => {
  const where: Table['where'] = {
    mean: ['i16', 6, 3, 1, null, 'm'],
    other: ['u16', 2, 1, 1, null, 'both'],
    'Kim.at': ['i16', 6, 3, 10, 'mean', 'm'],
  }
  const mean = [100, -200, 300, 90, -210, 5_000]
  const bytes = Uint8Array.from([...pack(mean, 3), ...pack([1, -2, 0, 4, 0, -7], 3)])
  const data = unpack(bytes, where, 'm', {})
  expect([...data.mean!]).toEqual(mean)
  expect([...data['Kim.at']!]).toEqual([110, -220, 300, 130, -210, 4_930])
  expect(data.other).toBeUndefined()
})
