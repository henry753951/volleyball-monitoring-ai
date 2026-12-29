export type Vec = [number, number]
export type XYZ = [number, number, number]
type Sides = 'left' | 'right' | 'none' | 'both'
export interface Dress {
  shirt: string
  trim: string
  shorts: string
  pads: string
  sole: string
  sleeves: boolean
  long: boolean
  skin: string
  hair: string
  style: string
  part: number
  padded: Sides
  armSleeve: Sides
  sock: string
  highSocks: boolean
  shoe: string
  girth: Partial<Record<'upperarm' | 'lowerarm' | 'thigh' | 'calf', number>>
}
export function uniform(color: string): Dress {
  return {
    shirt: color,
    trim: '#ecece8',
    shorts: '#1a2a44',
    pads: '#151f33',
    sole: '#5a8fc4',
    sleeves: true,
    long: false,
    skin: '#c08a68',
    hair: '#251d23',
    style: 'short_a',
    part: 1,
    padded: 'both',
    armSleeve: 'none',
    sock: '#e6e6e2',
    highSocks: false,
    shoe: '#ececea',
    girth: {},
  }
}
