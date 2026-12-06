'use client';

import { CONTACT_LEVELS, FOCUS_AREAS, OTHER_TYPE, RELATIONSHIP_STRENGTHS, RELATIONSHIP_TYPES, STANCES, TYPE_GROUPS, legacyLevel, legacyType } from '@/lib/relationshipModel';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Warning, CheckCircle, X } from '@phosphor-icons/react';
import { useAuth } from '@/components/AuthProvider';
import DropdownSelect from '@/components/DropdownSelect';
import { REGION_OPTIONS, isHqRegion } from '@/lib/constants';
import type { AiClassifyResponse } from '@/lib/ai/types';
import { isRegionRole } from '@/lib/userRole';
import EmployeeMultiSelect, { serializeMdmList } from '@/components/EmployeeMultiSelect';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import { usePresence } from '@/hooks/usePresence';
import { classifyPerson, detectPeople, type ParsedPerson } from '@/lib/relationshipParse';

const PASTE_SAMPLES: Record<string, string> = {
  'Email signatures': `Daniel Reyes\nDeputy Director, Bureau of Engineering\nCity of Los Angeles\nLos Angeles, CA\ndaniel.reyes@lacity.org | (213) 555-0142\n\nJordan Lee\nTechnology Reporter\nLos Angeles Times\njordan.lee@latimes.com`,
  'Meeting notes': `Coffee with Dr. Amanda Cho, Associate Dean at UCLA Samueli School of Engineering, about a data center technician program and STEM internships. She suggested we also meet Victor Hale, Business Manager at IBEW Local 18, about apprenticeship slots for the Vernon site.`,
  'Spreadsheet rows': `Name\tTitle\tOrganization\tCity\tEmail\nGrace Liu\tCommissioner\tCalifornia Energy Commission\tSacramento\tgrace.liu@energy.ca.gov\nMark Otero\tVP, Government Affairs\tSouthern California Edison\tRosemead\tmark.otero@sce.com`,
};
const PERSON_TYPES = ['Federal', 'Congress', 'Regulator', 'State Gov', 'Local Gov', 'Media', 'Association', 'Partner', 'Utility', 'Academia', 'NGO', 'Labor'];


const CheckCircle2 = CheckCircle;
const AlertTriangle = Warning;

interface CreateRecordModalProps {
  open: boolean;
  targets: Array<{ id: number; name: string }>;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
  onToast: (toast: { message: string; type: 'success' | 'error' }) => void;
}

interface CreateRecordFormData {
  city: string;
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
  stakeholderType: string;
  targetCategoryList: string;
  adminLevel: string;
  titleLevel: string;
  region: string;
  relType: string;
  contactLevel: string;
  stance: string;
  myStrength: string;
  focusAreas: string;
}

const MANUAL_REQUIRED_FIELDS: Array<keyof CreateRecordFormData> = [
  'city',
  'orgName',
  'department',
  'contactTitle',
  'contactName',
  'contactInfo',
  'maintainer',
  'region',
];

// HQ relationships are maintained separately by each region and may be incomplete; keep only the three fields that make the record "findable and owned":
// Organization, Name and Owner (/records/hq decides visibility by owner/filler).
const HQ_REQUIRED_FIELDS: Array<keyof CreateRecordFormData> = [
  'orgName',
  'contactName',
  'maintainer',
  'region',
];

function requiredFieldsFor(region: string): Array<keyof CreateRecordFormData> {
  return isHqRegion(region) ? HQ_REQUIRED_FIELDS : MANUAL_REQUIRED_FIELDS;
}

const FIELD_LABELS: Record<keyof CreateRecordFormData, string> = {
  city: 'City',
  orgName: 'Organization',
  department: 'Department',
  contactTitle: 'Contact Title',
  contactName: 'Name',
  contactInfo: 'Contact Info',
  priority: 'Priority',
  maintainer: 'Owner',
  filler: 'Filler',
  ownerOrgId: 'Office',
  remark: 'Notes',
  stakeholderType: 'Stakeholder Type',
  targetCategoryList: 'Segment',
  adminLevel: 'Government Level',
  titleLevel: 'Seniority',
  region: 'Region',
  relType: 'Type',
  contactLevel: 'Level',
  stance: 'Stance',
  myStrength: 'Your relationship',
  focusAreas: 'Focus areas',
};

