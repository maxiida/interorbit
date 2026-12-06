'use client';

import { useState, useEffect, type CSSProperties } from 'react';
import { useAuth } from './AuthProvider';
import DropdownSelect from './DropdownSelect';
import {
  REGION_OPTIONS,
  PRIORITY_OPTIONS,
  isHqRegion,
} from '@/lib/constants';
import { Warning } from '@phosphor-icons/react';
import EmployeeMultiSelect, { parseMdmList, serializeMdmList } from './EmployeeMultiSelect';
import type { MdmMemberResult } from './MemberSearchDropdown';
const AlertTriangle = Warning;

interface FormData {
  stakeholderType: string;
  adminLevel: string;
  targetCategoryList: string;
  city: string;
  region: string;
  orgName: string;
  department: string;
  contactTitle: string;
  contactName: string;
  contactInfo: string;
  priority: string;
  maintainer: string;
  filler: string;
  ownerOrgId: number | null;
  remark: string;
  latestInteractionDate: string;
  latestInteractionRecord: string;
  latestInteractionFeedback: string;
  latestInteractionType: string;
  tagIds: number[];
}

interface RecordFormProps {
  initialData?: any;
  onSubmit: (data: FormData) => Promise<void>;
  submitLabel: string;
}

function normalizeInitialTagIds(tags: any[] | undefined, allTags: any[] = []) {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((tag) => {
      if (typeof tag === 'number') return tag;
      if (typeof tag === 'string') return allTags.find((item) => item.name === tag)?.id;
      return tag?.id ?? allTags.find((item) => item.name === tag?.name)?.id;
    })
    .filter((id): id is number => typeof id === 'number' && Number.isFinite(id));
}

// Required fields (filler and remark are optional)
const REQUIRED_FIELDS: (keyof FormData)[] = [
  'targetCategoryList', 'city',
  'orgName', 'department', 'contactTitle', 'contactName', 'contactInfo',
  'priority', 'maintainer', 'ownerOrgId',
];

// HQ relationships are maintained separately by each region and may be incomplete; keep only the three fields that make the record "findable and owned".
const HQ_REQUIRED_FIELDS: (keyof FormData)[] = ['orgName', 'contactName', 'maintainer'];

const REQUIRED_LABELS: Record<string, string> = {
  targetCategoryList: 'Segment',
  city: 'City', orgName: 'Organization', department: 'Department',
  contactTitle: 'Contact Title', contactName: 'Name', contactInfo: 'Contact Info',
  priority: 'Priority', maintainer: 'Owner', ownerOrgId: 'Owner Team',
};

const emptyForm: FormData = {
  stakeholderType: '', adminLevel: '', targetCategoryList: '', city: '', region: '',
  orgName: '', department: '', contactTitle: '', contactName: '', contactInfo: '',
  priority: '', maintainer: '', filler: '', ownerOrgId: null, remark: '',
  latestInteractionDate: '', latestInteractionRecord: '', latestInteractionFeedback: '',
  latestInteractionType: 'Call', tagIds: [],
};

// ── Subcomponents ──────────────────────────────────────────────────────────────────
function FieldLabel({ label, required }: { label: string; required?: boolean }) {
  return (
    <label className="form-label">
      {label}
      {required && <span style={{ color: 'var(--error)', marginLeft: 2 }}>*</span>}
    </label>
  );
}

function SelectField({
  label, value, options, onChange, required, error,
}: {
  label: string; value: string; options: string[];
  onChange: (v: string) => void; required?: boolean; error?: boolean;
}) {
  return (
    <div className="form-group">
      <FieldLabel label={label} required={required} />
      <DropdownSelect
        value={value}
        onChange={onChange}
        options={[{ value: '', label: 'Select' }, ...options.map((o) => ({ value: o, label: o }))]}
        invalid={error}
        ariaLabel={label}
      />
      {error && <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 2 }}>Please select {label}</div>}
    </div>
  );
}

function TextField({
  label, value, onChange, placeholder, disabled, inputStyle, required, error,
}: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; disabled?: boolean; inputStyle?: CSSProperties;
  required?: boolean; error?: boolean;
}) {
  return (
    <div className="form-group">
      <FieldLabel label={label} required={required} />
      <input
        type="text"
        className="form-input"
        value={value}
        disabled={disabled}
        style={{ ...inputStyle, ...(error ? { borderColor: 'var(--error)' } : {}) }}
        placeholder={placeholder || `Enter ${label}`}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 2 }}>Please fill in {label}</div>}
    </div>
  );
}

