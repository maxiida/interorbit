/**
 * Summarise how many states and cities a list of free-text `city` values covers.
 * Pure function, safe to use on the server and the client.
 */
import { isDictionaryCity, normalizeCityName, resolveState } from './usStates'

export interface CityStateCoverage {
  /** Distinct state codes that were recognised */
  states: string[]
  /** Distinct, normalised city names (state names typed into the city field are not counted) */
  cities: string[]
  /** Raw values that could not be resolved */
  unresolved: string[]
}

export function summarizeCityStateCoverage(cities: Array<string | null | undefined>): CityStateCoverage {
  const states = new Set<string>()
  const citySet = new Set<string>()
  const unresolved = new Set<string>()

  for (const rawValue of cities) {
    const state = resolveState(rawValue)
    if (state) {
      states.add(state)
      if (isDictionaryCity(rawValue)) citySet.add(normalizeCityName(rawValue))
    } else {
      const trimmed = (rawValue || '').trim()
      if (trimmed) unresolved.add(trimmed)
    }
  }

  return {
    states: [...states],
    cities: [...citySet],
    unresolved: [...unresolved],
  }
}

/** Count entries per state code; values that cannot be resolved to a state are skipped. */
export function countByState(
  entries: Array<{ city?: string | null; count?: number }>,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const { city, count = 1 } of entries) {
    const state = resolveState(city)
    if (state) counts[state] = (counts[state] || 0) + count
  }
  return counts
}
