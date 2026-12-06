// One read model for the relationship fields every page shows: Type, Level, strength, stance, focus areas,
// office and connections. Records that carry the new fields use them; older records (and the database path,
// which has no columns for them yet) are derived from the legacy fields, so every page reads the same shape.

import { HQ_REGION } from '@/lib/constants'
import {
  isKeyContact,
  legacyLevel,
  legacyType,
  OVERDUE_DAYS,
  typeGroupOf,
  type ContactLevel,
  type RelationshipStrength,
  type Stance,
  type TypeGroup,
} from '@/lib/relationshipModel'

export interface Connection {
  name: string
  office: string
  strength: RelationshipStrength
  role: 'Owner' | 'Support' | 'Sponsor'
}

export interface RelationshipFields {
  relType: string
  typeGroup: TypeGroup
  contactLevel: ContactLevel
  keyContact: boolean
  strength: RelationshipStrength
  stance: Stance
  focusAreas: string[]
  office: string
  connections: Connection[]
  daysSinceContact: number | null
  overdue: boolean
}

export interface RelationshipSource {
  relType?: string | null
  contactLevel?: string | null
  stance?: string | null
  focusAreas?: string[] | null
  connections?: Connection[] | null
  targetCategoryList?: string | null
  stakeholderType?: string | null
  adminLevel?: string | null
  titleLevel?: string | null
  contactTitle?: string | null
  orgName?: string | null
  region?: string | null
  localOffice?: string | null
  ownerOrgName?: string | null
  maintainer?: string | null
  maintainerNames?: string | null
  totalInteractions?: number | null
  latestInteractionDate?: string | Date | null
}

const DAY = 86_400_000

function daysSince(date?: string | Date | null): number | null {
  if (!date) return null
  const time = new Date(date).getTime()
  return Number.isNaN(time) ? null : Math.max(0, Math.floor((Date.now() - time) / DAY))
}

/** Strength guessed from interaction history when nobody has rated it. */
function strengthFromHistory(total: number, days: number | null): RelationshipStrength {
  if (total >= 5 && days !== null && days <= 90) return 3
  if (total >= 2) return 2
  if (total >= 1) return 1
  return 0
}

export function officeOf(record: RelationshipSource): string {
  if ((record.region || '') === HQ_REGION) return 'HQ'
  return record.localOffice || record.ownerOrgName || record.region || ''
}

export function relationshipFields(record: RelationshipSource): RelationshipFields {
  const relType = record.relType || legacyType(record)
  const contactLevel = (record.contactLevel as ContactLevel) || legacyLevel(record)
  const days = daysSince(record.latestInteractionDate)
  const office = officeOf(record)
  const owner = (record.maintainerNames || record.maintainer || '').split(/[,，]/)[0].trim()
  const connections: Connection[] = record.connections?.length
    ? record.connections
    : owner
      ? [{ name: owner, office, strength: strengthFromHistory(record.totalInteractions || 0, days), role: 'Owner' }]
      : []
  const strength = connections.reduce((max, c) => (c.strength > max ? c.strength : max), 0 as RelationshipStrength)
  const keyContact = isKeyContact(contactLevel)
  const limit = keyContact ? OVERDUE_DAYS.key : OVERDUE_DAYS.other
  return {
    relType,
    typeGroup: typeGroupOf(relType),
    contactLevel,
    keyContact,
    strength,
    stance: (record.stance as Stance) || 'unknown',
    focusAreas: record.focusAreas || [],
    office,
    connections,
    daysSinceContact: days,
    overdue: days === null ? strength > 0 : days > limit,
  }
}

/** The record with its relationship fields merged in, as the list API returns it. */
export function withRelationshipFields<T extends RelationshipSource>(record: T): T & RelationshipFields {
  return { ...record, ...relationshipFields(record) }
}
