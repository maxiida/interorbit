'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Role-based settings panes (personal, office, region, company), described as data.
 * Values are stored on this computer (localStorage) until the matching server settings exist.
 */

type Value = string | number | boolean | string[];

type Field =
  | { kind: 'seg'; key: string; label: string; desc?: string; options: string[]; def: string }
  | { kind: 'toggle'; key: string; label: string; desc?: string; def: boolean }
  | { kind: 'num'; key: string; label: string; desc?: string; unit?: string; def: number }
  | { kind: 'select'; key: string; label: string; desc?: string; options: string[]; def: string }
  | { kind: 'chips'; key: string; label: string; desc?: string; options: string[]; def: string[] }
  | { kind: 'static'; label: string; desc?: string; value: string }
  | { kind: 'note'; text: string };

export interface PaneSpec {
  title: string;
  desc: string;
  scope?: string;
  sections: Array<{ title?: string; fields: Field[] }>;
}

const STORAGE_KEY = 'interorbit-settings-panes';
const EVENT = 'interorbit-settings-panes-change';
let cache: Record<string, Value> | null = null;

function read(): Record<string, Value> {
  if (cache) return cache;
  try { cache = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}'); } catch { cache = {}; }
  return cache!;
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
function usePaneStore() {
  const snap = useSyncExternalStore(subscribe, () => read(), () => ({} as Record<string, Value>));
  const set = useCallback((key: string, value: Value) => {
    cache = { ...read(), [key]: value };
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache)); } catch { /* ignore */ }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [snap, set] as const;
}

function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-field">
      <div>
        <div className="settings-field-label">{label}</div>
        {desc && <div className="settings-field-desc">{desc}</div>}
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

