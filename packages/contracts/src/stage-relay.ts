/**
 * What a phone and a big screen may tell each other through the server: small trees of settings and
 * status, never picture bytes or media addresses. Both ends use this check, so that a new setting
 * which the relay would refuse is found by the tests of the page and not by a phone that hangs up.
 */
export const STAGE_RELAY_BYTES = 32 * 1024
const DEEPEST = 8
const LONGEST_LIST = 64
const LONGEST_TEXT = 512
const KEY = /^[a-z][a-zA-Z0-9]{0,47}$/u
const NEVER = new Set(['picture', 'jpeg', 'video', 'frames', 'media', 'constructor', 'prototype'])

export function isStageSetting(value: unknown, depth = 0): boolean {
  if (depth > DEEPEST) return false
  if (typeof value === 'string')
    return value.length <= LONGEST_TEXT && !/^(?:data:|blob:|https?:)/iu.test(value)
  if (Array.isArray(value))
    return value.length <= LONGEST_LIST && value.every(child => isStageSetting(child, depth + 1))
  if (!value || typeof value !== 'object') return true
  return Object.entries(value).every(
    ([key, child]) => KEY.test(key) && !NEVER.has(key) && isStageSetting(child, depth + 1),
  )
}
