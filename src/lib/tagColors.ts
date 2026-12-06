export interface ChipColor {
  text: string;
  bg: string;
  border: string;
}

export const COOL_TAG_PALETTE: ChipColor[] = [
  { text: '#60a5fa', bg: 'rgba(59,130,246,0.14)', border: 'rgba(59,130,246,0.28)' },
  { text: '#a78bfa', bg: 'rgba(139,92,246,0.14)', border: 'rgba(139,92,246,0.28)' },
  { text: '#818cf8', bg: 'rgba(99,102,241,0.14)', border: 'rgba(99,102,241,0.28)' },
  { text: '#94a3b8', bg: 'rgba(100,116,139,0.14)', border: 'rgba(100,116,139,0.26)' },
];

export const RELATION_TYPE_CHIP_COLORS: Record<string, ChipColor> = {
  'Government Agencies': COOL_TAG_PALETTE[0],
  'Media & KOLs': COOL_TAG_PALETTE[1],
  'Associations & Experts': COOL_TAG_PALETTE[2],
  'Other': COOL_TAG_PALETTE[3],
};

export const DEFAULT_CHIP_COLOR = COOL_TAG_PALETTE[3];

export function getRelationTypeChipColor(relationType?: string | null): ChipColor {
  return relationType ? RELATION_TYPE_CHIP_COLORS[relationType] || DEFAULT_CHIP_COLOR : DEFAULT_CHIP_COLOR;
}

export function getRelationTypeTextColor(relationType?: string | null) {
  return getRelationTypeChipColor(relationType).text;
}
