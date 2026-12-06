type RecordListDisplayInput = {
  city?: string | null;
  orgName?: string | null;
  department?: string | null;
  contactTitle?: string | null;
};

type RecordListDisplay = {
  city: string;
  orgName: string;
  contactTitle: string;
  organizationMetaText: string;
  organizationParts: string[];
  organizationText: string;
};

const compact = (value?: string | null) => String(value || '').trim().replace(/\s+/g, ' ');
const compactDisplayValue = (value?: string | null) => {
  const text = compact(value);
  if (!text || text === '/') return '';
  return text.replace(/^\/+\s*/, '').replace(/\s*\/+$/, '').trim();
};

export function formatRecordListCity(city?: string | null) {
  return compactDisplayValue(city);
}

export function formatRecordListDisplay(record: RecordListDisplayInput): RecordListDisplay {
  const city = formatRecordListCity(record.city);
  const orgName = compactDisplayValue(record.orgName);
  const department = compactDisplayValue(record.department);
  const contactTitle = compactDisplayValue(record.contactTitle);
  const organizationParts = [orgName, department, contactTitle].filter(Boolean);
  const organizationMetaText = [department, contactTitle].filter(Boolean).join(' / ');

  return {
    city,
    orgName,
    contactTitle,
    organizationMetaText,
    organizationParts,
    organizationText: organizationParts.join(' '),
  };
}
