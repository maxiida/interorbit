import { COOL_TAG_PALETTE } from '@/lib/tagColors';

const PALETTE = COOL_TAG_PALETTE;

const INVALID_LABELS = new Set(['Owner Inactive', 'Owner Changed', 'Left Company', '']);

function hashColor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 100003;
  return PALETTE[h % PALETTE.length];
}

interface Props {
  value?: string | null;
  fontSize?: number;
  vertical?: boolean;
}

export default function MaintainerOrgTags({ value, fontSize = 12, vertical = false }: Props) {
  const allOrgs = (value || '').split(',').map(s => s.trim()).filter(label => !INVALID_LABELS.has(label) && label !== '');
  const orgs = vertical ? allOrgs : Array.from(new Set(allOrgs));
  if (orgs.length === 0) return <span style={{ color: 'var(--text-secondary)' }}>-</span>;
  return (
    <div style={{ display: vertical ? 'flex' : 'block', flexDirection: 'column', gap: vertical ? 4 : 0 }}>
      {orgs.map((org, index) => {
        const c = vertical ? PALETTE[index % PALETTE.length] : hashColor(org);
        return (
          <span key={`${org}-${index}`} style={{
            display: vertical ? 'inline-flex' : 'inline-block',
            alignItems: 'center',
            padding: '0 12px',
            height: 26,
            boxSizing: 'border-box',
            margin: vertical ? 0 : '1px 3px 1px 0',
            borderRadius: 999,
            fontSize,
            whiteSpace: 'nowrap',
            color: c.text,
            background: c.bg,
            border: `1px solid ${c.border}`,
            alignSelf: vertical ? 'flex-start' : 'auto',
          }}>{org}</span>
        );
      })}
    </div>
  );
}
