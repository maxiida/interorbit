'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  X, Plus, PencilSimple, Check, Trash, ArrowCounterClockwise, ArrowsClockwise, MagnifyingGlass,
} from '@phosphor-icons/react';
import { RolePane, personalPanes, scopedPanes } from '@/components/settings/RolePanes';
import { useAuth } from '@/components/AuthProvider';
import { IntegrationDetail, IntegrationsOverview } from '@/components/settings/IntegrationsPanel';
import { InlineLoadingState } from '@/components/StateDisplay';
import { clearCachedData } from '@/lib/storageNamespace';
import {
  DEFAULT_PREFERENCES, RECORDS_PAGE_SIZES, resetPreferences, usePreferences,
  type RecordsPageSize,
} from '@/lib/preferences';

type Tab = 'general' | 'appearance' | 'notifications' | 'dashboard' | 'relationships' | 'ai-assistant' | 'office' | 'offices' | 'approvals' | 'engagement'
  | 'regionAnnouncements' | 'quality' | 'hqAnnouncements' | 'audit' | 'classification' | 'advisor' | 'tags' | 'targets' | 'reclassify' | 'integrations'
  | 'ai' | 'azureAd' | 'directory' | 'wecomBot' | 'syncJobs' | 'alertEmail' | 'system';

/** Pages that are one integration's detail view (keys match /api/settings/integrations). */
const INTEGRATION_TABS: Tab[] = ['ai', 'azureAd', 'directory', 'wecomBot', 'syncJobs', 'alertEmail', 'system'];

interface TagItem {
  id: number;
  name: string;
  createdAt: string;
}

interface TargetItem {
  id: number;
  name: string;
  isActive: boolean;
}

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

function useSettingsToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const showToast = useCallback((message: string, type: ToastState['type'] = 'success') => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setToast({ message, type });
    timerRef.current = window.setTimeout(() => setToast(null), 2500);
  }, []);

  return { toast, showToast };
}

function SettingsToast({ toast }: { toast: ToastState | null }) {
  if (!toast) return null;
  return <div className={`settings-toast settings-toast--${toast.type}`}>{toast.message}</div>;
}

