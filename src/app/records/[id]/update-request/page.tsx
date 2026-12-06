'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Toast from '@/components/Toast';
import { useAuth } from '@/components/AuthProvider';
import DropdownSelect from '@/components/DropdownSelect';
import { InlineLoadingState } from '@/components/StateDisplay';
import { Warning } from '@phosphor-icons/react';
import {
  STAKEHOLDER_TYPE_OPTIONS,
  ADMIN_LEVEL_OPTIONS,
  PRIORITY_OPTIONS,
} from '@/lib/constants';

const AlertTriangle = Warning;

type FieldDef =
  | { key: string; label: string; type: 'text' | 'textarea'; wide?: boolean }
  | { key: string; label: string; type: 'select'; options: string[]; wide?: boolean };

const SECTIONS: { title: string; fields: FieldDef[] }[] = [
  {
    title: 'Classification Basics',
    fields: [
      { key: 'stakeholderType', label: 'Stakeholder Type', type: 'select', options: STAKEHOLDER_TYPE_OPTIONS },
      { key: 'adminLevel', label: 'Government Level', type: 'select', options: ADMIN_LEVEL_OPTIONS },
      { key: 'targetCategoryList', label: 'Segment', type: 'text' },
      { key: 'city', label: 'City', type: 'text' },
    ],
  },
  {
    title: 'Contact Basics',
    fields: [
      { key: 'orgName', label: 'Organization', type: 'text' },
      { key: 'department', label: 'Department', type: 'text' },
      { key: 'contactTitle', label: 'Contact Title', type: 'text' },
      { key: 'contactName', label: 'Name', type: 'text' },
      { key: 'contactInfo', label: 'Phone or messaging', type: 'text' },
    ],
  },
  {
    title: 'Ownership',
    fields: [
      { key: 'priority', label: 'Priority', type: 'select', options: PRIORITY_OPTIONS },
      { key: 'maintainer', label: 'Owner', type: 'text' },
      { key: 'filler', label: 'Filler', type: 'text' },
      { key: 'maintainerOrg', label: 'Owner\'s Org', type: 'text' },
    ],
  },
  {
    title: 'Additional Notes',
    fields: [
      { key: 'remark', label: 'Notes', type: 'textarea', wide: true },
    ],
  },
];

