/** A piece that does not count, like practice between two sets, has no number. */
export const rallyName = (ordinal: number) => (ordinal > 0 ? `第 ${ordinal} 球` : '不算分')