/** One settings row: description on the left, control on the right */
function SettingsField({
  label, desc, children,
}: { label: string; desc?: string; children: React.ReactNode }) {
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

function Segmented<T extends string | number>({
  value, options, onChange, ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="settings-segment" role="radiogroup" aria-label={ariaLabel}>
      {options.map(option => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={`settings-segment-option${option.value === value ? ' settings-segment-option--active' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Inline confirmation instead of the native confirm() */
function ConfirmInline({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="settings-confirm">
      <span>Delete?</span>
      <button type="button" className="settings-icon-btn settings-icon-btn--danger" onClick={onConfirm} title="Confirm delete">
        <Check className="h-3.5 w-3.5" />
      </button>
      <button type="button" className="settings-icon-btn" onClick={onCancel} title="Cancel">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

// ─── General preferences ─────────────────────────────────────────────────────────────────

function GeneralPanel() {
  const [prefs, setPrefs] = usePreferences();

  return (
    <div className="settings-panel">
      <div className="settings-panel-header">
        <div>
          <div className="settings-panel-title">General</div>
          <div className="settings-panel-desc">Paging, how records open, and table row height for the relationship list</div>
        </div>
      </div>

      <div className="settings-section">
        <SettingsField
          label="Records per page"
          desc="How many records load per page. More records means less paging, but the first load is a bit slower."
        >
          <Segmented<RecordsPageSize>
            ariaLabel="Records per page"
            value={prefs.recordsPageSize}
            options={RECORDS_PAGE_SIZES.map(size => ({ value: size, label: String(size) }))}
            onChange={size => setPrefs({ recordsPageSize: size })}
          />
        </SettingsField>

        <SettingsField
          label="Open record details"
          desc="How a record opens from the relationship list."
        >
          <Segmented
            ariaLabel="Open record details"
            value={prefs.rowOpen}
            options={[
              { value: 'double' as const, label: 'Double-click' },
              { value: 'single' as const, label: 'Single click' },
            ]}
            onChange={mode => setPrefs({ rowOpen: mode })}
          />
        </SettingsField>

        <SettingsField
          label="Table density"
          desc="Adjusts row height in all lists. Compact shows more rows per screen."
        >
          <Segmented
            ariaLabel="Table density"
            value={prefs.tableDensity}
            options={[
              { value: 'compact' as const, label: 'Compact' },
              { value: 'default' as const, label: 'Default' },
              { value: 'relaxed' as const, label: 'Relaxed' },
            ]}
            onChange={density => setPrefs({ tableDensity: density })}
          />
        </SettingsField>
      </div>
    </div>
  );
}

// ─── Appearance & data ───────────────────────────────────────────────────────────────

function AppearancePanel() {
  const [prefs, setPrefs] = usePreferences();
  const { toast, showToast } = useSettingsToast();

  const handleClearCache = () => {
    const removed = clearCachedData();
    showToast(removed > 0 ? `Cleared  ${removed}  local cache items` : 'Nothing to clear');
  };

  const handleReset = () => {
    resetPreferences();
    showToast('Defaults restored');
  };

  const isDefault = (Object.keys(DEFAULT_PREFERENCES) as (keyof typeof DEFAULT_PREFERENCES)[])
    .every(key => prefs[key] === DEFAULT_PREFERENCES[key]);

  return (
    <div className="settings-panel">
      <SettingsToast toast={toast} />

      <div className="settings-panel-header">
        <div>
          <div className="settings-panel-title">Appearance & Data</div>
          <div className="settings-panel-desc">Interface motion, and local data stored in your browser</div>
        </div>
      </div>

      <div className="settings-section">
        <SettingsField
          label="Interface motion"
          desc="Reduced turns off page transitions, number roll-ups and other animations, which is easier on low-end devices and long sessions. If your system has Reduce motion turned on, reduced is always used."
        >
          <Segmented
            ariaLabel="Interface motion"
            value={prefs.motion}
            options={[
              { value: 'full' as const, label: 'Default' },
              { value: 'reduced' as const, label: 'Reduced' },
            ]}
            onChange={motion => setPrefs({ motion })}
          />
        </SettingsField>
      </div>

      <div className="settings-section">
        <div className="settings-section-title">This device</div>

        <SettingsField
          label="Clear local cache"
          desc="Clears AI analysis results and dashboard data cached in your browser; they are fetched again next time. Nothing on the server is affected."
        >
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleClearCache}>
            <Trash className="h-3.5 w-3.5" />
            Clear
          </button>
        </SettingsField>

        <SettingsField
          label="Restore defaults"
          desc="Reset all the personal preferences above to system defaults."
        >
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset} disabled={isDefault}>
            <ArrowCounterClockwise className="h-3.5 w-3.5" />
            Restore defaults
          </button>
        </SettingsField>
      </div>
    </div>
  );
}

// ─── Tag management (HQ) ───────────────────────────────────────────────────────────

function TagManager() {
  const [tags, setTags] = useState<TagItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast, showToast } = useSettingsToast();
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  const fetchTags = () => {
    setLoading(true);
    fetch('/api/tags')
      .then(r => r.json())
      .then(setTags)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchTags(); }, []);

  const handleAdd = async () => {
    if (!newName.trim()) return;
    try {
      const res = await fetch('/api/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { showToast(data.error || 'Create failed', 'error'); return; }
      showToast('Tag created', 'success');
      setNewName('');
      setAdding(false);
      fetchTags();
    } catch {
      showToast('Create failed', 'error');
    }
  };

  const handleUpdate = async (id: number) => {
    if (!editingName.trim()) return;
    try {
      const res = await fetch('/api/tags', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name: editingName.trim() }),
      });
      if (!res.ok) { const d = await res.json(); showToast(d.error || 'Couldn’t save changes', 'error'); return; }
      showToast('Updated', 'success');
      setEditingId(null);
      fetchTags();
    } catch {
      showToast('Couldn’t save changes', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    setConfirmingId(null);
    try {
      const res = await fetch('/api/tags', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (res.ok) { showToast('Deleted', 'success'); fetchTags(); }
      else showToast('Couldn’t delete', 'error');
    } catch {
      showToast('Couldn’t delete', 'error');
    }
  };

  return (
    <div className="settings-panel">
      <SettingsToast toast={toast} />

      <div className="settings-panel-header">
        <div>
          <div className="settings-panel-title">Tags</div>
          <div className="settings-panel-desc">Manage tags available for relationship records. Deleting a tag also removes it from linked records</div>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => { setAdding(true); setNewName(''); }}
        >
          <Plus className="h-3.5 w-3.5" />
          New tag
        </button>
      </div>

      {adding && (
        <div className="settings-add-row">
          <input
            type="text"
            className="form-input settings-add-input"
            placeholder="Enter a tag name…"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') handleAdd();
              if (e.key === 'Escape') { setAdding(false); setNewName(''); }
            }}
            autoFocus
          />
          <button type="button" className="btn btn-primary btn-sm" onClick={handleAdd}>
            <Check className="h-3.5 w-3.5" />
            Confirm
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setAdding(false); setNewName(''); }}>
            Cancel
          </button>
        </div>
      )}

      <div className="settings-list">
        {loading ? (
          <div className="settings-empty"><InlineLoadingState message="Loading tags…" minHeight={120} /></div>
        ) : tags.length === 0 ? (
          <div className="settings-empty">No tags yet</div>
        ) : (
          tags.map(tag => (
            <div key={tag.id} className="settings-list-item">
              {editingId === tag.id ? (
                <input
                  type="text"
                  className="form-input settings-edit-input"
                  value={editingName}
                  onChange={e => setEditingName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleUpdate(tag.id);
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                  autoFocus
                />
              ) : (
                <span className="settings-tag-chip">{tag.name}</span>
              )}
              <div className="settings-list-actions">
                {editingId === tag.id ? (
                  <>
                    <button type="button" className="settings-icon-btn settings-icon-btn--confirm" onClick={() => handleUpdate(tag.id)} title="Save">
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="settings-icon-btn" onClick={() => setEditingId(null)} title="Cancel">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : confirmingId === tag.id ? (
                  <ConfirmInline onConfirm={() => handleDelete(tag.id)} onCancel={() => setConfirmingId(null)} />
                ) : (
                  <>
                    <button type="button" className="settings-icon-btn" onClick={() => { setEditingId(tag.id); setEditingName(tag.name); }} title="Edit">
                      <PencilSimple className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="settings-icon-btn settings-icon-btn--danger" onClick={() => setConfirmingId(tag.id)} title="Delete">
                      <Trash className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ─── Key category management (HQ) ───────────────────────────────────────────────────────

function TargetManager() {
  const [targets, setTargets] = useState<TargetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast, showToast } = useSettingsToast();
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  const fetchTargets = () => {
    setLoading(true);
    fetch('/api/targets?all=1')
      .then(r => r.json())
      .then(setTargets)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchTargets(); }, []);

  const handleAdd = async () => {
    if (!newName.trim()) return;
    try {
      const res = await fetch('/api/targets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { showToast(data.error || 'Create failed', 'error'); return; }
      showToast('Created', 'success');
      setNewName('');
      setAdding(false);
      fetchTargets();
    } catch {
      showToast('Create failed', 'error');
    }
  };

  const handleUpdate = async (id: number) => {
    if (!editingName.trim()) return;
    try {
      const res = await fetch('/api/targets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name: editingName.trim() }),
      });
      if (!res.ok) { const d = await res.json(); showToast(d.error || 'Couldn’t save changes', 'error'); return; }
      showToast('Updated', 'success');
      setEditingId(null);
      fetchTargets();
    } catch {
      showToast('Couldn’t save changes', 'error');
    }
  };

  const handleToggleActive = async (id: number, currentActive: boolean) => {
    try {
      const res = await fetch('/api/targets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, isActive: !currentActive }),
      });
      if (res.ok) { showToast(currentActive ? 'Deactivated' : 'Activated', 'success'); fetchTargets(); }
      else showToast('Something went wrong', 'error');
    } catch {
      showToast('Something went wrong', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    setConfirmingId(null);
    try {
      const res = await fetch(`/api/targets?id=${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showToast(data.error || 'Couldn’t delete', 'error'); return; }
      showToast('Deleted', 'success');
      fetchTargets();
    } catch {
      showToast('Couldn’t delete', 'error');
    }
  };

  const activeCount = targets.filter(t => t.isActive).length;
  const inactiveCount = targets.filter(t => !t.isActive).length;

  return (
    <div className="settings-panel">
      <SettingsToast toast={toast} />

      <div className="settings-panel-header">
        <div>
          <div className="settings-panel-title">Segments</div>
          <div className="settings-panel-desc">
            Manage the segment dictionary
            {targets.length > 0 && (
              <> · Active <span style={{ color: 'var(--success)' }}>{activeCount}</span>, inactive <span style={{ color: 'var(--text-dim)' }}>{inactiveCount}</span></>
            )}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => { setAdding(true); setNewName(''); }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </div>

      {adding && (
        <div className="settings-add-row">
          <input
            type="text"
            className="form-input settings-add-input"
            placeholder="Enter a name…"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') handleAdd();
              if (e.key === 'Escape') { setAdding(false); setNewName(''); }
            }}
            autoFocus
          />
          <button type="button" className="btn btn-primary btn-sm" onClick={handleAdd}>
            <Check className="h-3.5 w-3.5" />
            Confirm
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setAdding(false); setNewName(''); }}>
            Cancel
          </button>
        </div>
      )}

      <div className="settings-list">
        {loading ? (
          <div className="settings-empty"><InlineLoadingState message="Loading segments…" minHeight={120} /></div>
        ) : targets.length === 0 ? (
          <div className="settings-empty">No data yet</div>
        ) : (
          targets.map(target => (
            <div key={target.id} className={`settings-list-item${!target.isActive ? ' settings-list-item--inactive' : ''}`}>
              {editingId === target.id ? (
                <input
                  type="text"
                  className="form-input settings-edit-input"
                  value={editingName}
                  onChange={e => setEditingName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleUpdate(target.id);
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                  autoFocus
                />
              ) : (
                <div className="settings-target-row">
                  <span className="settings-target-name">{target.name}</span>
                  <span className={`settings-status-badge ${target.isActive ? 'settings-status-badge--active' : 'settings-status-badge--inactive'}`}>
                    {target.isActive ? 'Active' : 'Inactive'}
                  </span>
                </div>
              )}
              <div className="settings-list-actions">
                {editingId === target.id ? (
                  <>
                    <button type="button" className="settings-icon-btn settings-icon-btn--confirm" onClick={() => handleUpdate(target.id)} title="Save">
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="settings-icon-btn" onClick={() => setEditingId(null)} title="Cancel">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : confirmingId === target.id ? (
                  <ConfirmInline onConfirm={() => handleDelete(target.id)} onCancel={() => setConfirmingId(null)} />
                ) : (
                  <>
                    <button type="button" className="settings-icon-btn" onClick={() => { setEditingId(target.id); setEditingName(target.name); }} title="Edit">
                      <PencilSimple className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className={`settings-icon-btn ${target.isActive ? 'settings-icon-btn--danger' : 'settings-icon-btn--confirm'}`}
                      onClick={() => handleToggleActive(target.id, target.isActive)}
                      title={target.isActive ? 'Deactivate' : 'Activate'}
                    >
                      <ArrowCounterClockwise className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="settings-icon-btn settings-icon-btn--danger" onClick={() => setConfirmingId(target.id)} title="Delete">
                      <Trash className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ─── Modal shell ─────────────────────────────────────────────────────────────────

interface NavGroup {
  title: string;
  hqOnly?: boolean;
  items: { key: Tab; label: string; keywords?: string }[];
}

const PERSONAL_ITEMS: NavGroup['items'] = [
  { key: 'general', label: 'General', keywords: 'start page list rows density' },
  { key: 'appearance', label: 'Appearance & Data', keywords: 'motion cache theme reset' },
  { key: 'notifications', label: 'Notifications', keywords: 'email digest alerts quiet' },
  { key: 'dashboard', label: 'Dashboard', keywords: 'open on period map' },
  { key: 'relationships', label: 'Relationships', keywords: 'list sort new paste' },
  { key: 'ai-assistant', label: 'AI assistant', keywords: 'language classify advisor' },
];

function navGroupsFor(role: string, region: string): NavGroup[] {
  const personal: NavGroup = { title: 'Personal', items: PERSONAL_ITEMS };
  if (role === 'LOCAL') {
    return [personal, { title: 'My office', items: [{ key: 'office', label: 'Office', keywords: 'region admin' }] }];
  }
  if (role === 'REGION') {
    return [personal, {
      title: `${region || 'Region'} region`,
      items: [
        { key: 'offices', label: 'Offices', keywords: 'post admins' },
        { key: 'approvals', label: 'Approvals', keywords: 'requests' },
        { key: 'engagement', label: 'Engagement rules', keywords: 'overdue stale covered' },
        { key: 'regionAnnouncements', label: 'Announcements', keywords: 'post expiry' },
      ],
    }];
  }
  return [
    personal,
    { title: 'Company', hqOnly: true, items: [
      { key: 'approvals', label: 'Approvals', keywords: 'requests' },
      { key: 'engagement', label: 'Engagement rules', keywords: 'overdue stale covered' },
      { key: 'quality', label: 'Data quality', keywords: 'required fields duplicate' },
      { key: 'hqAnnouncements', label: 'Announcements', keywords: 'expiry unread' },
      { key: 'audit', label: 'Audit & retention', keywords: 'log watermark' },
    ] },
    { title: 'Workspace', hqOnly: true, items: [
      { key: 'tags', label: 'Tags', keywords: 'focus labels' },
      { key: 'targets', label: 'Segments', keywords: 'targets coverage lists' },
      { key: 'reclassify', label: 'Full Reclassification', keywords: 'ai type level rerun' },
    ] },
    { title: 'AI', hqOnly: true, items: [
      { key: 'classification', label: 'AI classification', keywords: 'detect focus areas' },
      { key: 'advisor', label: 'AI Advisor', keywords: 'who can use limit' },
    ] },
  ];
}

interface SettingsModalProps {
  /** Current effective role; only HQ sees the admin groups */
  role?: string;
  onClose: () => void;
}

export default function SettingsModal({ role, onClose }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const [query, setQuery] = useState('');
  const [exiting, setExiting] = useState(false);
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(() => new Set());
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setVisitedTabs(prev => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)));
    contentRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);
  const closeTimerRef = useRef<number | null>(null);

  const isHq = role === 'HQ';
  const { user } = useAuth();
  const region = user?.effectiveRegion || user?.region || '';
  const personal = personalPanes(role || 'LOCAL');
  const scoped = scopedPanes(role || 'LOCAL', region);
  // Connection status per integration, shown as a small dot next to each nav item.
  const [integrationStatus, setIntegrationStatus] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!isHq) return;
    let alive = true;
    fetch('/api/settings/integrations')
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (!alive || !json?.items) return;
        setIntegrationStatus(Object.fromEntries((json.items as Array<{ key: string; configured: boolean }>).map(i => [i.key, i.configured])));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [isHq, activeTab]);
  const needle = query.trim().toLowerCase();
  const groups = navGroupsFor(role || 'LOCAL', region)
    .map(group => ({
      ...group,
      items: needle
        ? group.items.filter(item => `${item.label} ${item.keywords || ''} ${group.title}`.toLowerCase().includes(needle))
        : group.items,
    }))
    .filter(group => group.items.length > 0);

  const requestClose = useCallback(() => {
    if (closeTimerRef.current !== null) return;
    setExiting(true);
    closeTimerRef.current = window.setTimeout(onClose, 200);
  }, [onClose]);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') requestClose(); };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [requestClose]);

  return (
    <div className={`modal-overlay modal-overlay--soft${exiting ? ' is-exiting' : ''}`} onClick={requestClose} role="presentation">
      <div
        className={`settings-modal${exiting ? ' is-exiting' : ''}`}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        {/* One header across the whole popup, so the title and close button never compete with a page's own heading */}
        <header className="settings-modal-header">
          <h2 className="settings-modal-title">Settings</h2>
          <button type="button" className="modal-close-btn settings-modal-close" onClick={requestClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="settings-modal-body">
          {/* Left nav */}
          <nav className="settings-modal-nav" aria-label="Settings sections">
            <label className="settings-modal-search">
              <MagnifyingGlass className="h-4 w-4" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && groups[0]?.items[0]) setActiveTab(groups[0].items[0].key); }}
                placeholder="Search settings"
                aria-label="Search settings"
              />
            </label>
            {groups.length === 0 && <div className="settings-modal-nav-empty">No matching settings</div>}
            {groups.map(group => (
              <div key={group.title} className="settings-modal-nav-group">
                <div className="settings-modal-nav-group-title">{group.title}</div>
                {group.items.map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    className={`settings-modal-nav-item st-nav-plain ${activeTab === tab.key ? 'settings-modal-nav-item--active' : ''}`}
                    onClick={() => setActiveTab(tab.key)}
                  >
                    <span>{tab.label}</span>
                    {tab.key in integrationStatus && (
                      <span
                        className={`settings-nav-dot${integrationStatus[tab.key] ? ' settings-nav-dot--on' : ''}`}
                        title={integrationStatus[tab.key] ? 'Connected' : 'Not connected'}
                        aria-label={integrationStatus[tab.key] ? 'Connected' : 'Not connected'}
                      />
                    )}
                  </button>
                ))}
              </div>
            ))}
            <p className="settings-modal-desc">
              Personal settings are saved on this computer.
              {isHq && ' Company settings apply to everyone.'}
            </p>
          </nav>

          {/* Right content */}
          <div className="settings-modal-content" ref={contentRef}>
            {/* Panels that have been opened stay mounted (hidden), so switching back is instant: no refetch, no loading flash */}
            {([
              ['general', () => <GeneralPanel />],
              ['appearance', () => <AppearancePanel />],
              ['notifications', () => <RolePane id="notifications" spec={personal.notifications} />],
              ['dashboard', () => <RolePane id="dashboard" spec={personal.dashboard} />],
              ['relationships', () => <RolePane id="relationships" spec={personal.relationships} />],
              ['ai-assistant', () => <RolePane id="ai-assistant" spec={personal.ai} />],
              ...(['office', 'offices', 'approvals', 'engagement', 'regionAnnouncements', 'quality', 'hqAnnouncements', 'audit', 'classification', 'advisor'] as const)
                .map(k => [k, () => <RolePane id={k} spec={scoped[k]} />] as const),
              ['tags', () => <TagManager />],
              ['targets', () => <TargetManager />],
              ['reclassify', () => <ReclassifyManager />],
              ['integrations', () => <IntegrationsOverview onOpen={key => setActiveTab(key as Tab)} />],
              ...INTEGRATION_TABS.map(k => [k, () => <IntegrationDetail itemKey={k} />] as const),
            ] as ReadonlyArray<readonly [Tab, () => React.ReactNode]>).map(([key, render]) => (
              (key === activeTab || visitedTabs.has(key)) ? (
                <div key={key} hidden={key !== activeTab}>{render()}</div>
              ) : null
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Full reclassification (HQ) ─────────────────────────────────────────────────────

type ProgressEventType =
  | { type: 'backup_done'; count: number; ts: string }
  | { type: 'backup_failed'; error: string; ts: string }
  | { type: 'sample_done'; totalSampled: number; failed: number; crossDomain: number; lowConf: number; stakeholderChanged: number; warnings: string[]; ts: string }
  | { type: 'sample_failed'; errors: string[]; warnings: string[]; ts: string }
  | { type: 'region_done'; region: string; index: number; total: number; records: number; success: number; ruleHit: number; aiCalled: number; changes: number; elapsed: string; ts: string }
  | { type: 'region_failed'; region: string; index: number; total: number; error: string; ts: string }
  | { type: 'confirm_needed'; region: string; error: string; ts: string }
  | { type: 'confirm_taken'; region: string; decision: string; ts: string }
  | { type: 'complete'; elapsed: string; totalRecords: number; totalSuccess: number; totalFailed: number; skippedRegion: string[]; ts: string }
  | { type: 'fatal'; error: string; ts: string };

interface JobStatus { running: boolean; startedAt?: string; triggeredBy?: string }
interface ConfirmNeeded { waiting: boolean; region: string; error: string }
interface LastReport { runId: string; timestamp: string; report: { totalRecords?: number; totalSuccess?: number; totalFailed?: number; totalElapsed?: string; skippedRegion?: string[] } }

function fmt(ts: string) {
  return new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function LogRow({ event }: { event: ProgressEventType }) {
  const time = <span className="settings-log-time">{fmt(event.ts)}</span>;
  const row = (tone: '' | 'success' | 'error' | 'warning' | 'muted', body: React.ReactNode) => (
    <div className={`settings-log-row${tone ? ` settings-log-row--${tone}` : ''}`}>{time}<div>{body}</div></div>
  );

  if (event.type === 'backup_done')
    return row('success', <span>✅ <b>Backup complete</b> — {event.count.toLocaleString()}  records saved</span>);
  if (event.type === 'backup_failed')
    return row('error', <span>❌ <b>Backup failed</b> — {event.error}</span>);
  if (event.type === 'sample_done')
    return row('', (
      <>
        <span>✅ <b>Sample check passed</b> — sampled {event.totalSampled} / failed {event.failed} / cross-domain changes {event.crossDomain} / low confidence {event.lowConf} / stakeholder type changes {event.stakeholderChanged}</span>
        {event.warnings.length > 0 && <div className="settings-log-row--warning" style={{ marginTop: 2 }}>⚠️ {event.warnings.join('; ')}</div>}
      </>
    ));
  if (event.type === 'sample_failed')
    return row('error', (
      <>
        <span>🚨 <b>Sample check failed</b></span>
        <div style={{ marginTop: 2 }}>{event.errors.join('; ')}</div>
        {event.warnings.length > 0 && <div className="settings-log-row--warning">⚠️ {event.warnings.join('; ')}</div>}
      </>
    ));
  if (event.type === 'region_done')
    return row('', <span>✅ <b>[{event.index}/{event.total}] {event.region}</b> — {event.records} records / succeeded {event.success} / rule hits {event.ruleHit} / AI {event.aiCalled} / changes {event.changes} / time {event.elapsed}</span>);
  if (event.type === 'region_failed')
    return row('error', <span>❌ <b>[{event.index}/{event.total}] {event.region} failed</b> — {event.error}</span>);
  if (event.type === 'confirm_needed')
    return row('warning', <span>⏸ <b>{event.region} failed; waiting for your decision</b> — {event.error}</span>);
  if (event.type === 'confirm_taken')
    return row('muted', <span>↩ <b>{event.region}</b> {event.decision === 'skip' ? 'skipped' : 'stopped'}</span>);
  if (event.type === 'complete')
    return row('success', <span>🎉 <b>Full reclassification complete</b> — total {event.totalRecords} records / succeeded {event.totalSuccess} / failed {event.totalFailed} / time {event.elapsed}{event.skippedRegion.length ? ` / skipped: ${event.skippedRegion.join(', ')}` : ''}</span>);
  if (event.type === 'fatal')
    return row('error', <span>💥 <b>Script exited unexpectedly</b> — {event.error}</span>);
  return null;
}

function ReclassifyManager() {
  const [jobStatus, setJobStatus]       = useState<JobStatus>({ running: false });
  const [progress, setProgress]         = useState<ProgressEventType[]>([]);
  const [confirmNeeded, setConfirmNeeded] = useState<ConfirmNeeded | null>(null);
  const [lastReport, setLastReport]     = useState<LastReport | null>(null);
  const [triggering, setTriggering]     = useState(false);
  const [confirming, setConfirming]     = useState(false);
  const { toast, showToast }            = useSettingsToast();
  const pollRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/reclassify');
      if (!res.ok) return;
      const data = await res.json();
      setJobStatus(data.status);
      setProgress(data.progress ?? []);
      setConfirmNeeded(data.confirmNeeded ?? null);
      if (data.lastReport) setLastReport(data.lastReport);
    } catch { /* noop */ }
  }, []);

  useEffect(() => { void fetchState(); }, [fetchState]);

  // Poll every 5s while running; stop when idle
  useEffect(() => {
    if (jobStatus.running || confirmNeeded) {
      pollRef.current = setInterval(fetchState, 5000);
    } else {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [jobStatus.running, confirmNeeded, fetchState]);

  // Scroll to the bottom on new events
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [progress.length]);

  const handleTrigger = async () => {
    setTriggering(true);
    try {
      const res = await fetch('/api/admin/reclassify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ concurrency: 10, sampleSize: 20 }),
      });
      const data = await res.json();
      if (!res.ok) { showToast(data.error || 'Start failed', 'error'); return; }
      showToast('Job started');
      setJobStatus({ running: true, startedAt: data.startedAt, triggeredBy: data.triggeredBy });
      setProgress([]);
      setConfirmNeeded(null);
    } catch { showToast('Network error', 'error'); }
    finally { setTriggering(false); }
  };

  const handleConfirm = async (decision: 'skip' | 'abort') => {
    setConfirming(true);
    try {
      const res = await fetch('/api/admin/reclassify/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) { showToast('Something went wrong', 'error'); return; }
      showToast(decision === 'skip' ? 'Skipped this region; continuing' : 'Process stopped');
      setConfirmNeeded(null);
      void fetchState();
    } catch { showToast('Network error', 'error'); }
    finally { setConfirming(false); }
  };

  const isRunning = jobStatus.running;
  const isDone    = !isRunning && progress.some(e => e.type === 'complete' || e.type === 'fatal');

  return (
    <div className="settings-panel">
      <SettingsToast toast={toast} />

      <div className="settings-panel-header">
        <div>
          <div className="settings-panel-title">Full Reclassification</div>
          <div className="settings-panel-desc">Re-run AI classification for all regions after changing rules or segments</div>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleTrigger}
          disabled={triggering || isRunning}
        >
          <ArrowsClockwise className="h-3.5 w-3.5" />
          {isRunning ? 'Running…' : triggering ? 'Starting…' : 'Run now'}
        </button>
      </div>

      <div className="settings-note">
        Closing the page does not stop the job; reopen it to keep watching progress. A backup and sample check run automatically first.
      </div>

      {/* Status */}
      {isRunning && (
        <div className="settings-banner settings-banner--info">
          <span>Running · started by {jobStatus.triggeredBy}  · {jobStatus.startedAt ? new Date(jobStatus.startedAt).toLocaleString('en-US') : ''}</span>
          <button type="button" className="settings-link-btn" onClick={fetchState}>Refresh</button>
        </div>
      )}

      {/* Waiting for confirmation */}
      {confirmNeeded && (
        <div className="settings-banner settings-banner--warning">
          <div>
            <div className="settings-banner-title">⏸ Waiting for your decision</div>
            <div>Region <b>{confirmNeeded.region}</b> failed: {confirmNeeded.error}</div>
          </div>
          <div className="settings-banner-actions">
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => handleConfirm('skip')} disabled={confirming}>
              Skip and continue with the next region
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => handleConfirm('abort')} disabled={confirming}>
              Stop the whole process
            </button>
          </div>
        </div>
      )}

      {/* Progress log */}
      {progress.length > 0 && (
        <div className="settings-section">
          <div className="settings-section-title">Run log{isDone ? ' · Done' : ''}</div>
          <div className="settings-log">
            {progress.map((event, idx) => <LogRow key={idx} event={event} />)}
            <div ref={bottomRef} />
          </div>
        </div>
      )}

      {/* Last result */}
      {!isRunning && lastReport && progress.length === 0 && (
        <div className="settings-section">
          <div className="settings-section-title">Last run</div>
          <div className="settings-summary">
            <span>{new Date(lastReport.timestamp).toLocaleString('en-US')}</span>
            <span>Total <b>{lastReport.report.totalRecords ?? '—'}</b> records</span>
            <span style={{ color: 'var(--success)' }}>Succeeded <b>{lastReport.report.totalSuccess ?? '—'}</b></span>
            {(lastReport.report.totalFailed ?? 0) > 0 && <span style={{ color: 'var(--error)' }}>Failed <b>{lastReport.report.totalFailed}</b></span>}
            {lastReport.report.totalElapsed && <span>Time {lastReport.report.totalElapsed}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
