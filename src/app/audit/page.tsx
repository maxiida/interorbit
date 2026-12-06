'use client';

import { useEffect, useState, useCallback, useRef, type CSSProperties } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import DropdownSelect from '@/components/DropdownSelect';
import Toast from '@/components/Toast';
import {
  ContentLoadingState,
  ContentMessageState,
  PageLoadingState,
  PageMessageState,
} from '@/components/StateDisplay';
import { useRouter } from 'next/navigation';
import SuccessCheck from '@/components/motion/SuccessCheck';
import { useSuccessFlash } from '@/components/motion/useSuccessFlash';
import { FIELD_LABELS, REGION_OPTIONS } from '@/lib/constants';
import {
  FileText, Chat, Trash, ArrowRight, ArrowClockwise, DownloadSimple,
} from '@phosphor-icons/react';
const MessageSquare = Chat;
const Trash2 = Trash;
const RefreshCw = ArrowClockwise;
const Download = DownloadSimple;

interface AuditRecord {
  id: number;
  recordId: number;
  region: string;
  localOffice: string;
  status: 'approved' | 'rejected';
  reason?: string;
  createdAt: string;
  approvedAt: string | null;
  decisionComment: string;
  requestedBy: { id: number; displayName: string; localOffice: string; region: string };
  approvedBy: { id: number; displayName: string } | null;
  record: {
    id: number;
    orgName: string;
    contactName: string;
    contactTitle: string;
    department: string;
    city: string;
    region: string;
    isDeleted: boolean;
    stakeholderType: string;
    adminLevel: string;
    targetCategoryList: string;
    priority: string;
    maintainer: string;
    filler: string;
    maintainerOrg: string;
    remark: string;
    contactInfo: string;
  } | null;
  changes?: Record<string, any>;
}

interface AuditTransfer {
  id: number;
  region: string;
  status: 'approved' | 'rejected';
  reason: string;
  createdAt: string;
  approvedAt: string | null;
  decisionComment: string;
  transferredCount: number;
  fromUser: { id: number; displayName: string; localOffice: string; region: string };
  toUser: { id: number; displayName: string; localOffice: string; region: string };
  requestedBy: { id: number; displayName: string; localOffice: string; region: string };
  approvedBy: { id: number; displayName: string } | null;
}

const STATUS_LABEL: Record<string, string> = { approved: 'Approved', rejected: 'Rejected' };
const STATUS_COLOR: Record<string, string> = {
  approved: 'var(--success)',
  rejected: 'var(--error)',
};
const STATUS_BG: Record<string, string> = {
  approved: 'var(--success-soft)',
  rejected: 'var(--error-soft)',
};

type TabType = 'update' | 'delete' | 'transfer';

const iconButtonText: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

const mutedMetaStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--text-secondary)',
  marginBottom: 4,
};

const badgeStyle = (color: string): CSSProperties => ({
  padding: '4px 10px',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  background: color === 'var(--success)' ? 'var(--success-soft)' : 'var(--error-soft)',
  color,
  border: `1px solid color-mix(in srgb, ${color} 34%, transparent)`,
});

const cardStyle = (color: string): CSSProperties => ({
  background: 'var(--surface-1)',
  borderRadius: 14,
  overflow: 'hidden',
  border: '1px solid var(--border-default)',
  borderLeft: `3px solid ${color}`,
});

const pillStyle = (tone: 'info' | 'warning'): CSSProperties => ({
  marginTop: 8,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 10px',
  borderRadius: 10,
  fontSize: 12,
  color: tone === 'info' ? 'var(--text-primary)' : 'var(--warning)',
  background: tone === 'info' ? 'var(--surface-2)' : 'var(--warning-soft)',
  border: tone === 'info'
    ? '1px solid var(--border-default)'
    : '1px solid rgba(245, 158, 11, 0.28)',
});