export function RolePane({ id, spec }: { id: string; spec: PaneSpec }) {
  const [store, set] = usePaneStore();
  const get = <T extends Value>(key: string, def: T) => ((store[`${id}.${key}`] as T | undefined) ?? def);
  return (
    <div className="settings-panel">
      <div className="settings-panel-header">
        <div>
          <div className="settings-panel-title">{spec.title}</div>
          <div className="settings-panel-desc">{spec.desc}</div>
          {spec.scope && <div className="st-scope">{spec.scope}</div>}
        </div>
      </div>
      {spec.sections.map((section, si) => (
        <div className="settings-section" key={si}>
          {section.title && <div className="settings-section-title">{section.title}</div>}
          {section.fields.map((f, fi) => {
            if (f.kind === 'note') return <div key={fi} className="settings-field-desc" style={{ padding: '8px 0' }}>{f.text}</div>;
            if (f.kind === 'static') return <Row key={fi} label={f.label} desc={f.desc}><span style={{ color: 'var(--text-primary)', fontSize: 13 }}>{f.value}</span></Row>;
            const full = `${id}.${f.key}`;
            if (f.kind === 'seg') {
              const v = get(f.key, f.def);
              return (
                <Row key={fi} label={f.label} desc={f.desc}>
                  <div className="settings-segment" role="radiogroup" aria-label={f.label}>
                    {f.options.map((o) => (
                      <button key={o} type="button" role="radio" aria-checked={o === v} className={`settings-segment-option${o === v ? ' settings-segment-option--active' : ''}`} onClick={() => set(full, o)}>{o}</button>
                    ))}
                  </div>
                </Row>
              );
            }
            if (f.kind === 'toggle') {
              const v = get(f.key, f.def);
              return (
                <Row key={fi} label={f.label} desc={f.desc}>
                  <button type="button" role="switch" aria-checked={v} className="dk-toggle" onClick={() => set(full, !v)} />
                </Row>
              );
            }
            if (f.kind === 'num') {
              const v = get(f.key, f.def);
              return (
                <Row key={fi} label={f.label} desc={f.desc}>
                  <input className="st-input" type="number" min={0} value={v} onChange={(e) => set(full, Number(e.target.value) || 0)} />
                  {f.unit && <span className="st-unit">{f.unit}</span>}
                </Row>
              );
            }
            if (f.kind === 'select') {
              const v = get(f.key, f.def);
              return (
                <Row key={fi} label={f.label} desc={f.desc}>
                  <select className="st-select" value={v} onChange={(e) => set(full, e.target.value)}>
                    {f.options.map((o) => <option key={o}>{o}</option>)}
                  </select>
                </Row>
              );
            }
            const v = get<string[]>(f.key, f.def);
            return (
              <Row key={fi} label={f.label} desc={f.desc}>
                <div className="an2-chooser">
                  {f.options.map((o) => {
                    const on = v.includes(o);
                    return <button key={o} type="button" aria-pressed={on} onClick={() => set(full, on ? v.filter((x) => x !== o) : [...v, o])}>{o}</button>;
                  })}
                </div>
              </Row>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const AT = ['Daily', 'Weekly', 'Off'];
const EXPIRY = ['1 week', '2 weeks', '1 month', 'Never'];

export function personalPanes(role: string): Record<string, PaneSpec> {
  const scopeOpts = role === 'LOCAL' ? ['Mine', 'My office'] : role === 'REGION' ? ['Mine', 'My region'] : ['Mine', 'Everyone'];
  const tabs = role === 'HQ' ? ['Overview', 'HQ', 'Regions', 'Local'] : role === 'REGION' ? ['Overview', 'Offices'] : ['Overview'];
  return {
    notifications: {
      title: 'Notifications', desc: 'What reaches you, and where',
      sections: [
        { title: 'Email', fields: [
          { kind: 'seg', key: 'digest', label: 'Digest', desc: 'One email with what changed in your relationships.', options: AT, def: 'Weekly' },
          { kind: 'select', key: 'sendAt', label: 'Send at', options: ['7:00 AM', '8:00 AM', '9:00 AM', '5:00 PM'], def: '8:00 AM' },
        ] },
        { title: 'Tell me when', fields: [
          { kind: 'toggle', key: 'nAnn', label: 'A new announcement arrives', desc: 'Urgent ones always notify.', def: true },
          { kind: 'toggle', key: 'nDue', label: 'A follow-up is due', desc: 'On the due date, for follow-ups you own.', def: true },
          { kind: 'toggle', key: 'nOverdue', label: 'A key contact goes overdue', def: true },
          { kind: 'toggle', key: 'nMention', label: 'Someone mentions me', def: true },
          { kind: 'toggle', key: 'nReq', label: 'My request is approved or rejected', def: true },
        ] },
        { title: 'Quiet hours', fields: [
          { kind: 'select', key: 'quiet', label: 'Pause in-app alerts', desc: 'Alerts wait until quiet hours end.', options: ['Off', '7 PM – 8 AM', '9 PM – 7 AM'], def: 'Off' },
        ] },
      ],
    },
    dashboard: {
      title: 'Dashboard', desc: 'What your dashboard opens on and shows',
      sections: [{ fields: [
        { kind: 'seg', key: 'openOn', label: 'Open on', desc: 'The tab shown when you open the dashboard.', options: tabs, def: 'Overview' },
        { kind: 'seg', key: 'period', label: 'Default period', desc: 'Used by the key metrics and comparison tables.', options: ['This quarter', 'Last 90 days', 'This year'], def: 'This quarter' },
        ...(role !== 'LOCAL' ? [{ kind: 'seg', key: 'mapBy', label: 'Map colors by', options: ['Coverage', 'Key contacts', 'Overdue', 'Relationships'], def: 'Coverage' } as Field] : []),
        { kind: 'toggle', key: 'insight', label: 'Show AI insight card', def: true },
        { kind: 'toggle', key: 'calendar', label: 'Show work calendar', def: role === 'LOCAL' },
      ] }],
    },
    relationships: {
      title: 'Relationships', desc: 'Defaults for the relationship list and new records',
      sections: [
        { title: 'List', fields: [
          { kind: 'seg', key: 'show', label: 'Show', desc: 'What the list opens with.', options: scopeOpts, def: 'Mine' },
          { kind: 'select', key: 'sort', label: 'Sort by', options: ['Last contact', 'Strength', 'Name', 'Recently added'], def: 'Last contact' },
        ] },
        { title: 'New relationships', fields: [
          { kind: 'seg', key: 'start', label: 'Open New relationship on', desc: 'Paste lets you add several people at once from any text.', options: ['Paste', 'Fill in'], def: 'Paste' },
          { kind: 'num', key: 'followUp', label: 'Remind me to follow up after', unit: 'days', def: 14 },
        ] },
      ],
    },
    ai: {
      title: 'AI assistant', desc: 'How AI helps you',
      sections: [{ fields: [
        { kind: 'select', key: 'lang', label: 'Answer language', options: ['English', '中文', 'Español'], def: 'English' },
        { kind: 'toggle', key: 'classifyTyping', label: 'Classify while I type', desc: 'Suggest type, level and focus areas as soon as the organization and title are filled in.', def: true },
        { kind: 'seg', key: 'detail', label: 'Advisor detail', desc: 'How much reasoning the AI Advisor shows.', options: ['Brief', 'Standard', 'Detailed'], def: 'Standard' },
        { kind: 'toggle', key: 'remember', label: 'Remember my recent questions', desc: 'Kept on this computer only.', def: true },
      ] }],
    },
  };
}

export function scopedPanes(role: string, region: string): Record<string, PaneSpec> {
  const scope = role === 'HQ' ? 'Whole company' : `Applies to ${region || 'your'} region`;
  return {
    office: {
      title: 'My office', desc: 'Your office and who to contact', scope: 'Set by your region admin; read only',
      sections: [{ fields: [
        { kind: 'static', label: 'Region', value: region || '—' },
        { kind: 'note', text: 'Office members, targets and the overdue threshold are managed by your region admin.' },
      ] }],
    },
    offices: {
      title: 'Offices', desc: `Offices in ${region || 'your region'} and who can post to them`, scope,
      sections: [{ fields: [
        { kind: 'toggle', key: 'canPost', label: 'Region can post to offices', def: true },
        { kind: 'seg', key: 'whoPost', label: 'Who can post', options: ['Region admins', 'Region admins + office admins'], def: 'Region admins' },
      ] }],
    },
    approvals: {
      title: 'Approvals', desc: 'How requests from offices are handled', scope: role === 'HQ' ? 'Company default; regions can tighten it' : scope,
      sections: [{ fields: [
        { kind: 'seg', key: 'approver', label: 'Who approves', options: ['Region admin', 'Any region admin', 'Region admin + HQ'], def: 'Region admin' },
        { kind: 'toggle', key: 'autoSmall', label: 'Auto-approve small edits', desc: 'Typo fixes and contact info changes by the owner skip approval.', def: true },
        { kind: 'toggle', key: 'delReason', label: 'Deletions need a reason', def: true },
        { kind: 'num', key: 'remind', label: 'Remind me after', desc: 'Pending requests older than this are flagged.', unit: 'days', def: 3 },
        { kind: 'num', key: 'escalate', label: 'Escalate to HQ after', unit: 'days', def: 7 },
      ] }],
    },
    engagement: {
      title: 'Engagement rules', desc: 'When relationships count as kept up', scope: role === 'HQ' ? 'Company default · regions may override' : `${scope} · company default 60 days`,
      sections: [{ fields: [
        { kind: 'num', key: 'overdue', label: 'Key contact overdue after', desc: 'No logged interaction for this long.', unit: 'days', def: 60 },
        { kind: 'num', key: 'stale', label: 'Relationship goes stale after', unit: 'days', def: 180 },
        { kind: 'seg', key: 'covered', label: 'Target counts as covered at', options: ['Met', 'Working', 'Trusted'], def: 'Working' },
        { kind: 'chips', key: 'keyLevels', label: 'Key contact levels', options: ['Exec', 'Senior', 'Director', 'Manager'], def: ['Exec', 'Senior'] },
        ...(role === 'HQ' ? [{ kind: 'toggle', key: 'regionOverride', label: 'Regions can set their own', desc: 'Regions may tighten (not loosen) these numbers.', def: true } as Field] : []),
      ] }],
    },
    regionAnnouncements: {
      title: 'Announcements', desc: 'Posting to your offices', scope,
      sections: [{ fields: [
        { kind: 'select', key: 'expiry', label: 'Default expiry', options: EXPIRY, def: '2 weeks' },
        { kind: 'toggle', key: 'confirm', label: 'Ask for read confirmation by default', def: true },
      ] }],
    },
    quality: {
      title: 'Data quality', desc: 'What a complete relationship needs', scope: 'Whole company',
      sections: [{ fields: [
        { kind: 'chips', key: 'required', label: 'Required fields', options: ['Name', 'Title', 'Organization', 'City', 'Contact info', 'Department', 'Focus areas', 'Strength'], def: ['Name', 'Title', 'Organization', 'City', 'Contact info'] },
        { kind: 'num', key: 'noOwner', label: 'Flag records with no owner after', desc: 'When the owner leaves or is inactive.', unit: 'days', def: 14 },
        { kind: 'toggle', key: 'dupCheck', label: 'Weekly duplicate check', desc: 'Finds likely duplicates and suggests a merge.', def: true },
      ] }],
    },
    hqAnnouncements: {
      title: 'Announcements', desc: 'Defaults for company announcements', scope: 'Whole company',
      sections: [{ fields: [
        { kind: 'select', key: 'expiry', label: 'Default expiry', options: EXPIRY, def: '2 weeks' },
        { kind: 'toggle', key: 'confirm', label: 'Ask for read confirmation by default', def: true },
        { kind: 'num', key: 'unread', label: 'Remind unread after', unit: 'days', def: 3 },
        { kind: 'toggle', key: 'regionPost', label: 'Regions can post to their offices', def: true },
      ] }],
    },
    audit: {
      title: 'Audit & retention', desc: 'How long history is kept', scope: 'Whole company',
      sections: [{ fields: [
        { kind: 'select', key: 'keep', label: 'Keep audit log for', options: ['1 year', '2 years', '5 years', 'Forever'], def: '2 years' },
        { kind: 'num', key: 'deleted', label: 'Keep deleted relationships for', desc: 'They can be restored during this time.', unit: 'days', def: 90 },
        { kind: 'toggle', key: 'watermark', label: 'Watermark on screens and exports', def: true },
      ] }],
    },
    classification: {
      title: 'AI classification', desc: 'How AI sorts new relationships', scope: 'Whole company',
      sections: [{ fields: [
        { kind: 'toggle', key: 'detect', label: 'Detect people in pasted text', desc: 'New relationship opens on Paste; AI splits the text into people.', def: true },
        { kind: 'num', key: 'focusMax', label: 'Focus areas picked automatically', desc: 'Up to this many per relationship.', unit: 'areas', def: 4 },
        { kind: 'toggle', key: 'dup', label: 'Check for duplicates before adding', def: true },
      ] }],
    },
    advisor: {
      title: 'AI Advisor', desc: 'Who can use the AI Advisor', scope: 'Whole company',
      sections: [{ fields: [
        { kind: 'toggle', key: 'hq', label: 'HQ', desc: 'Recommends from every relationship.', def: true },
        { kind: 'toggle', key: 'region', label: 'Region', desc: 'Recommends only from its own region.', def: true },
        { kind: 'toggle', key: 'local', label: 'Local', desc: 'Recommends only from its own office.', def: true },
        { kind: 'num', key: 'limit', label: 'Monthly question limit per person', unit: 'questions', def: 200 },
      ] }],
    },
  };
}