const AI_DEPENDENCY_FIELDS = new Set<keyof CreateRecordFormData>([
  'city',
  'orgName',
  'department',
  'contactTitle',
  'contactName',
  'contactInfo',
]);

const EMPTY_AI_FIELDS = {
  stakeholderType: '',
  targetCategoryList: '',
  adminLevel: '',
  titleLevel: '',
  relType: '',
  contactLevel: '',
};

function buildInitialForm(user?: { displayName?: string; localOffice?: string; region?: string; effectiveRegion?: string; role?: string; currentOrgId?: number | null } | null): CreateRecordFormData {
  // REGION and LOCAL users have a fixed region; pre-populate so org dropdown loads on open
  const initialRegion = (isRegionRole(user?.role) || user?.role === 'LOCAL') ? (user?.effectiveRegion || user?.region || '') : '';
  return {
    city: '',
    orgName: '',
    department: '',
    contactTitle: '',
    contactName: '',
    contactInfo: '',
    priority: '',
    maintainer: '',
    filler: user?.displayName || '',
    ownerOrgId: user?.role === 'LOCAL' ? (user?.currentOrgId ?? null) : null,
    remark: '',
    region: initialRegion,
    stance: 'unknown',
    myStrength: '',
    focusAreas: '',
    ...EMPTY_AI_FIELDS,
  };
}

function FieldLabel({ label, required = false }: { label: string; required?: boolean }) {
  return (
    <label className="form-label">
      {label}
      {required && <span style={{ color: 'var(--error)', marginLeft: 2 }}>*</span>}
    </label>
  );
}

function InputField({
  label,
  value,
  onChange,
  placeholder,
  required = false,
  error = false,
  disabled = false,
  readOnly = false,
  inputStyle,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  inputStyle?: CSSProperties;
}) {
  return (
    <div className="form-group">
      <FieldLabel label={label} required={required} />
      <input
        type="text"
        className="form-input"
        value={value}
        placeholder={placeholder || `Enter ${label}`}
        readOnly={readOnly}
        disabled={disabled}
        onChange={(event) => onChange?.(event.target.value)}
        style={{
          ...inputStyle,
          ...(error ? { borderColor: 'var(--error)' } : {}),
        }}
      />
      {error && <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 4 }}>Please fill in {label}</div>}
    </div>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
  required = false,
  error = false,
  disabled = false,
}: {
  label: string;
  value: string;
  options: string[];
  onChange?: (value: string) => void;
  required?: boolean;
  error?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="form-group">
      <FieldLabel label={label} required={required} />
      <DropdownSelect
        value={value}
        disabled={disabled}
        onChange={(nextValue) => onChange?.(nextValue)}
        options={[{ value: '', label: 'Select' }, ...options.map((option) => ({ value: option, label: option }))]}
        invalid={error}
        ariaLabel={label}
      />
      {error && <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 4 }}>Please fill in {label}</div>}
    </div>
  );
}