function ChangesDiff({
  changes,
  record,
}: {
  changes: Record<string, any>;
  record: Record<string, any> | null;
}) {
  const entries = Object.entries(changes);

  if (entries.length === 0) {
    return <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>(no content)</span>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {entries.map(([key, entry]) => {
        const isRich = typeof entry === 'object' && entry !== null && 'new' in entry;

        const label = isRich ? (entry.label || FIELD_LABELS[key] || key) : (FIELD_LABELS[key] || key);
        const oldVal = isRich
          ? String(entry.oldDisplay ?? entry.old ?? '')
          : (record ? String(record[key] ?? '') : '');
        const newVal = isRich
          ? String(entry.newDisplay ?? entry.new ?? '')
          : String(entry ?? '');
        const changed = oldVal !== newVal;

        return (
          <div
            key={key}
            style={{
              display: 'grid',
              gridTemplateColumns: '140px minmax(120px, 1fr) 34px minmax(120px, 1fr)',
              alignItems: 'stretch',
              fontSize: 12,
            }}
          >
            <div
              style={{
                padding: '6px 10px',
                background: 'var(--surface-2)',
                border: '1px solid var(--border-default)',
                borderRadius: '10px 0 0 10px',
                color: 'var(--text-secondary)',
              }}
            >
              {label}
            </div>
            <div
              style={{
                padding: '6px 10px',
                background: changed ? 'var(--error-soft)' : 'var(--surface-2)',
                borderTop: '1px solid var(--border-default)',
                borderBottom: '1px solid var(--border-default)',
                borderRight: '1px solid var(--border-default)',
                color: changed ? 'var(--text-dim)' : 'var(--text-secondary)',
                textDecoration: changed ? 'line-through' : 'none',
              }}
            >
              {oldVal || <span style={{ color: 'var(--text-dim)', fontStyle: 'italic' }}>(empty)</span>}
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--surface-3)',
                color: 'var(--text-dim)',
                borderTop: '1px solid var(--border-default)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <ArrowRight className="w-3 h-3" />
            </div>
            <div
              style={{
                padding: '6px 10px',
                background: 'var(--success-soft)',
                color: 'var(--success)',
                fontWeight: 600,
                border: '1px solid rgba(34, 197, 94, 0.22)',
                borderRadius: '0 10px 10px 0',
              }}
            >
              {newVal || '(empty)'}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AuditCard({ item, type }: { item: AuditRecord; type: 'update' | 'delete' }) {
  const localOffice = item.requestedBy?.localOffice || item.localOffice || '';
  const requesterName = item.requestedBy?.displayName || 'Unknown';
  const orgName = item.record?.orgName || `Record #${item.recordId}`;
  const contactName = item.record?.contactName || '';
  const contactTitle = item.record?.contactTitle || '';
  const region = item.region || item.record?.region || '';
  const actionText = type === 'update' ? 'requested a change to ' : 'requested deletion of ';
  const color = STATUS_COLOR[item.status];
  const bg = STATUS_BG[item.status];

  return (
    <div style={cardStyle(color)}>
      <div
        style={{
          padding: '14px 18px',
          background: `linear-gradient(0deg, transparent, transparent), ${bg}`,
          borderBottom: '1px solid var(--border-default)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.8, marginBottom: 8 }}>
              {region && <span style={{ color: 'var(--brand-400)' }}>{region}{' '}</span>}
              <span style={{ color: 'var(--brand-400)' }}>{requesterName}{' '}</span>
              <span style={{ color: 'var(--text-secondary)' }}>{actionText}</span>
              <span style={{ color: 'var(--error)' }}>{orgName}{' '}</span>
              {contactTitle && <span style={{ color: 'var(--error)' }}>{contactTitle}{' '}</span>}
              {contactName && <span style={{ color: 'var(--error)' }}>{contactName}{' '}</span>}
              <span style={{ color: 'var(--text-secondary)' }}>(relationship info)</span>
            </div>

            <div style={mutedMetaStyle}>
              <span style={{ color: 'var(--text-dim)' }}>Requester: </span>
              {region && <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{region}{' '}</span>}
              {localOffice && <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{localOffice}{' '}</span>}
              <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{requesterName}</span>
              <span style={{ color: 'var(--text-dim)' }}>, {new Date(item.createdAt).toLocaleString('en-US')}</span>
            </div>

            {item.approvedBy && item.approvedAt && (
              <div style={mutedMetaStyle}>
                <span style={{ color: 'var(--text-dim)' }}>Approver: </span>
                {region && <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{region}{' '}</span>}
                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{item.approvedBy.displayName}</span>
                <span style={{ color: 'var(--text-dim)' }}>, {new Date(item.approvedAt).toLocaleString('en-US')}</span>
              </div>
            )}

            {item.reason && (
              <div style={pillStyle('info')}>
                <FileText className="w-3 h-3" />
                Reason: {item.reason}
              </div>
            )}
            {item.decisionComment && (
              <div style={pillStyle('warning')}>
                <MessageSquare className="w-3 h-3" />
                Comment: {item.decisionComment}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, flexShrink: 0 }}>
            <span style={badgeStyle(color)}>{STATUS_LABEL[item.status]}</span>
            {item.record && (
              <Link href={`/records/${item.recordId}`} style={{ fontSize: 12, color: 'var(--brand-400)', textDecoration: 'none' }}>
                <span style={iconButtonText}>
                  View original record
                  <ArrowRight className="w-3 h-3" />
                </span>
              </Link>
            )}
            {item.record?.isDeleted && <span style={{ fontSize: 11, color: 'var(--error)' }}>Record soft-deleted</span>}
          </div>
        </div>
      </div>

      {type === 'update' && item.changes && Object.keys(item.changes).length > 0 && (
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-default)' }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 10 }}>
            Requested changes (left: original / right: new)
          </div>
          <ChangesDiff changes={item.changes} record={item.record} />
        </div>
      )}

      {type === 'delete' && (
        <div style={{ padding: '12px 18px' }}>
          {item.status === 'approved' ? (
            <span style={{ ...iconButtonText, fontSize: 13, color: 'var(--error)', fontWeight: 600 }}>
              <Trash2 className="w-4 h-4" />
              Deletion approved; record soft-deleted
            </span>
          ) : (
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Deletion request rejected; record kept</span>
          )}
        </div>
      )}
    </div>
  );
}

function TransferAuditCard({ item }: { item: AuditTransfer }) {
  const region = item.region && item.region !== 'ALL' ? item.region : '';
  const requesterName = item.requestedBy?.displayName || 'Unknown';
  const fromName = item.fromUser?.displayName || 'Unknown';
  const toName = item.toUser?.displayName || 'Unknown';
  const color = STATUS_COLOR[item.status];
  const bg = STATUS_BG[item.status];

  return (
    <div style={cardStyle(color)}>
      <div
        style={{
          padding: '14px 18px',
          background: `linear-gradient(0deg, transparent, transparent), ${bg}`,
          borderBottom: '1px solid var(--border-default)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.8, marginBottom: 8 }}>
              {region && <span style={{ color: 'var(--brand-400)' }}>{region}{' '}</span>}
              <span style={{ color: 'var(--brand-400)' }}>{requesterName}{' '}</span>
              <span style={{ color: 'var(--text-secondary)' }}>requested to transfer the records of </span>
              <span style={{ color: 'var(--error)' }}>{fromName}{' '}</span>
              <span style={{ color: 'var(--text-secondary)' }}>to </span>
              <span style={{ color: 'var(--success)' }}>{toName}</span>
            </div>

            <div style={mutedMetaStyle}>
              <span style={{ color: 'var(--text-dim)' }}>Requester: </span>
              {item.requestedBy?.region && <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{item.requestedBy.region}{' '}</span>}
              {item.requestedBy?.localOffice && <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{item.requestedBy.localOffice}{' '}</span>}
              <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{requesterName}</span>
              <span style={{ color: 'var(--text-dim)' }}>, {new Date(item.createdAt).toLocaleString('en-US')}</span>
            </div>

            <div style={mutedMetaStyle}>
              <span style={{ color: 'var(--text-dim)' }}>Transfer: </span>
              <span style={{ fontWeight: 500, color: 'var(--error)' }}>{fromName}</span>
              {item.fromUser?.localOffice && <span style={{ color: 'var(--text-dim)' }}> ({item.fromUser.localOffice})</span>}
              <ArrowRight className="w-3 h-3" style={{ color: 'var(--text-dim)', margin: '0 4px' }} />
              <span style={{ fontWeight: 500, color: 'var(--success)' }}>{toName}</span>
              {item.toUser?.localOffice && <span style={{ color: 'var(--text-dim)' }}> ({item.toUser.localOffice})</span>}
            </div>

            {item.approvedBy && item.approvedAt && (
              <div style={mutedMetaStyle}>
                <span style={{ color: 'var(--text-dim)' }}>Approver: </span>
                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{item.approvedBy.displayName}</span>
                <span style={{ color: 'var(--text-dim)' }}>, {new Date(item.approvedAt).toLocaleString('en-US')}</span>
              </div>
            )}

            {item.reason && (
              <div style={pillStyle('info')}>
                <FileText className="w-3 h-3" />
                Reason: {item.reason}
              </div>
            )}
            {item.decisionComment && (
              <div style={pillStyle('warning')}>
                <MessageSquare className="w-3 h-3" />
                Comment: {item.decisionComment}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, flexShrink: 0 }}>
            <span style={badgeStyle(color)}>{STATUS_LABEL[item.status]}</span>
            {item.status === 'approved' && item.transferredCount > 0 && (
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  background: 'var(--success-soft)',
                  color: 'var(--success)',
                  border: '1px solid rgba(34, 197, 94, 0.24)',
                }}
              >
                Transferred {item.transferredCount} records
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{ padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Scope: {item.region === 'ALL' ? 'All regions' : (item.region || 'All regions')}
        </span>
        {item.status === 'approved' ? (
          <span style={{ ...iconButtonText, fontSize: 13, color: 'var(--success)', fontWeight: 600 }}>
            <RefreshCw className="w-4 h-4" />
            Transfer complete; {item.transferredCount} records in total
          </span>
        ) : (
          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Transfer rejected; records unchanged</span>
        )}
      </div>
    </div>
  );
}

function FilterBar({
  region,
  setRegion,
  status,
  setStatus,
  keyword,
  setKeyword,
  onSearch,
  activeTab,
  onExport,
  exporting,
  exportDone,
}: {
  region: string;
  setRegion: (v: string) => void;
  status: string;
  setStatus: (v: string) => void;
  keyword: string;
  setKeyword: (v: string) => void;
  onSearch: () => void;
  activeTab: TabType;
  onExport: () => void;
  exporting: boolean;
  exportDone: boolean;
}) {
  const exportLabels: Record<TabType, string> = {
    update: 'Export change log',
    delete: 'Export deletion log',
    transfer: 'Export transfer log',
  };

  const placeholders: Record<TabType, string> = {
    update: 'Search requester / organization / name',
    delete: 'Search requester / organization / name',
    transfer: 'Search requester / from / to',
  };

  return (
    <div
      className="card"
      style={{
        padding: 16,
        marginBottom: 16,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <DropdownSelect
        value={region}
        onChange={setRegion}
        style={{ width: 140 }}
        options={[{ value: '', label: 'All regions' }, ...REGION_OPTIONS.map((item) => ({ value: item, label: item }))]}
        ariaLabel="Region filter"
      />

      <DropdownSelect
        value={status}
        onChange={setStatus}
        style={{ width: 140 }}
        options={[
          { value: '', label: 'All results' },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
        ]}
        ariaLabel="Result filter"
      />

      <input
        type="text"
        className="form-input"
        placeholder={placeholders[activeTab]}
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onSearch()}
        style={{ width: 280, maxWidth: '100%' }}
      />

      <button onClick={onSearch} className="btn btn-primary">Search</button>

      {activeTab !== 'transfer' && (
        <button onClick={onExport} disabled={exporting} className="btn btn-secondary">
          <span style={iconButtonText}>
            {exportDone ? <SuccessCheck /> : <Download className="w-4 h-4" />}
            {exporting ? 'Exporting...' : exportDone ? 'Exported' : exportLabels[activeTab]}
          </span>
        </button>
      )}
    </div>
  );
}

export default function AuditPage() {
  const { user } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<TabType>('update');
  const [updateItems, setUpdateItems] = useState<AuditRecord[]>([]);
  const [deleteItems, setDeleteItems] = useState<AuditRecord[]>([]);
  const [transferItems, setTransferItems] = useState<AuditTransfer[]>([]);
  const [updateTotal, setUpdateTotal] = useState(0);
  const [deleteTotal, setDeleteTotal] = useState(0);
  const [transferTotal, setTransferTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [region, setRegion] = useState('');
  const [status, setStatus] = useState('');
  const [keyword, setKeyword] = useState('');
  const applied = useRef({ region: '', status: '', keyword: '' });

  useEffect(() => {
    if (user && user.role !== 'HQ') {
      router.replace('/');
    }
  }, [user, router]);

  const fetchData = useCallback(async (nextPage: number) => {
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({
        page: String(nextPage),
        region: applied.current.region,
        status: applied.current.status,
        keyword: applied.current.keyword,
      });
      const res = await fetch(`/api/audit?${params}`);
      if (!res.ok) {
        throw new Error('Fetch failed');
      }
      const data = await res.json();
      setUpdateItems(data.updateRequests || []);
      setDeleteItems(data.deleteRequests || []);
      setTransferItems(data.transferRequests || []);
      setUpdateTotal(data.updateTotal || 0);
      setDeleteTotal(data.deleteTotal || 0);
      setTransferTotal(data.transferTotal || 0);
    } catch (error) {
      setUpdateItems([]);
      setDeleteItems([]);
      setTransferItems([]);
      setUpdateTotal(0);
      setDeleteTotal(0);
      setTransferTotal(0);
      setLoadError(error instanceof Error ? error.message : 'Failed to load. Please try again later');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'HQ') {
      fetchData(page);
    }
  }, [user, page, fetchData]);

  const handleSearch = () => {
    applied.current = { region, status, keyword };
    setPage(1);
    fetchData(1);
  };

  // After exporting, show a check on the button for 1.5 seconds so feedback is right where the user clicked
  const [exportDone, flashExportDone] = useSuccessFlash();

  const handleExport = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams({
        type: activeTab,
        region: applied.current.region,
        status: applied.current.status,
        keyword: applied.current.keyword,
      });
      const res = await fetch(`/api/audit/export?${params}`);
      if (!res.ok) {
        throw new Error('Couldn’t export');
      }
      const blob = await res.blob();
      const contentDisposition = res.headers.get('Content-Disposition') ?? '';
      const encoded = contentDisposition.match(/filename\*=UTF-8''([^\s;]+)/i)?.[1];
      const fallbackMap: Record<TabType, string> = {
        update: 'interorbit-change-log.csv',
        delete: 'interorbit-deletion-log.csv',
        transfer: 'interorbit-transfer-log.csv',
      };

      let filename = fallbackMap[activeTab];
      if (encoded) {
        try {
          filename = decodeURIComponent(encoded);
        } catch {
          filename = fallbackMap[activeTab];
        }
      }

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      flashExportDone();
    } catch {
      setToast({ message: 'Couldn’t export. Try again later.', type: 'error' });
    } finally {
      setExporting(false);
    }
  };

  if (!user || user.role !== 'HQ') {
    return (
      user
        ? <PageMessageState title="Access denied" description="Only HQ can view the audit log." />
        : <PageLoadingState />
    );
  }

  const tabStyle = (active: boolean): CSSProperties => ({
    padding: '11px 18px',
    border: 'none',
    borderBottom: active ? '2px solid var(--brand-400)' : '2px solid transparent',
    background: 'transparent',
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
    marginBottom: -1,
  });

  const currentItems = activeTab === 'update'
    ? updateItems
    : activeTab === 'delete'
      ? deleteItems
      : transferItems;
  const currentTotal = activeTab === 'update'
    ? updateTotal
    : activeTab === 'delete'
      ? deleteTotal
      : transferTotal;
  const totalPages = Math.max(1, Math.ceil(currentTotal / 20));

  const emptyLabels: Record<TabType, string> = {
    update: 'change',
    delete: 'deletion',
    transfer: 'transfer',
  };

  return (
    <div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>Log</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: '6px 0 0' }}>
          Review processed requests and direct admin actions for end-to-end traceability and compliance checks.
        </p>
      </div>

      <div style={{ display: 'flex', gap: 0, marginBottom: 16, borderBottom: '1px solid var(--border-default)' }}>
        <button onClick={() => { setActiveTab('update'); setPage(1); }} style={tabStyle(activeTab === 'update')}>
          Change Log
          <span style={{ marginLeft: 6, fontSize: 12, color: 'var(--text-dim)' }}>({updateTotal})</span>
        </button>
        <button onClick={() => { setActiveTab('delete'); setPage(1); }} style={tabStyle(activeTab === 'delete')}>
          Deletion Log
          <span style={{ marginLeft: 6, fontSize: 12, color: 'var(--text-dim)' }}>({deleteTotal})</span>
        </button>
        <button onClick={() => { setActiveTab('transfer'); setPage(1); }} style={tabStyle(activeTab === 'transfer')}>
          Transfer Log
          <span style={{ marginLeft: 6, fontSize: 12, color: 'var(--text-dim)' }}>({transferTotal})</span>
        </button>
      </div>

      <FilterBar
        region={region}
        setRegion={setRegion}
        status={status}
        setStatus={setStatus}
        keyword={keyword}
        setKeyword={setKeyword}
        onSearch={handleSearch}
        activeTab={activeTab}
        onExport={handleExport}
        exporting={exporting}
        exportDone={exportDone}
      />

      {loading && currentItems.length === 0 ? (
        <ContentLoadingState message="Loading audit data…" />
      ) : loadError && currentItems.length === 0 ? (
        <ContentMessageState
          title="Couldn’t load"
          description={loadError}
          tone="error"
          actionLabel="Reload"
          onAction={() => { void fetchData(page); }}
        />
      ) : currentItems.length === 0 ? (
        <ContentMessageState
          title={`No ${emptyLabels[activeTab]} records`}
          description="No matching entries."
        />
      ) : (
        <div
          className={`io-stagger io-stagger--rise${loading ? ' io-list--switching' : ''}`}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          {activeTab === 'transfer'
            ? transferItems.map((item) => <TransferAuditCard key={item.id} item={item} />)
            : (currentItems as AuditRecord[]).map((item) => (
                <AuditCard key={item.id} item={item} type={activeTab as 'update' | 'delete'} />
              ))}
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 24 }}>
          <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
            Previous
          </button>
          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Page {page} / {totalPages} · {currentTotal} total
          </span>
          <button className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
