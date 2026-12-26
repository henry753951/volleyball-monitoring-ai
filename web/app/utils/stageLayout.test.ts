import { expect, it } from 'vitest'
import { meet, placeStage, type Anchor, type StagePart } from './stageLayout'

const part = (id: string, order: number, places: Anchor[], width = 400, height = 200) =>
  ({ id, scope: [], order, width, height, places, smallest: 0.6 }) as StagePart

it('never lays one part over another, whatever corners and sizes are chosen', () => {
  const corners: Anchor[] = ['top-left', 'top-right']
  for (const score of corners)
    for (const court of ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as Anchor[])
      for (const courtWidth of [330, 440, 600])
        for (const speed of [
          'bottom-left',
          'bottom-right',
          'middle-left',
          'middle-right',
        ] as Anchor[])
          for (const title of corners) {
            const parts = [
              part('title', 1, [title], 260, 70),
              part('lower', 2, ['bottom'], 1_100, 96),
              part('court', 3, [court], courtWidth, courtWidth * 0.55),
              part('speed', 4, [speed], 520, 260),
              part('point', 5, ['bottom'], 900, 124),
            ]
            const blocks = [
              {
                id: 'score',
                scope: [],
                rect: { x: score === 'top-left' ? 48 : 1_390, y: 44, width: 482, height: 170 },
              },
              { id: 'left', scope: [], rect: { x: 0, y: 1_020, width: 300, height: 60 } },
              { id: 'right', scope: [], rect: { x: 1_560, y: 1_020, width: 360, height: 60 } },
            ]
            const placed = placeStage(parts, blocks)
            expect(placed.size).toBe(parts.length)
            const all = [...placed.values(), ...blocks.map(block => block.rect)]
            all.forEach((one, index) =>
              all.slice(index + 1).forEach(other => expect(meet(one, other)).toBe(false)),
            )
          }
})

it('keeps the size while there is room and gets smaller before it is left out', () => {
  const block = (height: number) => [
    { id: 'wall', scope: [], rect: { x: 0, y: 0, width: 1_920, height } },
  ]
  const tall = [part('one', 1, ['top-left'], 400, 700)]
  expect(placeStage(tall, []).get('one')?.scale).toBe(1)
  expect(placeStage(tall, block(420)).get('one')?.scale).toBeLessThan(1)
  expect(placeStage(tall, block(900)).has('one')).toBe(false)
})

it('does not let two pictures push each other', () => {
  const [one, other] = [part('one', 1, ['top-left']), part('two', 1, ['top-left'])]
  const placed = placeStage(
    [
      { ...one, scope: ['a'] },
      { ...other, scope: ['b'] },
    ],
    [],
  )
  expect(placed.get('one')).toEqual(placed.get('two'))
})