export default function CreateRecordModal({
  open,
  targets,
  onClose,
  onCreated,
  onToast,
}: CreateRecordModalProps) {
  const { user } = useAuth();
  const [form, setForm] = useState<CreateRecordFormData>(() => buildInitialForm(user));
  const [errors, setErrors] = useState<Set<string>>(new Set());
  const [classifyState, setClassifyState] = useState<'idle' | 'loading' | 'done'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [mode, setMode] = useState<'paste' | 'form'>('paste');
  const [pasteText, setPasteText] = useState('');
  const [people, setPeople] = useState<ParsedPerson[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [focusTouched, setFocusTouched] = useState(false);
  // MDM employee picker lists — serialised into form.maintainer / form.filler on change
  const [maintainerList, setMaintainerList] = useState<MdmMemberResult[]>([]);
  const [fillerList, setFillerList] = useState<MdmMemberResult[]>([]);
  const [orgOptions, setOrgOptions] = useState<{ id: number; orgName: string }[]>([]);
  const { isPresent, isExiting } = usePresence(open, 200);

  // Each time the modal opens, default the filler to the signed-in user (with employee ID)
  useEffect(() => {
    if (open && user) {
      setFillerList([{
        id: user.id, code: user.id, sapEmployeeNumber: '',
        adDomainAccount: user.username, name: user.displayName,
        companyEmail: '', organization: '', organizationName: '', company: '', companyName: '',
        positionName: '', dutyName: '',
        avatar: '', employeeStatusName: '', leaderName: '',
        mobilePhone: '', imUserId: '', isOrganLeader: false,
      }]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Sync maintainerList → form.maintainer (empty string when empty so validation fails)
  useEffect(() => {
    const serialized = serializeMdmList(maintainerList);
    setForm((cur) => cur.maintainer === serialized ? cur : { ...cur, maintainer: serialized });
    // Clear maintainer error when a person is added
    if (maintainerList.length > 0) setErrors((e) => { const n = new Set(e); n.delete('maintainer'); return n; });
  }, [maintainerList]);

  // Sync fillerList → form.filler
  useEffect(() => {
    const serialized = serializeMdmList(fillerList);
    setForm((cur) => cur.filler === serialized ? cur : { ...cur, filler: serialized });
  }, [fillerList]);

  // AI Once AI classification fills in the region, fetch that region's local offices
  useEffect(() => {
    if (!form.region) { setOrgOptions([]); return; }
    fetch(`/api/org-dict?region=${encodeURIComponent(form.region)}`)
      .then(r => r.json())
      .then((items: any[]) => setOrgOptions(items.map(o => ({ id: o.id, orgName: o.orgName }))))
      .catch(() => setOrgOptions([]));
  }, [form.region]);

  useEffect(() => {
    if (!open) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const requiredFields = useMemo(() => requiredFieldsFor(form.region), [form.region]);
  const isRequired = (field: keyof CreateRecordFormData) => requiredFields.includes(field);

  const hasRequiredInputs = useMemo(
    () => requiredFields.every((field) => String(form[field] || '').trim() !== ''),
    [form, requiredFields],
  );

  const missingLabels = useMemo(
    () =>
      requiredFields.filter((field) => String(form[field] || '').trim() === '')
        .map((field) => FIELD_LABELS[field]),
    [form, requiredFields],
  );

  const resetModal = () => {
    setForm(buildInitialForm(user));
    setMaintainerList([]);
    setFillerList([]);
    setErrors(new Set());
    setClassifyState('idle');
    setSubmitting(false);
    setBanner(null);
    setMode('paste');
    setPasteText('');
    setPeople(null);
    setFocusTouched(false);
  };

  const clearAiResult = () => {
    setForm((current) => ({ ...current, ...EMPTY_AI_FIELDS }));
    setClassifyState('idle');
  };

  const setField = (field: keyof CreateRecordFormData, value: string) => {
    if (classifyState === 'loading' || submitting) return;

    setForm((current) => {
      const next = {
        ...current,
        [field]: value,
        ...(field === 'region' ? { ownerOrgId: null } : {}),
      };

      return AI_DEPENDENCY_FIELDS.has(field)
        ? { ...next, ...EMPTY_AI_FIELDS }
        : next;
    });

    if (AI_DEPENDENCY_FIELDS.has(field) && classifyState !== 'idle') {
      setClassifyState('idle');
      setBanner('Contact details changed; please run AI classification again.');
    } else if (banner) {
      setBanner(null);
    }

    if (errors.has(field)) {
      setErrors((current) => {
        const next = new Set(current);
        next.delete(field);
        return next;
      });
    }
  };

  // Choices that do not feed the AI classification, so changing them keeps its result
  const pick = (field: 'relType' | 'contactLevel' | 'stance' | 'myStrength' | 'focusAreas', value: string) =>
    setForm((current) => ({ ...current, [field]: value }));

  const validateManualFields = () => {
    const nextErrors = new Set<string>();

    for (const field of requiredFieldsFor(form.region)) {
      if (String(form[field] || '').trim() === '') {
        nextErrors.add(field);
      }
    }

    setErrors(nextErrors);

    if (nextErrors.size > 0) {
      setBanner(`Fill in the required fields first: ${Array.from(nextErrors).map((field) => FIELD_LABELS[field as keyof CreateRecordFormData]).join(', ')}`);
      return false;
    }

    return true;
  };

  const handleClassify = async (auto = false) => {
    if (!validateManualFields()) return;

    setBanner(null);
    setClassifyState('loading');
    if (!auto) requestAnimationFrame(() => document.querySelector('.create-record-section--ai')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));

    try {
      const response = await fetch('/api/ai/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: form.city,
          orgName: form.orgName,
          department: form.department,
          contactTitle: form.contactTitle,
          contactName: form.contactName,
          contactInfo: form.contactInfo,
          remark: form.remark,
        }),
      });

      const payload = (await response.json().catch(() => null)) as AiClassifyResponse | { error?: string } | null;

      if (!response.ok || !payload || !('success' in payload) || !payload.success) {
        const reason = (payload && 'error' in payload && payload.error) || `Server returned ${response.status}`;
        console.error('[classify] request failed', response.status, payload);
        throw new Error(reason);
      }

      const { region: _z, ...aiFields } = payload.data;
      setForm((current) => ({
        ...current,
        ...aiFields,
        relType: legacyType({ ...aiFields, orgName: current.orgName }),
        contactLevel: legacyLevel({ ...aiFields, contactTitle: current.contactTitle }),
        focusAreas: focusTouched ? current.focusAreas
          : classifyPerson({ name: current.contactName, title: current.contactTitle, org: current.orgName, dept: current.department, city: current.city }).focus.join(','),
      }));
      setClassifyState('done');
      setBanner(
        payload.meta.requiresManualReview
          ? `AI classification done; needs review. ${payload.meta.warnings[0] || 'Not enough info to classify, or the business rule is unclear'}`
          : payload.meta.warnings.length > 0
          ? `AI classification done: ${payload.meta.warnings[0]}`
          : 'AI classification done. If the result looks wrong, submit a change request.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI classification failed. Please try again';
      console.error('[classify] caught error', err);
      clearAiResult();
      setBanner(`AI classification failed: ${msg}`);
    }
  };

  const handleSubmit = async () => {
    if (!validateManualFields()) return;

    if (classifyState !== 'done') {
      setBanner('Run AI classification before adding.');
      return;
    }

    if (!form.ownerOrgId) {
      setErrors((e) => { const n = new Set(e); n.add('ownerOrgId'); return n; });
      setBanner('Select the office that holds this relationship');
      return;
    }

    setSubmitting(true);
    setBanner(null);

    try {
      const response = await fetch('/api/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || 'Couldn’t add. Try again.');
      }

      await onCreated();
      onToast({ message: 'Relationship added', type: 'success' });
      resetModal();
      onClose();
    } catch (error: any) {
      onToast({ message: error?.message || 'Couldn’t add. Try again.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  // Fill in: the AI reads the fields as they are typed and classifies by itself once the required ones are in
  useEffect(() => {
    if (!open || mode !== 'form' || classifyState !== 'idle' || submitting || !hasRequiredInputs) return;
    const timer = window.setTimeout(() => { void handleClassify(true); }, 900);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, classifyState, submitting, hasRequiredInputs, form.city, form.orgName, form.department, form.contactTitle, form.contactName, form.contactInfo]);

  const handleDetect = () => {
    setDetecting(true);
    setBanner(null);
    window.setTimeout(() => {
      setPeople(detectPeople(pasteText));
      setDetecting(false);
    }, 700);
  };

  const patchPerson = (id: number, patch: Partial<ParsedPerson>, reclassify = false) =>
    setPeople((list) => (list || []).map((p) => {
      if (p.id !== id) return p;
      const next = { ...p, ...patch };
      return reclassify ? { ...classifyPerson({ ...next, focus: undefined } as any), id: next.id, on: next.on, open: next.open } as ParsedPerson : next;
    }));

  const personMissing = (p: ParsedPerson) => {
    if (isHqRegion(form.region)) return !p.name || !p.org;
    return !p.name || !p.org || !p.title || !p.city || !p.dept || !(p.email || p.phone);
  };

  const handleAddPeople = async () => {
    const chosen = (people || []).filter((p) => p.on);
    if (!chosen.length) return;
    if (!maintainerList.length || !form.region) {
      setErrors(new Set([!maintainerList.length ? 'maintainer' : '', !form.region ? 'region' : ''].filter(Boolean)));
      setBanner('Choose the owner and region first');
      return;
    }
    if (!form.ownerOrgId) {
      setErrors(new Set(['ownerOrgId']));
      setBanner('Select the office that holds these relationships');
      return;
    }
    const incomplete = chosen.filter(personMissing);
    if (incomplete.length) {
      setPeople((list) => (list || []).map((p) => (incomplete.some((i) => i.id === p.id) ? { ...p, open: true } : p)));
      setBanner(`Complete the details for ${incomplete.map((p) => p.name || 'unnamed').join(', ')}`);
      return;
    }
    setSubmitting(true);
    setBanner(null);
    let added = 0;
    try {
      for (const p of chosen) {
        const response = await fetch('/api/records', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...form,
            contactName: p.name,
            contactTitle: p.title,
            orgName: p.org,
            department: p.dept,
            city: p.city,
            contactInfo: [p.email, p.phone].filter(Boolean).join(' / '),
            relType: p.type,
            contactLevel: p.level,
            focusAreas: p.focus.join(','),
          }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(`${p.name}: ${payload?.error || 'Couldn’t add'}`);
        added += 1;
        setPeople((list) => (list || []).filter((x) => x.id !== p.id));
      }
      await onCreated();
      onToast({ message: `${added} ${added === 1 ? 'relationship' : 'relationships'} added`, type: 'success' });
      resetModal();
      onClose();
    } catch (error: any) {
      if (added) await onCreated();
      onToast({ message: error?.message || 'Couldn’t add. Try again.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  if (!isPresent) return null;

  const readOnlyStyle: CSSProperties = {
    background: 'var(--modal-surface-2)',
    color: 'var(--text-secondary)',
    cursor: 'default',
  };
  const isSuccessBanner = classifyState === 'done' && Boolean(banner);

  return (
    <div className={`modal-overlay${isExiting ? ' is-exiting' : ''}`} onClick={onClose}>
      <div
        className={`modal-content create-record-modal create-record-modal--compact${isExiting ? ' is-exiting' : ''}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="create-record-modal__header">
          <div>
            <h2 className="create-record-modal__title">New relationship</h2>
            <p className="create-record-modal__desc">{mode === 'paste' ? 'Paste anything with contact details. AI fills in the fields, the classification and the focus areas.' : 'Type the details. AI classifies as you go.'}</p>
          </div>
          <button
            type="button"
            className="create-record-modal__close"
            onClick={onClose}
            aria-label="Close new relationship"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="sa-mode">
          <div className="an3-seg" role="group" aria-label="Entry mode">
            <button type="button" aria-pressed={mode === 'paste'} onClick={() => setMode('paste')}>Paste</button>
            <button type="button" aria-pressed={mode === 'form'} onClick={() => setMode('form')}>Fill in</button>
          </div>
        </div>

        <div className="create-record-modal__content">
          {mode === 'paste' && (
            <section className="create-record-section">
              {detecting ? (
                <div className="sa-thinking">
                  {['Reading the text', 'Finding people', 'Classifying type, level and focus areas'].map((t, i) => (
                    <div key={t} className="sa-thinking__line" style={{ animationDelay: `${i * 180}ms` }}><i />{t}</div>
                  ))}
                </div>
              ) : people === null ? (
                <div className="sa-paste">
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="Paste email signatures, a business card, meeting notes or rows from a spreadsheet. One or many people."
                  />
                  <div className="sa-paste__hint">
                    Try a sample:
                    {Object.keys(PASTE_SAMPLES).map((k) => (
                      <button key={k} type="button" onClick={() => setPasteText(PASTE_SAMPLES[k])}>{k}</button>
                    ))}
                  </div>
                </div>
              ) : !people.length ? (
                <div className="an2-empty" style={{ padding: '28px 0' }}>No people found in that text. Try one person per paragraph, or switch to Fill in.</div>
              ) : (
                <>
                  <div className="sa-summary">
                    <span>Found <b>{people.length}</b> {people.length === 1 ? 'person' : 'people'} · classified by AI, check and add</span>
                  </div>
                  <div className="sa-cards">
                    {people.map((p) => (
                      <div key={p.id} className={`sa-card${p.on ? '' : ' is-off'}`}>
                        <div className="sa-card__top">
                          <button type="button" className="sa-check" role="checkbox" aria-checked={p.on} aria-label={`Include ${p.name}`} onClick={() => patchPerson(p.id, { on: !p.on })}>✓</button>
                          <div className="sa-who">
                            <b>{p.name}</b>
                            <span>{[p.title, p.dept].filter(Boolean).join(', ') || 'No title found'}{p.org ? ` · ${p.org}` : ''}</span>
                            <em>{[p.city, p.email, p.phone].filter(Boolean).join(' · ') || 'No city or contact info found'}</em>
                          </div>
                          <div className="sa-card__side">
                            <span className="sa-conf">{p.confidence}% sure</span>
                            <button type="button" className="sa-link" onClick={() => patchPerson(p.id, { open: !p.open })}>{p.open ? 'Done' : 'Edit'}</button>
                          </div>
                        </div>
                        <div className="sa-card__ai">
                          <span className="sa-lbl">AI</span>
                          <span className="an3-pill an3-pill--ok">{p.type}</span>
                          <span className="an3-pill">{p.level}</span>
                          <span className="sa-sep" />
                          {p.focus.map((f) => <span key={f} className="an3-pill">{f}</span>)}
                        </div>
                        {p.open && (
                          <div className="sa-edit">
                            <div className="create-record-panel__grid">
                              {([['name', 'Name', false], ['title', 'Title', false], ['org', 'Organization', true], ['dept', 'Department', false], ['city', 'City', false], ['email', 'Contact info', true]] as const).map(([k, label, span]) => (
                                <div key={k} className={`form-group${span ? ' create-record-panel__span-2' : ''}`}>
                                  <label className="form-label">{label}</label>
                                  <input
                                    className="form-input"
                                    value={p[k]}
                                    onChange={(e) => patchPerson(p.id, { [k]: e.target.value } as Partial<ParsedPerson>)}
                                    onBlur={() => patchPerson(p.id, {}, true)}
                                  />
                                </div>
                              ))}
                              <div className="form-group create-record-panel__span-2">
                                <label className="form-label">Type</label>
                                <div className="sa-focus">
                                  {PERSON_TYPES.map((t) => <button key={t} type="button" aria-pressed={p.type === t} onClick={() => patchPerson(p.id, { type: t })}>{t}</button>)}
                                </div>
                              </div>
                              <div className="form-group create-record-panel__span-2">
                                <label className="form-label">Level</label>
                                <div className="sa-focus">
                                  {CONTACT_LEVELS.map((l) => <button key={l.short} type="button" aria-pressed={p.level === l.short} onClick={() => patchPerson(p.id, { level: l.short })}>{l.short}</button>)}
                                </div>
                              </div>
                              <div className="form-group create-record-panel__span-2">
                                <label className="form-label">Focus areas <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}>· picked by AI, tap to change</span></label>
                                <div className="sa-focus">
                                  {FOCUS_AREAS.map((a) => (
                                    <button key={a.short} type="button" title={a.full} aria-pressed={p.focus.includes(a.short)}
                                      onClick={() => patchPerson(p.id, { focus: p.focus.includes(a.short) ? p.focus.filter((x) => x !== a.short) : [...p.focus, a.short] })}>{a.short}</button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}
          {mode === 'form' && (<>
          <section className="create-record-section">
            <h3 className="create-record-section__title">Contact</h3>
            <div className="create-record-panel__grid">
              <InputField
                label="Name"
                value={form.contactName}
                required={isRequired('contactName')}
                error={errors.has('contactName')}
                disabled={classifyState === 'loading' || submitting}
                onChange={(value) => setField('contactName', value)}
              />
              <InputField
                label="Contact Title"
                value={form.contactTitle}
                required={isRequired('contactTitle')}
                error={errors.has('contactTitle')}
                disabled={classifyState === 'loading' || submitting}
                onChange={(value) => setField('contactTitle', value)}
              />
              <div className="create-record-panel__span-2">
                <InputField
                  label="Contact Info"
                  value={form.contactInfo}
                  required={isRequired('contactInfo')}
                  error={errors.has('contactInfo')}
                  disabled={classifyState === 'loading' || submitting}
                  onChange={(value) => setField('contactInfo', value)}
                />
              </div>
            </div>
          </section>

          <section className="create-record-section">
            <h3 className="create-record-section__title">Organization</h3>
            <div className="create-record-panel__grid">
              <div className="create-record-panel__span-2">
                <InputField
                  label="Organization"
                  value={form.orgName}
                  required={isRequired('orgName')}
                  error={errors.has('orgName')}
                  disabled={classifyState === 'loading' || submitting}
                  onChange={(value) => setField('orgName', value)}
                />
              </div>
              <InputField
                label="City"
                value={form.city}
                required={isRequired('city')}
                error={errors.has('city')}
                disabled={classifyState === 'loading' || submitting}
                onChange={(value) => setField('city', value)}
              />
              <InputField
                label="Department"
                value={form.department}
                required={isRequired('department')}
                error={errors.has('department')}
                disabled={classifyState === 'loading' || submitting}
                onChange={(value) => setField('department', value)}
              />
            </div>
          </section>
          </>)}

          {(mode === 'form' || Boolean(people?.length)) && (
          <section className="create-record-section">
            <h3 className="create-record-section__title">Ownership</h3>
            <div className="create-record-panel__grid">
              <EmployeeMultiSelect
                label="Owner"
                required={isRequired('maintainer')}
                error={errors.has('maintainer')}
                disabled={classifyState === 'loading' || submitting}
                value={maintainerList}
                onChange={setMaintainerList}
              />
              {/* Region: HQ can choose any region, REGION is fixed to its own, LOCAL does not see it */}
              {user?.role === 'HQ' ? (
                <div className="form-group">
                  <label className="form-label">Region <span style={{ color: 'var(--error)', marginLeft: 2 }}>*</span></label>
                  <DropdownSelect
                    value={form.region}
                    onChange={(v) => setField('region', v)}
                    options={[{ value: '', label: 'Select a region' }, ...REGION_OPTIONS.map(z => ({ value: z, label: z }))]}
                    invalid={errors.has('region')}
                    disabled={classifyState === 'loading' || submitting}
                    ariaLabel="Region"
                  />
                </div>
              ) : isRegionRole(user?.role) ? (
                <div className="form-group">
                  <label className="form-label">Region</label>
                  <input
                    type="text"
                    className="form-input"
                    value={form.region}
                    disabled
                    style={{ background: 'var(--modal-surface-2)', color: 'var(--text-secondary)' }}
                    readOnly
                  />
                </div>
              ) : null}
              {/* Owner Org: LOCAL is fixed to its own org; others load by the selected region */}
              {user?.role === 'LOCAL' ? (
                <div className="form-group">
                  <label className="form-label">Office <span style={{ color: 'var(--error)', marginLeft: 2 }}>*</span></label>
                  <input
                    type="text"
                    className="form-input"
                    value={orgOptions.find(o => o.id === form.ownerOrgId)?.orgName || '(same as your office)'}
                    disabled
                    style={{ background: 'var(--modal-surface-2)', color: 'var(--text-secondary)' }}
                    readOnly
                  />
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label">
                    Office <span style={{ color: 'var(--error)', marginLeft: 2 }}>*</span>
                  </label>
                  <DropdownSelect
                    value={form.ownerOrgId != null ? String(form.ownerOrgId) : ''}
                    onChange={(v) => setForm(cur => ({ ...cur, ownerOrgId: v ? Number(v) : null }))}
                    options={[
                      { value: '', label: form.region ? 'Select' : 'Select a region first' },
                      ...orgOptions.map(o => ({ value: String(o.id), label: o.orgName })),
                    ]}
                    invalid={errors.has('ownerOrgId')}
                    disabled={!form.region || classifyState === 'loading' || submitting}
                    ariaLabel="Office"
                  />
                  {errors.has('ownerOrgId') && (
                    <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 2 }}>Select the office that holds this relationship</div>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              className="create-record-more"
              aria-expanded={showMore}
              onClick={() => setShowMore((v) => !v)}
            >
              {showMore ? '− Fewer details' : '+ More details (filler, notes)'}
            </button>
            {showMore && (
              <div className="create-record-panel__grid create-record-more__body">
                <EmployeeMultiSelect
                  label="Filler (optional)"
                  disabled={classifyState === 'loading' || submitting}
                  value={fillerList}
                  onChange={setFillerList}
                />
                <InputField
                  label="Notes (optional)"
                  value={form.remark}
                  disabled={classifyState === 'loading' || submitting}
                  placeholder="Add background, preferences or special notes"
                  onChange={(value) => setField('remark', value)}
                />
              </div>
            )}
          </section>
          )}

          {mode === 'form' && (<>
          <section
            className={`create-record-section create-record-section--ai${
              classifyState === 'loading' ? ' is-classifying' : ''
            }`}
          >
            {classifyState === 'loading' && <span className="ai-scan" aria-hidden="true" />}
            <div className="create-record-section__head">
              <h3 className="create-record-section__title">Classification</h3>
              <span className={`create-record-ai-status create-record-ai-status--${classifyState}`}>
                {classifyState === 'loading' ? 'Classifying' : classifyState === 'done' ? 'Done' : 'Not started'}
              </span>
            </div>
            <div
              key={classifyState === 'done' ? 'ai-done' : 'ai-wait'}
              className={`create-record-panel__grid create-record-ai-grid${classifyState === 'done' ? ' ai-reveal' : ''}`}
            >
              <div className="form-group">
                <FieldLabel label="Type" />
                <DropdownSelect
                  value={form.relType}
                  onChange={(v) => pick('relType', v)}
                  options={[
                    { value: '', label: 'Waiting for AI' },
                    ...RELATIONSHIP_TYPES.map((t) => ({ value: t.short, label: `${t.short} · ${TYPE_GROUPS[t.group].label}` })),
                    { value: OTHER_TYPE.short, label: OTHER_TYPE.short },
                  ]}
                  disabled={classifyState !== 'done' || submitting}
                  ariaLabel="Type"
                />
              </div>
              <div className="form-group">
                <FieldLabel label="Level" />
                <DropdownSelect
                  value={form.contactLevel}
                  onChange={(v) => pick('contactLevel', v)}
                  options={[{ value: '', label: 'Waiting for AI' }, ...CONTACT_LEVELS.map((l) => ({ value: l.short, label: `${l.short} · ${l.full}` }))]}
                  disabled={classifyState !== 'done' || submitting}
                  ariaLabel="Level"
                />
              </div>
            </div>
            <div className="form-group">
              <FieldLabel label="Focus areas (optional)" />
              <div className="rel-focus-box">
                {FOCUS_AREAS.map((area) => {
                  const selected = form.focusAreas.split(',').filter(Boolean);
                  const on = selected.includes(area.short);
                  return (
                    <button
                      key={area.short}
                      type="button"
                      title={area.full}
                      aria-pressed={on}
                      disabled={submitting}
                      onClick={() => { setFocusTouched(true); pick('focusAreas', (on ? selected.filter((x) => x !== area.short) : [...selected, area.short]).join(',')); }}
                    >
                      {area.short}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="create-record-section">
            <h3 className="create-record-section__title">Your relationship</h3>
            <div className="form-group">
              <FieldLabel label="Strength" />
              <div className="rel-pick" role="group" aria-label="Relationship strength">
                {RELATIONSHIP_STRENGTHS.map((st) => (
                  <button key={st.value} type="button" title={st.description} aria-pressed={form.myStrength === String(st.value)} disabled={submitting} onClick={() => pick('myStrength', String(st.value))}>{st.short}</button>
                ))}
              </div>
            </div>
            <div className="form-group">
              <FieldLabel label="Stance" />
              <div className="rel-pick" role="group" aria-label="Stance">
                {(Object.keys(STANCES) as (keyof typeof STANCES)[]).map((key) => (
                  <button key={key} type="button" aria-pressed={form.stance === key} disabled={submitting} onClick={() => pick('stance', key)}>{STANCES[key].full}</button>
                ))}
              </div>
            </div>
          </section>
          </>)}
        </div>

        {(banner || errors.size > 0) && (
          <div className={`create-record-banner ${isSuccessBanner ? 'create-record-banner--success' : ''}`}>
            {isSuccessBanner ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            <span>{banner || `Fill in the required fields first: ${missingLabels.join(', ')}`}</span>
          </div>
        )}

        <div className="create-record-actions">
          <button type="button" className="btn btn-secondary create-record-cancel" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          {mode === 'paste' ? (
            people === null ? (
              <button type="button" className="create-record-ai-button sa-text-btn" disabled={!pasteText.trim() || detecting} onClick={handleDetect}>
                <span className="create-record-ai-button__text">{detecting ? 'Detecting…' : 'AI detect'}</span>
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-secondary" disabled={submitting} onClick={() => { setPeople(null); setBanner(null); }}>Paste again</button>
                <button type="button" className="btn btn-primary create-record-submit-button" disabled={submitting || !people.some((p) => p.on)} onClick={handleAddPeople}>
                  {submitting ? 'Adding...' : `Add ${people.filter((p) => p.on).length} ${people.filter((p) => p.on).length === 1 ? 'relationship' : 'relationships'}`}
                </button>
              </>
            )
          ) : (
            <>
              <button
                type="button"
                className="create-record-ai-button sa-text-btn"
                disabled={!hasRequiredInputs || classifyState === 'loading' || submitting}
                onClick={() => { setFocusTouched(false); void handleClassify(false); }}
              >
                <span className="create-record-ai-button__text">{classifyState === 'loading' ? 'Classifying…' : classifyState === 'done' ? 'Run AI again' : 'AI classify'}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary create-record-submit-button"
                disabled={classifyState !== 'done' || submitting}
                onClick={handleSubmit}
              >
                {submitting ? 'Adding...' : 'Add'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
