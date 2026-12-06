import { resolveState, US_STATES } from '@/lib/geo/usStates'

/** "Los Angeles, CA". Falls back to the region's state code, then to the city alone. */
export function formatLocation(city?: string | null, region?: string | null) {
  const name = (city || '').trim()
  if (/,\s*[A-Z]{2}$/.test(name)) return name
  const code = resolveState(name) || US_STATES.find((s) => s.name === region)?.code || ''
  if (name === 'Washington, DC') return name
  return [name, code].filter(Boolean).join(', ')
}
