// Database side of the relationship model fields (Type, Level, stance, focus areas, connections, next step).
// The demo store keeps them in memory (src/lib/mock/runtimeStore.ts); this mirrors the same rules for Prisma.

import { relationshipFields, type Connection } from '@/lib/relationshipView'

const STRING_KEYS = ['relType', 'contactLevel', 'stance', 'nextStep', 'nextStepDue'] as const

/** A PrmRecord row as relationshipFields() expects it: focus areas as a list, connections as an array. */
export function relationshipSourceFromRow<T extends Record<string, any>>(row: T): T & { focusAreas: string[]; connections: Connection[] | null } {
  const focus = typeof row.focusAreas === 'string'
    ? row.focusAreas.split(/[,，]/).map((s: string) => s.trim()).filter(Boolean)
    : Array.isArray(row.focusAreas) ? row.focusAreas : []
  const connections = Array.isArray(row.connections) ? (row.connections as Connection[]) : null
  return { ...row, focusAreas: focus, connections }
}

/**
 * Prisma `data` for the relationship fields present in `input`.
 * `myStrength` sets the editor's own connection strength (added as a Support connection when they have none);
 * `current` is the stored row (with owner names resolved) so the derived owner connection is kept.
 */
export function relationshipColumnsFromInput(
  input: Record<string, any>,
  current: Record<string, any> | null,
  editorName: string,
): Record<string, any> {
  const data: Record<string, any> = {}
  for (const key of STRING_KEYS) {
    if (input[key] !== undefined && input[key] !== null) data[key] = String(input[key]).slice(0, 500)
  }
  if (input.focusAreas !== undefined && input.focusAreas !== null) {
    const list = Array.isArray(input.focusAreas) ? input.focusAreas : String(input.focusAreas).split(/[,，]/)
    data.focusAreas = list.map((item: unknown) => String(item).trim()).filter(Boolean).join(',').slice(0, 500)
  }
  if (input.myStrength !== undefined && input.myStrength !== null && input.myStrength !== '' && editorName) {
    const strength = Math.max(0, Math.min(4, Number(input.myStrength) || 0)) as Connection['strength']
    const base = relationshipFields(relationshipSourceFromRow({ ...(current || {}), ...data }))
    const connections = base.connections.map((c) => ({ ...c }))
    const mine = connections.find((c) => c.name === editorName)
    if (mine) mine.strength = strength
    else connections.push({ name: editorName, office: base.office, strength, role: 'Support' })
    data.connections = connections
  }
  return data
}

/** Keys the edit / approval paths accept for the relationship model. */
export const RELATIONSHIP_INPUT_KEYS = ['relType', 'contactLevel', 'stance', 'focusAreas', 'myStrength', 'nextStep', 'nextStepDue'] as const