// ── Main component ──────────────────────────────────────────────────────────────────
export default function RecordForm({ initialData, onSubmit, submitLabel }: RecordFormProps) {
  const { user } = useAuth();
  const [form, setForm] = useState<FormData>(() => {
    if (initialData) {
      return {
        ...emptyForm,
        ...initialData,
        ownerOrgId: initialData.ownerOrgId ?? null,
        tagIds: normalizeInitialTagIds(initialData.tags),
        latestInteractionType: 'Call',
      };
    }
    return {
      ...emptyForm,
      filler: user?.displayName || '',
      region: user?.region || '',
      ownerOrgId: user?.role === 'LOCAL' ? (user?.currentOrgId ?? null) : null,
    };
  });
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Set<string>>(new Set());
  const [targets, setTargets] = useState<any[]>([]);
  const [allTags, setAllTags] = useState<any[]>([]);
  const [orgOptions, setOrgOptions] = useState<{ id: number; orgName: string }[]>([]);
  // MDM employee picker lists: ID columns hold codes, Name columns hold display names.
  // Prefer resolved names from the API (maintainerNames); fall back to the legacy stored field (maintainerName)
  const [maintainerList, setMaintainerList] = useState<MdmMemberResult[]>(() =>
    parseMdmList(
      initialData?.maintainer || '',
      (initialData as any)?.maintainerNames || '',
    ),
  );
  const [fillerList, setFillerList] = useState<MdmMemberResult[]>(() =>
    parseMdmList(
      initialData?.filler || '',
      (initialData as any)?.fillerNames || '',
    ),
  );

  // Sync lists → form strings
  useEffect(() => {
    const s = serializeMdmList(maintainerList);
    setForm((cur) => cur.maintainer === s ? cur : { ...cur, maintainer: s });
    if (maintainerList.length > 0) setErrors((e) => { const n = new Set(e); n.delete('maintainer'); return n; });
  }, [maintainerList]);

  useEffect(() => {
    const s = serializeMdmList(fillerList);
    setForm((cur) => cur.filler === s ? cur : { ...cur, filler: s });
  }, [fillerList]);


  useEffect(() => {
    fetch('/api/targets').then(r => r.json()).then(setTargets).catch(() => {});
    fetch('/api/tags').then(r => r.json()).then(setAllTags).catch(() => {});
  }, []);

  // When the region changes, fetch that region's local offices again
  useEffect(() => {
    if (!form.region) { setOrgOptions([]); return; }
    fetch(`/api/org-dict?region=${encodeURIComponent(form.region)}`)
      .then(r => r.json())
      .then((items: any[]) => setOrgOptions(items.map(o => ({ id: o.id, orgName: o.orgName }))))
      .catch(() => setOrgOptions([]));
  }, [form.region]);

  useEffect(() => {
    if (!initialData || allTags.length === 0) return;
    const tagIds = normalizeInitialTagIds(initialData.tags, allTags);
    setForm((current) => {
      if (current.tagIds.length === tagIds.length && current.tagIds.every((id) => tagIds.includes(id))) {
        return current;
      }
      return { ...current, tagIds };
    });
  }, [allTags, initialData]);

  const set = (field: keyof FormData, value: any) => {
    setForm((prev) => {
      // When the region changes, reset the owner org for non-LOCAL users
      if (field === 'region' && prev.region !== value && user?.role !== 'LOCAL') {
        return { ...prev, region: value, ownerOrgId: null };
      }
      return { ...prev, [field]: value };
    });
    if (errors.has(field as string)) {
      setErrors((prev) => { const n = new Set(prev); n.delete(field as string); return n; });
    }
  };

  const toggleTag = (tagId: number) => {
    setForm((prev) => ({
      ...prev,
      tagIds: prev.tagIds.includes(tagId)
        ? prev.tagIds.filter((id) => id !== tagId)
        : [...prev.tagIds, tagId],
    }));
  };

  // HQ relationships relax required fields: only check HQ_REQUIRED_FIELDS, and hide the asterisks too
  const requiredFields = isHqRegion(form.region) ? HQ_REQUIRED_FIELDS : REQUIRED_FIELDS;
  const isRequired = (field: keyof FormData) => requiredFields.includes(field);

  const validate = (): boolean => {
    const newErrors = new Set<string>();

    // Required field check
    for (const field of requiredFields) {
      if (!form[field] || String(form[field]).trim() === '') {
        newErrors.add(field as string);
      }
    }

    setErrors(newErrors);
    return newErrors.size === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) {
      // Scroll to the first error
      const firstError = document.querySelector('[data-field-error]') as HTMLElement;
      firstError?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSubmitting(true);
    try { await onSubmit(form); } finally { setSubmitting(false); }
  };

  const targetOptions = targets.map((t: any) => t.name);

  return (
    <form onSubmit={handleSubmit} noValidate>
      {/* A. Basics */}
      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-section-title">
          Classification Basics
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0 20px' }}>
          {/* Key categories: a select if there is a dictionary, otherwise text */}
          <div className="form-group" data-field-error={errors.has('targetCategoryList') ? true : undefined}>
            <FieldLabel label="Segment" required={isRequired('targetCategoryList')} />
            {targetOptions.length > 0 ? (
              <DropdownSelect
                value={form.targetCategoryList}
                onChange={(value) => set('targetCategoryList', value)}
                options={[{ value: '', label: 'Select' }, ...targetOptions.map((o) => ({ value: o, label: o }))]}
                invalid={errors.has('targetCategoryList')}
                ariaLabel="Segment"
              />
            ) : (
              <input type="text" className="form-input" value={form.targetCategoryList}
                placeholder="Enter a segment"
                onChange={(e) => set('targetCategoryList', e.target.value)}
                style={errors.has('targetCategoryList') ? { borderColor: 'var(--error)' } : undefined} />
            )}
            {errors.has('targetCategoryList') && <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 2 }}>Select a segment</div>}
          </div>

          <TextField label="City" value={form.city} onChange={(v) => set('city', v)}
            required={isRequired('city')} error={errors.has('city')} />

          {user?.role === 'HQ' ? (
            <SelectField label="Region" value={form.region} options={REGION_OPTIONS}
              onChange={(v) => set('region', v)} />
          ) : (
            <TextField label="Region" value={user?.region || ''} disabled
              inputStyle={{ background: 'var(--surface-3)', color: 'var(--text-secondary)' }} onChange={() => {}} />
          )}
        </div>
      </div>

      {/* B. Organization and contact */}
      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-section-title">
          Contact Basics
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0 20px' }}>
          <TextField label="Organization" value={form.orgName} onChange={(v) => set('orgName', v)} required={isRequired('orgName')} error={errors.has('orgName')} />
          <TextField label="Department" value={form.department} onChange={(v) => set('department', v)} required={isRequired('department')} error={errors.has('department')} />
          <TextField label="Contact Title" value={form.contactTitle} onChange={(v) => set('contactTitle', v)} required={isRequired('contactTitle')} error={errors.has('contactTitle')} />
          <TextField label="Name" value={form.contactName} onChange={(v) => set('contactName', v)} required={isRequired('contactName')} error={errors.has('contactName')} />
          <TextField label="Phone or messaging" value={form.contactInfo} onChange={(v) => set('contactInfo', v)} required={isRequired('contactInfo')} error={errors.has('contactInfo')} />
        </div>
      </div>

      {/* C. Ownership */}
      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-section-title">
          Ownership
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0 20px' }}>
          <SelectField label="Priority" value={form.priority} options={PRIORITY_OPTIONS}
            onChange={(v) => set('priority', v)} required={isRequired('priority')} error={errors.has('priority')} />
          <EmployeeMultiSelect
            label="Owner"
            required={isRequired('maintainer')}
            error={errors.has('maintainer')}
            disabled={submitting}
            value={maintainerList}
            onChange={setMaintainerList}
          />
          <EmployeeMultiSelect
            label="Filler (optional)"
            disabled={submitting}
            value={fillerList}
            onChange={setFillerList}
          />
          {user?.role === 'LOCAL' ? (
            <div className="form-group">
              <FieldLabel label="Owner Team" required={isRequired('ownerOrgId')} />
              <input
                type="text"
                className="form-input"
                value={orgOptions.find(o => o.id === form.ownerOrgId)?.orgName || (form.ownerOrgId ? String(form.ownerOrgId) : '(same as your office)')}
                disabled
                style={{ background: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                onChange={() => {}}
              />
            </div>
          ) : (
            <div className="form-group" data-field-error={errors.has('ownerOrgId') ? true : undefined}>
              <FieldLabel label="Owner Team" required={isRequired('ownerOrgId')} />
              <DropdownSelect
                value={form.ownerOrgId != null ? String(form.ownerOrgId) : ''}
                onChange={(v) => set('ownerOrgId', v ? Number(v) : null)}
                options={[
                  { value: '', label: form.region ? 'Select' : 'Select a region first' },
                  ...orgOptions.map(o => ({ value: String(o.id), label: o.orgName })),
                ]}
                invalid={errors.has('ownerOrgId')}
                ariaLabel="Owner Team"
              />
              {errors.has('ownerOrgId') && <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 2 }}>Select the relationship owner org</div>}
            </div>
          )}
          <TextField
            label="Notes"
            value={form.remark}
            onChange={(v) => set('remark', v)}
          />
        </div>
        <div className="form-group" style={{ marginTop: 8 }}>
          <label className="form-label">Tags</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {allTags.map((tag: any) => {
              const selected = form.tagIds.includes(tag.id);
              return (
                <button key={tag.id} type="button" onClick={() => toggleTag(tag.id)}
                  className={`form-tag-btn ${selected ? 'form-tag-btn--active' : ''}`}>
                  {tag.name}
                </button>
              );
            })}
            {allTags.length === 0 && <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>No tags yet</span>}
          </div>
        </div>
      </div>

      {/* Required hint */}
      {errors.size > 0 && (
        <div style={{ padding: '10px 14px', background: 'var(--error-soft)', border: '1px solid rgba(239, 68, 68, 0.28)', borderRadius: 10, marginBottom: 16, fontSize: 13, color: 'var(--error)' }}>
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            Fill in all required fields (marked *): {Array.from(errors).map((k) => REQUIRED_LABELS[k] || k).join(', ')}
          </span>
        </div>
      )}

      <div style={{ display: 'flex', gap: 12 }}>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Submitting...' : submitLabel}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => window.history.back()}>Cancel</button>
      </div>
    </form>
  );
}
