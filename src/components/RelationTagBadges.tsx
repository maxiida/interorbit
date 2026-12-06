'use client';

import { DEFAULT_CHIP_COLOR } from '@/lib/tagColors';

type RelationTag = string | { id?: number; name?: string } | null | undefined;

function normalizeTags(tags: RelationTag[] | null | undefined) {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((tag) => (typeof tag === 'string' ? tag : tag?.name || ''))
    .filter(Boolean);
}

export default function RelationTagBadges({
  tags,
  max = 3,
  empty = '-',
}: {
  tags: RelationTag[] | null | undefined;
  max?: number;
  empty?: string;
}) {
  const names = normalizeTags(tags);
  if (names.length === 0) {
    return <span style={{ color: 'var(--text-secondary)' }}>{empty}</span>;
  }

  const visible = names.slice(0, max);
  const rest = names.length - visible.length;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, justifyContent: 'center' }}>
      {visible.map((name) => (
        <span
          key={name}
          className="table-tag"
          title={name}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            maxWidth: 86,
            height: 24,
            boxSizing: 'border-box',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            background: DEFAULT_CHIP_COLOR.bg,
            color: DEFAULT_CHIP_COLOR.text,
            border: `1px solid ${DEFAULT_CHIP_COLOR.border}`,
            borderRadius: 999,
            padding: '0 9px',
            fontSize: 12,
            fontWeight: 500,
          }}
        >
          {name}
        </span>
      ))}
      {rest > 0 && (
        <span
          className="table-tag"
          title={names.slice(max).join('、')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            height: 24,
            boxSizing: 'border-box',
            background: 'var(--surface-2)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--border-default)',
            borderRadius: 999,
            padding: '0 8px',
            fontSize: 12,
            fontWeight: 500,
          }}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}
