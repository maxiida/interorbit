import { formatLocalDate } from '@/lib/appTime';

type InteractionAuditValue = {
  label: string;
  old: string;
  new: string;
};

type InteractionAuditChanges = Record<string, InteractionAuditValue>;

type InteractionAuditSource = {
  date?: string | null;
  dateDt?: Date | string | null;
  type?: string | null;
  content?: string | null;
  feedback?: string | null;
};

const INTERACTION_FIELD_LABELS = {
  date: 'Activity Date',
  type: 'Activity Type',
  content: 'Activity Content',
  feedback: 'Activity Feedback',
} as const;

const INTERACTION_FIELDS = Object.keys(INTERACTION_FIELD_LABELS) as Array<keyof typeof INTERACTION_FIELD_LABELS>;

function readableValue(field: keyof typeof INTERACTION_FIELD_LABELS, value: unknown): string {
  if (value === undefined || value === null) return '';
  if (field === 'date') {
    if (value instanceof Date) return formatLocalDate(value);
    return String(value);
  }
  return String(value);
}

function valueForField(source: InteractionAuditSource, field: keyof typeof INTERACTION_FIELD_LABELS): unknown {
  if (field === 'date') return source.date ?? source.dateDt ?? '';
  return source[field];
}

export function buildInteractionCreateChanges(source: InteractionAuditSource): InteractionAuditChanges {
  const changes: InteractionAuditChanges = {};
  for (const field of INTERACTION_FIELDS) {
    const value = valueForField(source, field);
    if (value === undefined) continue;
    changes[field] = {
      label: INTERACTION_FIELD_LABELS[field],
      old: '',
      new: readableValue(field, value),
    };
  }
  return changes;
}

export function buildInteractionUpdateChanges(
  oldSource: InteractionAuditSource,
  newSource: InteractionAuditSource,
): InteractionAuditChanges {
  const changes: InteractionAuditChanges = {};
  for (const field of INTERACTION_FIELDS) {
    const newValue = valueForField(newSource, field);
    if (newValue === undefined) continue;

    const oldValue = valueForField(oldSource, field);
    const oldReadable = readableValue(field, oldValue);
    const newReadable = readableValue(field, newValue);
    if (oldReadable === newReadable) continue;

    changes[field] = {
      label: INTERACTION_FIELD_LABELS[field],
      old: oldReadable,
      new: newReadable,
    };
  }
  return changes;
}

export function buildInteractionDeleteChanges(source: InteractionAuditSource): InteractionAuditChanges {
  const changes: InteractionAuditChanges = {};
  for (const field of INTERACTION_FIELDS) {
    const value = valueForField(source, field);
    if (value === undefined) continue;
    changes[field] = {
      label: INTERACTION_FIELD_LABELS[field],
      old: readableValue(field, value),
      new: '',
    };
  }
  return changes;
}

export function parseInteractionAuditChanges(value?: string | null): InteractionAuditChanges {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as InteractionAuditChanges
      : {};
  } catch {
    return {};
  }
}
