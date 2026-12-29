interface Entry {
  jerseyNumber: string
  displayNameSnapshot: string | null
  player?: { name: string } | null
}

/**
 * What stands behind the number on the shirt. Of a player who was only written down with a number
 * nothing but 「號」 is left, so that every page reads 「8 號」 and none 「8 8 號」.
 */
export function nameBehindNumber({ jerseyNumber, displayNameSnapshot, player }: Entry): string {
  const name = (displayNameSnapshot ?? player?.name ?? '').trim()
  return name && name !== `${jerseyNumber} 號` && name !== `#${jerseyNumber}` ? name : '號'
}
