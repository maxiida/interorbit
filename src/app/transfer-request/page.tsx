'use client';

import { useEffect, useState, useCallback, type CSSProperties } from 'react';
import { useAuth } from '@/components/AuthProvider';
import DropdownSelect from '@/components/DropdownSelect';
import { useRouter } from 'next/navigation';
import Toast from '@/components/Toast';
import {
  ContentLoadingState,
  ContentMessageState,
  PageLoadingState,
  PageMessageState,
} from '@/components/StateDisplay';
import {
  FileText,
  Chat,
  X,
  Warning,
  ClipboardText,
  Plus,
} from '@phosphor-icons/react';
const MessageSquare = Chat;
const AlertTriangle = Warning;
const ClipboardList = ClipboardText;

interface UserOption {
  id: string;
  displayName: string;
  localOffice: string;
  region: string;
  role: string;
}

interface TransferReq {
  id: number;
  region: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  transferredCount: number;
  createdAt: string;
  approvedAt: string | null;
  decisionComment: string;
  fromUser: { id: string; displayName: string; localOffice: string };
  toUser: { id: string; displayName: string; localOffice: string };
  approvedBy: { id: string; displayName: string } | null;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

const STATUS_COLOR: Record<string, string> = {
  pending: 'var(--warning)',
  approved: 'var(--success)',
  rejected: 'var(--error)',
};

const STATUS_BG: Record<string, string> = {
  pending: 'var(--warning-soft)',
  approved: 'var(--success-soft)',
  rejected: 'var(--error-soft)',
};

const badgeStyle = (status: TransferReq['status']): CSSProperties => ({
  padding: '4px 10px',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  background: STATUS_BG[status],
  color: STATUS_COLOR[status],
  border: `1px solid color-mix(in srgb, ${STATUS_COLOR[status]} 28%, transparent)`,
});

function RequestCard({ item }: { item: TransferReq }) {
  return (
    <div
      style={{
        background: 'var(--surface-1)',
        borderRadius: 14,
        overflow: 'hidden',
        border: '1px solid var(--border-default)',
        borderLeft: `3px solid ${STATUS_COLOR[item.status]}`,
      }}
    >
      <div style={{ padding: '14px 18px', background: STATUS_BG[item.status], borderBottom: '1px solid var(--border-default)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.8, marginBottom: 8 }}>
              Transfer the records of{' '}
              <span style={{ color: 'var(--error)' }}>{item.fromUser.displayName}{' '}</span>
              to{' '}
              <span style={{ color: 'var(--success)' }}>{item.toUser.displayName}</span>{' '}
              {item.toUser.localOffice && (
                <span style={{ fontSize: 12, color: 'var(--text-dim)', fontWeight: 400 }}>
                  ({item.toUser.localOffice})
                </span>
              )}
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
              <span style={{ color: 'var(--text-dim)' }}>Region: </span>
              <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{item.region || 'All regions'}</span>
              <span style={{ color: 'var(--text-dim)', margin: '0 8px' }}>·</span>
              <span style={{ color: 'var(--text-dim)' }}>Requested: </span>
              <span>{new Date(item.createdAt).toLocaleString('en-US')}</span>
            </div>

            {item.approvedBy && item.approvedAt && (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
                <span style={{ color: 'var(--text-dim)' }}>Approver: </span>
                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{item.approvedBy.displayName}</span>
                <span style={{ color: 'var(--text-dim)' }}>, {new Date(item.approvedAt).toLocaleString('en-US')}</span>
              </div>
            )}

            {item.reason && (
              <div
                style={{
                  marginTop: 8,
                  fontSize: 12,
                  color: 'var(--text-primary)',
                  background: 'var(--modal-surface-2)',
                  border: '1px solid var(--border-default)',
                  borderRadius: 10,
                  padding: '6px 10px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <FileText className="w-3 h-3" />
                Reason: {item.reason}
              </div>
            )}
            {item.decisionComment && (
              <div
                style={{
                  marginTop: 8,
                  fontSize: 12,
                  color: 'var(--warning)',
                  background: 'var(--warning-soft)',
                  border: '1px solid rgba(245, 158, 11, 0.28)',
                  borderRadius: 10,
                  padding: '6px 10px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <MessageSquare className="w-3 h-3" />
                Comment: {item.decisionComment}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, marginLeft: 12, flexShrink: 0 }}>
            <span style={badgeStyle(item.status)}>{STATUS_LABEL[item.status]}</span>
            {item.status === 'approved' && item.transferredCount > 0 && (
              <span
                style={{
                  fontSize: 12,
                  color: 'var(--success)',
                  fontWeight: 600,
                  background: 'var(--success-soft)',
                  border: '1px solid rgba(34, 197, 94, 0.24)',
                  borderRadius: 999,
                  padding: '4px 10px',
                }}
              >
                Transferred {item.transferredCount} records
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NewRequestModal({
  selfId,
  onClose,
  onSuccess,
}: {
  selfId: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [users, setUsers] = useState<UserOption[]>([]);
  const [toUserId, setToUserId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/users')
      .then((res) => res.json())
      .then((data: UserOption[]) => {
        setUsers(data.filter((user) => user.id !== selfId));
      })
      .catch(() => setError('Couldn’t load users'));
  }, [selfId]);

  const handleSubmit = async () => {
    if (!toUserId) {
      setError('Select the recipient');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/transfer-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromUserId: selfId,
          toUserId: parseInt(toUserId, 10),
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Couldn’t submit');
        return;
      }
      onSuccess();
    } catch {
      setError('Network error. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ width: 460, maxWidth: '95vw', padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            padding: '18px 20px',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--modal-surface-2)',
          }}
        >
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Request Record Transfer</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              Transfer records you own to someone else in your region; approval is required
            </div>
          </div>
          <button
            onClick={onClose}
            className="modal-close-btn"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div style={{ padding: '20px 24px' }}>
          {error && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--error-soft)',
                border: '1px solid rgba(239, 68, 68, 0.28)',
                color: 'var(--error)',
                fontSize: 13,
                marginBottom: 16,
              }}
            >
              {error}
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Recipient</label>
            <DropdownSelect
              value={toUserId}
              onChange={setToUserId}
              options={[
                { value: '', label: 'Choose a recipient' },
                ...users.map((user) => ({
                  value: String(user.id),
                  label: `${user.displayName}${user.localOffice ? ` (${user.localOffice})` : ''}`,
                })),
              ]}
              ariaLabel="Recipient"
            />
            <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 6 }}>
              Only members of your region are shown
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Reason</label>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Enter a reason (optional)"
              rows={3}
              className="form-textarea"
              style={{ minHeight: 96 }}
            />
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--warning-soft)',
              border: '1px solid rgba(245, 158, 11, 0.28)',
              fontSize: 12,
              color: 'var(--warning)',
              marginBottom: 20,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8 }}>
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              Once submitted, all records you own in this region will be transferred after a region admin or HQ approves.
            </span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button onClick={onClose} disabled={submitting} className="btn btn-secondary">Cancel</button>
            <button onClick={handleSubmit} disabled={submitting || !toUserId} className="btn btn-primary">
              {submitting ? 'Submitting...' : 'Submit request'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function TransferRequestPage() {
  const { user } = useAuth();
  const router = useRouter();

  const [requests, setRequests] = useState<TransferReq[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (user && user.role !== 'LOCAL') {
      router.replace('/');
    }
  }, [user, router]);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/transfer-request');
      if (!res.ok) {
        throw new Error('Fetch failed');
      }
      const data = await res.json();
      setRequests(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Couldn’t fetch transfers';
      setRequests([]);
      setLoadError(message);
      setToast({ message, type: 'error' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'LOCAL') {
      fetchRequests();
    }
  }, [user, fetchRequests]);

  const handleSuccess = () => {
    setShowModal(false);
    setToast({ message: 'Sent for approval', type: 'success' });
    fetchRequests();
  };

  if (!user || user.role !== 'LOCAL') {
    return (
      user
        ? <PageMessageState title="Access denied" description="This page is only available to local members." />
        : <PageLoadingState />
    );
  }

  const pending = requests.filter((item) => item.status === 'pending');
  const finished = requests.filter((item) => item.status !== 'pending');

  return (
    <div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 20, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>Request Record Transfer</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: '6px 0 0' }}>
            Change the relationship owner when someone moves, leaves or changes responsibilities; takes effect after approval.
          </p>
        </div>
        <button onClick={() => setShowModal(true)} className="btn btn-primary">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Plus className="w-4 h-4" />
            New transfer
          </span>
        </button>
      </div>

      {loading && requests.length === 0 ? (
        <ContentLoadingState message="Loading transfers…" />
      ) : loadError && requests.length === 0 ? (
        <ContentMessageState
          title="Couldn’t load"
          description={loadError}
          tone="error"
          actionLabel="Reload"
          onAction={() => { void fetchRequests(); }}
        />
      ) : requests.length === 0 ? (
        <ContentMessageState
          title="No transfers"
          description="No transfers yet."
          icon={<ClipboardList className="w-10 h-10" style={{ color: 'var(--text-dim)' }} />}
        />
      ) : (
        <div style={loading ? { opacity: 0.45, pointerEvents: 'none', transition: 'opacity 0.15s' } : undefined}>
          {pending.length > 0 && (
            <div style={{ marginBottom: 24 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--warning)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: 24,
                    height: 24,
                    padding: '0 8px',
                    borderRadius: 999,
                    background: 'var(--warning-soft)',
                    border: '1px solid rgba(245, 158, 11, 0.28)',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--warning)',
                  }}
                >
                  {pending.length}
                </span>
                Pending requests
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {pending.map((request) => <RequestCard key={request.id} item={request} />)}
              </div>
            </div>
          )}

          {finished.length > 0 && (
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 10 }}>
                Past requests ({finished.length} )
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {finished.map((request) => <RequestCard key={request.id} item={request} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {showModal && user && (
        <NewRequestModal
          selfId={user.id}
          onClose={() => setShowModal(false)}
          onSuccess={handleSuccess}
        />
      )}
    </div>
  );
}