export default function UpdateRequestPage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const id = params.id as string;

  const [record, setRecord] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [targets, setTargets] = useState<any[]>([]);

  useEffect(() => {
    if (user && user.role !== 'LOCAL') {
      router.replace(`/records/${id}/edit`);
      return;
    }
    Promise.all([
      fetch(`/api/records/${id}`).then((r) => r.json()),
      fetch('/api/targets').then((r) => r.json()),
    ])
      .then(([rec, tgts]) => {
        setRecord(rec);
        setTargets(Array.isArray(tgts) ? tgts : []);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [id, user, router]);

  const set = (key: string, value: string) =>
    setChanges((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const filtered = Object.fromEntries(Object.entries(changes).filter(([, v]) => v.trim() !== ''));
    if (Object.keys(filtered).length === 0) {
      setToast({ message: 'Make at least one change', type: 'error' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/update-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recordId: parseInt(id), changes: filtered, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Couldn’t submit');
      setToast({ message: 'Changes sent to region for approval', type: 'success' });
      setTimeout(() => router.push(`/records/${id}`), 1000);
    } catch (e: any) {
      setToast({ message: e.message || 'Couldn’t submit', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const changedCount = Object.values(changes).filter((v) => v.trim() !== '').length;

  if (loading) {
    return <InlineLoadingState message="Loading relationship details…" minHeight="50vh" />;
  }
  if (!record || record.error) {
    return <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-dim)' }}>Record not found or you do not have access</div>;
  }

  // Key category options
  const targetOptions = targets.map((t: any) => t.name);

  // Merge key categories into a select
  const allSections = SECTIONS.map((sec) => ({
    ...sec,
    fields: sec.fields.map((f) =>
      f.key === 'targetCategoryList' && targetOptions.length > 0
        ? { ...f, type: 'select' as const, options: targetOptions }
        : f,
    ),
  }));

  return (
    <div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <div className="breadcrumb">
        <Link href="/records">Relationships</Link>
        <span>/</span>
        <Link href={`/records/${id}`}>{record.orgName || 'Record details'}</Link>
        <span>/</span>
        <span>Request Change</span>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Request Change</h1>
        {changedCount > 0 && (
          <span style={{ fontSize: 13, color: 'var(--brand-400)', fontWeight: 600 }}>
             {changedCount} changes entered
          </span>
        )}
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: '0 0 20px' }}>
        <strong>{record.orgName}</strong>
        {record.contactName && ` · ${record.contactName}`}
        {record.contactTitle && ` · ${record.contactTitle}`}
        · Fill in only the fields to change; leave the rest empty. A region admin approves after you submit
      </p>

      <form onSubmit={handleSubmit}>
        {allSections.map((sec) => (
          <div key={sec.title} className="card" style={{ marginBottom: 16 }}>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 14px', paddingBottom: 8, borderBottom: '1px solid var(--border-default)' }}>
              {sec.title}
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0 20px' }}>
              {sec.fields.map((f) => (
                <div
                  key={f.key}
                  className="form-group"
                  style={{ margin: '0 0 12px', ...(f.wide ? { gridColumn: '1 / -1' } : {}) }}
                >
                  <label className="form-label" style={{ fontSize: 12 }}>{f.label}</label>
                  <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 4 }}>
                    Current: {record[f.key] || '—'}
                  </div>
                  {f.type === 'select' ? (
                    <DropdownSelect
                      value={changes[f.key] || ''}
                      onChange={(value) => set(f.key, value)}
                      style={{ fontSize: 13, borderColor: changes[f.key] ? 'rgba(111, 165, 255, 0.55)' : undefined }}
                      options={[{ value: '', label: '(no change)' }, ...f.options.map((o) => ({ value: o, label: o }))]}
                      ariaLabel={f.label}
                    />
                  ) : f.type === 'textarea' ? (
                    <textarea
                      className="form-textarea"
                      placeholder="Leave blank to keep current"
                      value={changes[f.key] || ''}
                      onChange={(e) => set(f.key, e.target.value)}
                      style={{ fontSize: 13, minHeight: 72, borderColor: changes[f.key] ? 'rgba(111, 165, 255, 0.55)' : undefined }}
                    />
                  ) : (
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Leave blank to keep current"
                      value={changes[f.key] || ''}
                      onChange={(e) => set(f.key, e.target.value)}
                      style={{ fontSize: 13, borderColor: changes[f.key] ? 'rgba(111, 165, 255, 0.55)' : undefined }}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        <div style={{ padding: '12px 16px', background: 'var(--warning-soft)', border: '1px solid rgba(245, 158, 11, 0.28)', borderRadius: 10, marginBottom: 16, fontSize: 13, color: 'var(--warning)' }}>
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 flex-shrink-0" />Fill in only the fields to change; empty fields stay as they are. A region admin approves after you submit, and changes take effect once approved.</span>
        </div>

        {/* Reason (optional) */}
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 14px', paddingBottom: 8, borderBottom: '1px solid var(--border-default)' }}>
            Reason (optional)
          </h3>
          <div className="form-group" style={{ margin: 0 }}>
            <textarea
              className="form-textarea"
              placeholder="Helps the approver decide"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{ minHeight: 80, fontSize: 13, resize: 'vertical' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button type="submit" className="btn btn-primary" disabled={submitting || changedCount === 0}>
            {submitting ? 'Submitting...' : `Submit change request${changedCount > 0 ? ` (${changedCount})` : ''}`}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => window.history.back()}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
