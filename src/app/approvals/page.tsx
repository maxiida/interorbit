'use client';

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowsLeftRight,
  ArrowRight,
  Buildings,
  CaretRight,
  ChartBar,
  Bell,
  ClipboardText,
  Eye,
  FileText,
  PencilSimple,
  DotsThree,
  PauseCircle,
  PlayCircle,
  MagnifyingGlass,
  Trash,
  UserPlus,
  Users,
  X,
} from '@phosphor-icons/react';
import StatStrip from '@/components/dashboard/shared/StatStrip';
import Toast from '@/components/Toast';
import { useAuth } from '@/components/AuthProvider';
import { useMockRole } from '@/components/MockRoleContext';
import DropdownSelect from '@/components/DropdownSelect';
import { EmployeeTag } from '@/components/EmployeeMultiSelect';
import MdmMemberDetailModal, { type MemberAccountDetail } from '@/components/MdmMemberDetailModal';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import RecordDetailModal from '@/components/RecordDetailModal';
import { ContentMessageState } from '@/components/StateDisplay';
import { useTabIndicator } from '@/components/motion/useTabIndicator';
import { OrbitLogoLoader, LoadingButton, startProgress, doneProgress } from '@/components/loading';
import { FIELD_LABELS, REGION_OPTIONS } from '@/lib/constants';
import { fetchUserDetail } from '@/lib/userDetail';
import { isRegionRole as isRegionRoleValue } from '@/lib/userRole';
import {
  buildTaskCenterMockAnnouncements,
  buildTaskCenterMockApprovals,
  taskCenterMockMemberCandidates,
} from '@/lib/mock/taskCenter';

const ArrowLeftRight = ArrowsLeftRight;
const BarChart3 = ChartBar;
const ClipboardCheck = ClipboardText;
const MoreHorizontal = DotsThree;
const Search = MagnifyingGlass;
const Trash2 = Trash;

type MainModule = 'relations' | 'orgDict';
type ApprovalTab = 'all' | 'update' | 'delete' | 'transfer' | 'autotrace';
type ApprovalStatus = 'pending' | 'approved' | 'rejected';
type ApprovalType = 'update' | 'delete' | 'transfer' | 'orgDict';
type OrgDictRequestType = 'create' | 'update' | 'delete';
type DataMode = 'live' | 'mock';

const APPROVAL_CHANGE_EVENT = 'approval-data-change';
// C1: how long the color sweep on a resolved row lasts; matches approvalResolved/Rejected in globals.css
const APPROVAL_FLASH_MS = 620;
const ALL_REGION_SCOPE = '__ALL_REGION__';
const ALL_REGION_LABEL = 'All regions';

const isAllRegionScope = (scopeRegion: string) => scopeRegion === ALL_REGION_SCOPE;

interface ApprovalRequester {
  id: string;
  displayName: string;
  region: string;
  localOffice: string;
}

interface ApprovalApprover {
  id: string;
  displayName: string;
}

interface ApprovalRecordSnapshot {
  id: number;
  orgName: string;
  contactName: string;
  contactTitle: string;
  department: string;
  city: string;
  region: string;
  stakeholderType: string;
  adminLevel: string;
  targetCategoryList: string;
  priority: string;
  maintainer: string;
  filler: string;
  maintainerOrg: string;
  remark: string;
  contactInfo: string;
  isDeleted: boolean;
}

interface OrgDictRequestItem {
  id: string;
  type: OrgDictRequestType;
  region: string;
  orgDictId: number | null;
  orgName: string;
  changes: string;
  reason: string;
  status: ApprovalStatus;
  createdAt: string;
  approvedAt: string | null;
  decisionComment: string;
  requestedBy: ApprovalRequester;
  approvedBy: ApprovalApprover | null;
  orgDict?: { id: number; orgName: string; region: string; isActive: boolean } | null;
}

interface ApprovalItem {
  id: number;
  type: ApprovalType;
  source: DataMode;
  status: ApprovalStatus;
  region: string;
  reason: string;
  createdAt: string;
  approvedAt: string | null;
  decisionComment: string;
  requestedBy: ApprovalRequester;
  approvedBy: ApprovalApprover | null;
  recordId?: number;
  localOffice?: string;
  changes?: Record<string, string | { label?: string; old?: string; new?: string } | undefined>;
  record?: ApprovalRecordSnapshot | null;
  transferredCount?: number;
  fromUser?: ApprovalRequester;
  toUser?: ApprovalRequester;
  orgDictRequestId?: string;
  orgDictRequestType?: OrgDictRequestType;
  orgDictOrgName?: string;
  orgDictChanges?: string;
  orgDict?: { id: number; orgName: string; region: string; isActive: boolean } | null;
}

interface AnnouncementItem {
  id: number;
  title: string;
  content: string;
  priority: 'normal' | 'high' | 'urgent';
  createdAt: string;
  expiresAt: string | null;
}

interface UserDirectoryItem {
  id: number;
  username: string;
  displayName: string;
  role: string;
  region: string;
  localOffice: string;
  isActive: boolean;
}

interface MemberRow {
  id: number | string;
  displayName: string;
  region: string;
  localOffice: string;
  isActive: boolean;
  isMock: boolean;
}

interface MemberCandidate {
  key: string;
  displayName: string;
  region: string;
  localOffice: string;
  source: DataMode;
}

interface ApprovalsPayload {
  updateRequests?: Array<{
    id: number;
    recordId: number;
    region: string;
    localOffice: string;
    status: ApprovalStatus;
    reason: string;
    createdAt: string;
    approvedAt: string | null;
    decisionComment: string;
    requestedBy: ApprovalRequester;
    approvedBy: ApprovalApprover | null;
    changes?: Record<string, string | { label?: string; old?: string; new?: string } | undefined>;
    record?: ApprovalRecordSnapshot | null;
  }>;
  deleteRequests?: Array<{
    id: number;
    recordId: number;
    region: string;
    localOffice: string;
    status: ApprovalStatus;
    reason: string;
    createdAt: string;
    approvedAt: string | null;
    decisionComment: string;
    requestedBy: ApprovalRequester;
    approvedBy: ApprovalApprover | null;
    record?: ApprovalRecordSnapshot | null;
  }>;
  transferRequests?: Array<{
    id: number;
    region: string;
    status: ApprovalStatus;
    reason: string;
    createdAt: string;
    approvedAt: string | null;
    decisionComment: string;
    requestedBy: ApprovalRequester;
    approvedBy: ApprovalApprover | null;
    transferredCount: number;
    fromUser: ApprovalRequester;
    toUser: ApprovalRequester;
  }>;
  orgDictRequests?: OrgDictRequestItem[];
}

const TYPE_LABEL: Record<ApprovalType, string> = {
  update: 'Edit',
  delete: 'Deletion',
  transfer: 'Transfer',
  orgDict: 'Office Change',
};

const ORG_DICT_TYPE_LABEL: Record<OrgDictRequestType, string> = {
  create: 'New Office',
  update: 'Edit Office',
  delete: 'Deactivate Office',
};

const STATUS_LABEL: Record<ApprovalStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

const TYPE_COLORS: Record<ApprovalType, { text: string; soft: string; border: string }> = {
  update: {
    text: 'var(--brand-400)',
    soft: 'rgba(111, 165, 255, 0.12)',
    border: 'rgba(111, 165, 255, 0.24)',
  },
  // Red and green are kept for decisions, so request types use blue / violet / cyan
  delete: {
    text: '#C4A1FF',
    soft: 'rgba(196, 161, 255, 0.12)',
    border: 'rgba(196, 161, 255, 0.26)',
  },
  transfer: {
    text: '#67D4F0',
    soft: 'rgba(103, 212, 240, 0.12)',
    border: 'rgba(103, 212, 240, 0.26)',
  },
  orgDict: {
    text: '#c084fc',
    soft: 'rgba(192, 132, 252, 0.12)',
    border: 'rgba(192, 132, 252, 0.28)',
  },
};

const ORG_DICT_TYPE_COLORS: Record<OrgDictRequestType, { text: string; soft: string; border: string }> = {
  create: {
    text: 'var(--success)',
    soft: 'var(--success-soft)',
    border: 'rgba(34, 197, 94, 0.24)',
  },
  update: {
    text: 'var(--brand-400)',
    soft: 'rgba(111, 165, 255, 0.12)',
    border: 'rgba(111, 165, 255, 0.24)',
  },
  delete: {
    text: 'var(--error)',
    soft: 'var(--error-soft)',
    border: 'rgba(239, 68, 68, 0.28)',
  },
};

const STATUS_COLORS: Record<ApprovalStatus, { text: string; soft: string; border: string }> = {
  pending: {
    text: 'var(--warning)',
    soft: 'var(--warning-soft)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
  approved: {
    text: 'var(--success)',
    soft: 'var(--success-soft)',
    border: 'rgba(34, 197, 94, 0.24)',
  },
  rejected: {
    text: 'var(--error)',
    soft: 'var(--error-soft)',
    border: 'rgba(239, 68, 68, 0.28)',
  },
};

const ANNOUNCEMENT_COLORS: Record<AnnouncementItem['priority'], { text: string; soft: string; border: string; label: string }> = {
  normal: {
    text: 'var(--text-secondary)',
    soft: 'var(--surface-2)',
    border: 'var(--border-default)',
    label: 'Normal',
  },
  high: {
    text: 'var(--warning)',
    soft: 'var(--warning-soft)',
    border: 'rgba(245, 158, 11, 0.28)',
    label: 'Important',
  },
  urgent: {
    text: 'var(--error)',
    soft: 'var(--error-soft)',
    border: 'rgba(239, 68, 68, 0.28)',
    label: 'Urgent',
  },
};

const iconButtonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

function formatDateTime(value: string | null) {
  if (!value) return '--';
  return new Date(value).toLocaleString('en-US');
}

const TYPE_ICON: Partial<Record<ApprovalType, ReactNode>> = {
  update: <PencilSimple size={13} />,
  delete: <Trash size={13} />,
  transfer: <ArrowsLeftRight size={13} />,
};

function badgeStyle(color: { text: string; soft: string; border: string }): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '4px 10px',
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    color: color.text,
    background: color.soft,
    border: `1px solid ${color.border}`,
  };
}

function flattenApprovals(payload: ApprovalsPayload, source: DataMode): ApprovalItem[] {
  const updateItems = (payload.updateRequests || []).map((item) => ({
    id: item.id,
    type: 'update' as const,
    source,
    status: item.status,
    region: item.region,
    reason: item.reason,
    createdAt: item.createdAt,
    approvedAt: item.approvedAt,
    decisionComment: item.decisionComment,
    requestedBy: item.requestedBy,
    approvedBy: item.approvedBy,
    recordId: item.recordId,
    localOffice: item.localOffice,
    changes: item.changes,
    record: item.record,
  }));

  const deleteItems = (payload.deleteRequests || []).map((item) => ({
    id: item.id,
    type: 'delete' as const,
    source,
    status: item.status,
    region: item.region,
    reason: item.reason,
    createdAt: item.createdAt,
    approvedAt: item.approvedAt,
    decisionComment: item.decisionComment,
    requestedBy: item.requestedBy,
    approvedBy: item.approvedBy,
    recordId: item.recordId,
    localOffice: item.localOffice,
    record: item.record,
  }));

  // Seeded demo transfers and office requests have no approval endpoint; the page decides them locally.
  const transferItems = (payload.transferRequests || []).map((item) => ({
    id: item.id,
    type: 'transfer' as const,
    source: (item as { isDemo?: boolean }).isDemo ? 'mock' as const : source,
    status: item.status,
    region: item.region,
    reason: item.reason,
    createdAt: item.createdAt,
    approvedAt: item.approvedAt,
    decisionComment: item.decisionComment,
    requestedBy: item.requestedBy,
    approvedBy: item.approvedBy,
    transferredCount: item.transferredCount,
    fromUser: item.fromUser,
    toUser: item.toUser,
  }));

  const orgDictItems = (payload.orgDictRequests || []).map((item) => ({
    id: 0 as number,
    type: 'orgDict' as const,
    source: (item as { isDemo?: boolean }).isDemo ? 'mock' as const : source,
    status: item.status,
    region: item.region,
    reason: item.reason,
    createdAt: item.createdAt,
    approvedAt: item.approvedAt,
    decisionComment: item.decisionComment,
    requestedBy: item.requestedBy,
    approvedBy: item.approvedBy,
    orgDictRequestId: item.id,
    orgDictRequestType: item.type,
    orgDictOrgName: item.type === 'create' ? item.orgName : (item.orgDict?.orgName || ''),
    orgDictChanges: item.changes,
    orgDict: item.orgDict,
  }));

  return [...updateItems, ...deleteItems, ...transferItems, ...orgDictItems].sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  );
}

function buildMockApprovals(scopeRegion: string) {
  if (isAllRegionScope(scopeRegion)) {
    return REGION_OPTIONS.flatMap((option) => flattenApprovals(buildTaskCenterMockApprovals(option), 'mock'));
  }

  return flattenApprovals(buildTaskCenterMockApprovals(scopeRegion), 'mock');
}

function buildMockMembers(scopeRegion: string): MemberRow[] {
  const scopedCandidates = taskCenterMockMemberCandidates
    .filter((item) => item.region === scopeRegion)
    .slice(0, 4);

  return scopedCandidates.map((item, index) => ({
    id: `mock-member-${scopeRegion}-${index}`,
    displayName: item.displayName,
    region: item.region,
    localOffice: item.localOffice,
    isActive: index !== 2,
    isMock: true,
  }));
}

function buildMemberCandidates(allUsers: UserDirectoryItem[], scopeRegion: string, includeMock: boolean): MemberCandidate[] {
  const items: MemberCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (displayName: string, localOffice: string, region: string, source: DataMode) => {
    const key = `${displayName}-${localOffice}-${region}`;
    if (!displayName || !region || seen.has(key)) return;
    seen.add(key);
    items.push({
      key,
      displayName,
      localOffice,
      region,
      source,
    });
  };

  allUsers
    .filter((item) => item.role === 'LOCAL' && item.region === scopeRegion)
    .forEach((item) => pushCandidate(item.displayName, item.localOffice, item.region, 'live'));

  if (includeMock) {
    taskCenterMockMemberCandidates
      .filter((item) => item.region === scopeRegion)
      .forEach((item) => pushCandidate(item.displayName, item.localOffice, item.region, 'mock'));
  }

  return items;
}

function approvalTitle(item: ApprovalItem) {
  if (item.type === 'transfer') {
    return `${item.fromUser?.displayName || '--'} -> ${item.toUser?.displayName || '--'}`;
  }

  if (item.type === 'orgDict') {
    return item.orgDictOrgName || 'Office change';
  }

  return item.record?.orgName || `Record #${item.recordId || item.id}`;
}

function approvalSubline(item: ApprovalItem) {
  if (item.type === 'transfer') {
    const fromOffice = item.fromUser?.localOffice ? ` (${item.fromUser.localOffice})` : '';
    const toOffice = item.toUser?.localOffice ? ` (${item.toUser.localOffice})` : '';
    return `${item.fromUser?.displayName || '--'}${fromOffice} -> ${item.toUser?.displayName || '--'}${toOffice}`;
  }

  if (item.type === 'orgDict') {
    return ORG_DICT_TYPE_LABEL[item.orgDictRequestType || 'create'];
  }

  return [item.record?.contactTitle, item.record?.contactName].filter(Boolean).join(' / ') || 'Relationship info change';
}

function compactDateTime(value?: string | null) {
  if (!value) return '--';
  return new Date(value).toLocaleString('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isAutoTrace(item: ApprovalItem): boolean {
  return item.reason === 'Admin direct edit' || item.reason === 'Admin direct delete';
}

const AUTOTRACE_LABEL: Partial<Record<ApprovalType, string>> = {
  update: 'Edit history',
  delete: 'Deletion history',
};

const AUTOTRACE_COLORS: Record<'update' | 'delete', { text: string; soft: string; border: string }> = {
  update: {
    text: 'var(--warning)',
    soft: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.28)',
  },
  delete: {
    text: 'var(--error)',
    soft: 'var(--error-soft)',
    border: 'rgba(239, 68, 68, 0.28)',
  },
};

function approvalKeywordMatched(item: ApprovalItem, keyword: string) {
  const normalized = keyword.trim().toLowerCase();
  if (!normalized) return true;

  const fields = [
    TYPE_LABEL[item.type],
    item.requestedBy.displayName,
    item.requestedBy.localOffice,
    item.requestedBy.region,
    item.reason,
    item.decisionComment,
    item.record?.orgName,
    item.record?.contactName,
    item.record?.contactTitle,
    item.orgDictOrgName,
    item.orgDictRequestType ? ORG_DICT_TYPE_LABEL[item.orgDictRequestType] : undefined,
    item.fromUser?.displayName,
    item.fromUser?.localOffice,
    item.toUser?.displayName,
    item.toUser?.localOffice,
  ]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());

  return fields.some((value) => value.includes(normalized));
}

function autotraceOrgName(item: ApprovalItem) {
  return item.record?.maintainerOrg || item.localOffice || item.requestedBy.localOffice || '--';
}

function requesterToMdmResult(requester: ApprovalRequester): MdmMemberResult {
  return {
    id: requester.id,
    code: requester.id,
    sapEmployeeNumber: requester.id,
    adDomainAccount: '',
    name: requester.displayName,
    companyEmail: '',
    organization: '',
    organizationName: requester.localOffice || requester.region,
    company: '',
    companyName: '',
    positionName: '',
    dutyName: '',
    avatar: '',
    employeeStatusName: '',
    leaderName: '',
    mobilePhone: '',
    imUserId: '',
    isOrganLeader: false,
  };
}

function relationTargetLabel(item: ApprovalItem): string {
  return [
    item.record?.city,
    item.record?.orgName,
    item.record?.contactTitle,
    item.record?.contactName,
  ].filter(Boolean).join(' ') || 'No target info provided';
}

function MainTabButton({
  active,
  label,
  icon: Icon,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: typeof BarChart3;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`dashboard-tab ${active ? 'dashboard-tab--active' : ''}`} onClick={onClick}>
      <Icon className="h-4 w-4" />
      <span>{label}</span>
    </button>
  );
}

function DashboardMetricCard({
  label,
  value,
  accent,
  icon: Icon,
  caption,
}: {
  label: string;
  value: string | number;
  accent: string;
  icon: typeof BarChart3;
  caption?: string;
}) {
  return (
    <div className="apv-metric">
      <div className="apv-metric__head">
        <span className="apv-metric__icon" style={{ color: accent, background: `color-mix(in srgb, ${accent} 14%, transparent)` }}>
          <Icon className="h-4 w-4" />
        </span>
        {label}
      </div>
      <div className="apv-metric__value" style={{ color: accent }}>{value}</div>
      {caption && <div className="apv-metric__cap">{caption}</div>}
    </div>
  );
}

/** Field / Now / Proposed table: the old value is struck through, the new one is highlighted. */
function ChangesDiff({
  changes,
  record,
}: {
  changes: Record<string, any>;
  record?: ApprovalRecordSnapshot | null;
}) {
  const entries = Object.entries(changes);

  if (entries.length === 0) {
    return <div className="apv-empty">No field changes</div>;
  }

  return (
    <table className="apv-diff">
      <thead>
        <tr><th>Field</th><th>Now</th><th>Proposed</th></tr>
      </thead>
      <tbody>
        {entries.map(([key, entry]) => {
          const isRich = typeof entry === 'object' && entry !== null && 'new' in entry;
          const label = isRich ? (entry.label || FIELD_LABELS[key] || key) : (FIELD_LABELS[key] || key);
          const previousValue = isRich
            ? String(entry.oldDisplay ?? entry.old ?? '')
            : (record ? String(record[key as keyof ApprovalRecordSnapshot] ?? '') : '');
          const nextValue = isRich
            ? String(entry.newDisplay ?? entry.new ?? '')
            : String(entry ?? '');
          const changed = previousValue !== nextValue;
          return (
            <tr key={key}>
              <td>{label}</td>
              <td>{previousValue ? <span className={changed ? 'apv-old' : ''}>{previousValue}</span> : <span className="apv-emptyv">empty</span>}</td>
              <td>{nextValue ? <span className={changed ? 'apv-new' : ''}>{nextValue}</span> : <span className="apv-emptyv">empty</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ApprovalDetailModal({
  item,
  canHandle,
  processing,
  decisionComment,
  onDecisionCommentChange,
  requesterDetailMap,
  onOpenRequesterDetail,
  onOpenRecordDetail,
  onClose,
  onAction,
}: {
  item: ApprovalItem;
  canHandle: boolean;
  processing: boolean;
  decisionComment: string;
  onDecisionCommentChange: (value: string) => void;
  requesterDetailMap: Record<string, MdmMemberResult>;
  onOpenRequesterDetail: (requester: ApprovalRequester) => void;
  onOpenRecordDetail: (recordId: number) => void;
  onClose: () => void;
  onAction: (action: 'approve' | 'reject') => void;
}) {
  const isUpdateRequest = item.type === 'update';
  const isDeleteRequest = item.type === 'delete';
  const isOrgDictRequest = item.type === 'orgDict';
  const isTrace = isAutoTrace(item);
  const traceTitle = item.type === 'delete' ? 'Deletion history' : 'Edit history';
  const traceActorLabel = item.type === 'delete' ? 'Deleted by' : 'Edited by';
  const requesterEmployee = requesterDetailMap[item.requestedBy.id] ?? requesterToMdmResult(item.requestedBy);
  const applicantOffice = requesterEmployee.secondaryOrgName || item.requestedBy.localOffice || item.localOffice || item.requestedBy.region || 'Unknown office';
  const targetSummary = relationTargetLabel(item);

  if (isOrgDictRequest || isUpdateRequest || isDeleteRequest) {
    const orgDictType = item.orgDictRequestType;
    const kindLabel = isOrgDictRequest
      ? (orgDictType ? ORG_DICT_TYPE_LABEL[orgDictType] : 'Office change')
      : isTrace ? traceTitle : isDeleteRequest ? 'Deletion request' : 'Edit request';
    const kindColor = isOrgDictRequest
      ? (orgDictType ? ORG_DICT_TYPE_COLORS[orgDictType] : TYPE_COLORS.orgDict)
      : TYPE_COLORS[item.type];
    const KindIcon = isDeleteRequest ? Trash2 : isOrgDictRequest ? Buildings : FileText;
    const firstName = (item.requestedBy.displayName || 'the requester').split(' ')[0];
    const record = item.record;
    let orgDictChanges: Record<string, unknown> = {};
    try { orgDictChanges = item.orgDictChanges ? JSON.parse(item.orgDictChanges) : {}; } catch {}
    const contactInitials = (record?.contactName || targetSummary || '?').replace(/^(Rep\.|Sen\.|Hon\.|Dr\.|Mayor) /, '').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

    return (
      <div className="modal-overlay modal-overlay--soft" onClick={onClose}>
        <div className={`modal-content apv-modal${isUpdateRequest ? ' apv-modal--wide' : ''}`} onClick={(event) => event.stopPropagation()}>
          <div className="apv-modal__head">
            <span className="apv-modal__icon" style={{ color: kindColor.text, background: kindColor.soft }}>
              <KindIcon className="h-4 w-4" />
            </span>
            <div className="apv-modal__heading">
              <h2>{kindLabel}</h2>
              <div className="apv-modal__sub">
                {isTrace ? `${traceActorLabel} ` : ''}<button type="button" className="apv-modal__who" onClick={() => onOpenRequesterDetail(item.requestedBy)}>{item.requestedBy.displayName}</button> · {applicantOffice} · {compactDateTime(item.createdAt)}
              </div>
            </div>
            <span className="apv-modal__status" style={badgeStyle(STATUS_COLORS[item.status])}>{STATUS_LABEL[item.status]}</span>
            <button type="button" className="rel-modal__close" onClick={onClose} aria-label="Close approval details">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="apv-modal__body">
            <div className="apv-sec-t apv-sec-t--first">{isOrgDictRequest ? 'Office' : 'Relationship'}</div>
            {isOrgDictRequest ? (
              <div className="apv-target">
                <span className="apv-target__avatar apv-target__avatar--icon" style={{ color: kindColor.text, background: kindColor.soft }}><Buildings className="h-4 w-4" /></span>
                <div className="apv-target__text">
                  <div className="apv-target__title">{item.orgDictOrgName || '--'}</div>
                  <div className="apv-target__sub">{item.region || '--'}</div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="apv-target"
                disabled={!item.recordId}
                onClick={() => item.recordId && onOpenRecordDetail(item.recordId)}
              >
                <span className="apv-target__avatar">{contactInitials}</span>
                <div className="apv-target__text">
                  <div className="apv-target__title">{record?.contactName || targetSummary}</div>
                  <div className="apv-target__sub">{[record?.contactTitle, record?.orgName, record?.city].filter(Boolean).join(' · ') || '--'}</div>
                </div>
                {item.recordId ? <span className="apv-target__open">Open <ArrowRight className="h-3 w-3" /></span> : null}
              </button>
            )}

            {isUpdateRequest && (
              <>
                <div className="apv-sec-t">Changes</div>
                {item.changes ? <ChangesDiff changes={item.changes} record={item.record} /> : <div className="apv-empty">No field change details</div>}
              </>
            )}

            {isOrgDictRequest && orgDictType === 'update' && (typeof orgDictChanges.orgName === 'string' || typeof orgDictChanges.sortOrder === 'number') && (
              <>
                <div className="apv-sec-t">Changes</div>
                <div className="rel-box rel-kv">
                  {typeof orgDictChanges.orgName === 'string' && (<><div className="rel-kv__k">New name</div><div className="rel-kv__v">{orgDictChanges.orgName}</div></>)}
                  {typeof orgDictChanges.sortOrder === 'number' && (<><div className="rel-kv__k">New sort order</div><div className="rel-kv__v">{String(orgDictChanges.sortOrder)}</div></>)}
                </div>
              </>
            )}

            {isDeleteRequest && !isTrace && item.status === 'pending' && (
              <>
                <div className="apv-sec-t">Impact</div>
                <div className="apv-warn">The relationship and its logged activities are removed as soon as you approve.</div>
              </>
            )}

            <div className="apv-sec-t">{isTrace ? 'Note' : `Reason from ${firstName}`}</div>
            <div className="apv-quote">{item.reason || (isTrace ? 'No note' : 'No reason given')}</div>

            {canHandle ? (
              <>
                <div className="apv-sec-t">Your comment <span className="apv-sec-t__hint">(optional, sent to {firstName})</span></div>
                <textarea
                  className="form-textarea apv-comment"
                  rows={2}
                  placeholder="Add a note"
                  value={decisionComment}
                  onChange={(event) => onDecisionCommentChange(event.target.value)}
                />
              </>
            ) : (item.approvedBy?.displayName || item.decisionComment) ? (
              <>
                <div className="apv-sec-t">Decision</div>
                <div className="rel-box rel-kv">
                  {item.approvedBy?.displayName && (<><div className="rel-kv__k">Reviewed by</div><div className="rel-kv__v">{item.approvedBy.displayName}</div></>)}
                  {item.decisionComment && (<><div className="rel-kv__k">Comment</div><div className="rel-kv__v">{item.decisionComment}</div></>)}
                </div>
              </>
            ) : null}
          </div>

          <div className="apv-modal__foot">
            {canHandle ? (
              <>
                <span className="apv-modal__hint">{isDeleteRequest ? 'Deletion happens as soon as you approve.' : 'Changes apply as soon as you approve.'}</span>
                <button type="button" className="btn btn-secondary" disabled={processing} onClick={() => onAction('reject')}>
                  {processing ? 'Processing...' : 'Reject'}
                </button>
                <button type="button" className={`btn ${isDeleteRequest ? 'btn-danger' : 'btn-primary'}`} disabled={processing} onClick={() => onAction('approve')}>
                  {processing ? 'Processing...' : isDeleteRequest ? 'Approve deletion' : 'Approve'}
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Ownership transfer: same popup shell as the other requests.
  const firstName = (item.requestedBy.displayName || 'the requester').split(' ')[0];
  const personRow = (user?: ApprovalRequester) => (
    <span>
      {user?.displayName || '--'}
      {user?.localOffice ? <span className="rel-muted"> · {user.localOffice}</span> : null}
    </span>
  );
  return (
    <div className="modal-overlay modal-overlay--soft" onClick={onClose}>
      <div className="modal-content apv-modal" onClick={(event) => event.stopPropagation()}>
        <div className="apv-modal__head">
          <span className="apv-modal__icon" style={{ color: TYPE_COLORS[item.type].text, background: TYPE_COLORS[item.type].soft }}>
            <ArrowLeftRight className="h-4 w-4" />
          </span>
          <div className="apv-modal__heading">
            <h2>{TYPE_LABEL[item.type]} request</h2>
            <div className="apv-modal__sub"><button type="button" className="apv-modal__who" onClick={() => onOpenRequesterDetail(item.requestedBy)}>{item.requestedBy.displayName}</button> · {applicantOffice} · {compactDateTime(item.createdAt)}</div>
          </div>
          <span className="apv-modal__status" style={badgeStyle(STATUS_COLORS[item.status])}>{STATUS_LABEL[item.status]}</span>
          <button type="button" className="rel-modal__close" onClick={onClose} aria-label="Close approval details">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="apv-modal__body">
          <div className="apv-sec-t apv-sec-t--first">Transfer</div>
          <div className="rel-box rel-kv">
            <div className="rel-kv__k">From</div><div className="rel-kv__v">{personRow(item.fromUser)}</div>
            <div className="rel-kv__k">To</div><div className="rel-kv__v">{personRow(item.toUser)}</div>
            <div className="rel-kv__k">Result</div>
            <div className="rel-kv__v">{item.status === 'approved' ? `${item.transferredCount || 0} relationships moved` : 'Not moved yet'}</div>
          </div>

          <div className="apv-sec-t">Reason from {firstName}</div>
          <div className="apv-quote">{item.reason || 'No reason given'}</div>

          {canHandle ? (
            <>
              <div className="apv-sec-t">Your comment <span className="apv-sec-t__hint">(optional, sent to {firstName})</span></div>
              <textarea
                className="form-textarea apv-comment"
                rows={2}
                placeholder="Add a note"
                value={decisionComment}
                onChange={(event) => onDecisionCommentChange(event.target.value)}
              />
            </>
          ) : (item.approvedBy?.displayName || item.decisionComment) ? (
            <>
              <div className="apv-sec-t">Decision</div>
              <div className="rel-box rel-kv">
                {item.approvedBy?.displayName && (<><div className="rel-kv__k">Reviewed by</div><div className="rel-kv__v">{item.approvedBy.displayName}{item.approvedAt ? <span className="rel-muted"> · {compactDateTime(item.approvedAt)}</span> : null}</div></>)}
                {item.decisionComment && (<><div className="rel-kv__k">Comment</div><div className="rel-kv__v">{item.decisionComment}</div></>)}
              </div>
            </>
          ) : null}
        </div>

        <div className="apv-modal__foot">
          {canHandle ? (
            <>
              <span className="apv-modal__hint">Relationships move as soon as you approve.</span>
              <button type="button" className="btn btn-secondary" disabled={processing} onClick={() => onAction('reject')}>
                {processing ? 'Processing...' : 'Reject'}
              </button>
              <button type="button" className="btn btn-primary" disabled={processing} onClick={() => onAction('approve')}>
                {processing ? 'Processing...' : 'Approve'}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
          )}
        </div>
      </div>
    </div>
  );
}

function MemberTransferModal({
  member,
  targets,
  targetId,
  reason,
  submitting,
  onTargetChange,
  onReasonChange,
  onClose,
  onSubmit,
}: {
  member: MemberRow;
  targets: Array<{ id: string; label: string; description: string }>;
  targetId: string;
  reason: string;
  submitting: boolean;
  onTargetChange: (value: string) => void;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        style={{ width: 'min(520px, 95vw)', maxWidth: 'min(520px, 95vw)', padding: 0, overflow: 'hidden' }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Transfer Ownership</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              Start a record transfer for "{member.displayName}"
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="modal-close-btn"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div style={{ padding: '20px 24px' }}>
          <div className="form-group">
            <label className="form-label">Current member</label>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--border-default)',
                background: 'var(--modal-surface-2)',
                color: 'var(--text-primary)',
                fontSize: 13,
              }}
            >
              {member.displayName}
              {member.localOffice ? ` (${member.localOffice})` : ''}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Recipient</label>
            <DropdownSelect
              value={targetId}
              onChange={onTargetChange}
              options={[
                { value: '', label: 'Select a recipient' },
                ...targets.map((target) => ({
                  value: target.id,
                  label: `${target.label}${target.description ? ` | ${target.description}` : ''}`,
                })),
              ]}
              ariaLabel="Recipient"
            />
            <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 6 }}>
              Only members in the current region who can receive records are shown
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Reason</label>
            <textarea
              className="form-textarea"
              rows={4}
              placeholder="e.g. role change; a new owner takes over"
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
              style={{ minHeight: 112 }}
            />
          </div>

          <div
            style={{
              marginTop: 14,
              padding: '10px 12px',
              borderRadius: 10,
              border: '1px solid rgba(245, 158, 11, 0.28)',
              background: 'var(--warning-soft)',
              color: 'var(--warning)',
              fontSize: 12,
              lineHeight: 1.8,
            }}
          >
            The transfer goes to the transfer panel on the right, where an admin continues in Members.
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={onSubmit} disabled={submitting || !targetId}>
              {submitting ? 'Submitting...' : 'Submit Transfer'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MemberActionConfirmModal({
  title,
  description,
  confirmLabel,
  confirmTone,
  loading,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone: 'primary' | 'danger';
  loading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ width: 'min(420px, 94vw)' }} onClick={(event) => event.stopPropagation()}>
        <h3 style={{ margin: '0 0 12px', fontSize: 16, color: 'var(--text-primary)' }}>{title}</h3>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.8 }}>{description}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>Cancel</button>
          <LoadingButton loading={loading} className={`btn ${confirmTone === 'danger' ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>
            {confirmLabel}
          </LoadingButton>
        </div>
      </div>
    </div>
  );
}

function TransferRequestsModal({
  items,
  comments,
  processingId,
  requesterDetailMap,
  onCommentChange,
  onOpenRequesterDetail,
  onAction,
  onClose,
}: {
  items: ApprovalItem[];
  comments: Record<number, string>;
  processingId: number | null;
  requesterDetailMap: Record<string, MdmMemberResult>;
  onCommentChange: (id: number, value: string) => void;
  onOpenRequesterDetail: (requester: ApprovalRequester) => void;
  onAction: (item: ApprovalItem, action: 'approve' | 'reject') => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        style={{ width: 'min(920px, 96vw)', maxWidth: 'min(920px, 96vw)', padding: 0, overflow: 'hidden' }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Transfers</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              Handle record transfers in Members
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="modal-close-btn"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div style={{ maxHeight: '78vh', overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.length === 0 ? (
            <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
              No transfers.
            </div>
          ) : (
            items.map((item) => (
              <div
                key={`${item.type}-${item.id}`}
                className="card"
                style={{
                  padding: 16,
                  borderLeft: `3px solid ${TYPE_COLORS.transfer.text}`,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                      <span style={badgeStyle(TYPE_COLORS.transfer)}>{TYPE_LABEL.transfer}</span>
                      <span style={badgeStyle(STATUS_COLORS[item.status])}>{STATUS_LABEL[item.status]}</span>
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{approvalTitle(item)}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.8 }}>
                      {item.reason || 'No reason given'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                      <EmployeeTag
                        employee={requesterDetailMap[item.requestedBy.id] ?? requesterToMdmResult(item.requestedBy)}
                        onClick={() => onOpenRequesterDetail(item.requestedBy)}
                      />
                      <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>{formatDateTime(item.createdAt)}</span>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {item.status === 'approved' ? `Transferred ${item.transferredCount || 0} records` : item.status === 'rejected' ? 'Returned for changes' : 'Pending'}
                  </div>
                </div>

                {item.status === 'pending' ? (
                  <>
                    <textarea
                      className="form-textarea"
                      rows={3}
                      placeholder="Processing note (optional)"
                      value={comments[item.id] || ''}
                      onChange={(event) => onCommentChange(item.id, event.target.value)}
                      style={{ minHeight: 88, marginTop: 14 }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={processingId === item.id}
                        onClick={() => onAction(item, 'reject')}
                      >
                        {processingId === item.id ? 'Processing...' : 'Return for changes'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={processingId === item.id}
                        onClick={() => onAction(item, 'approve')}
                      >
                        {processingId === item.id ? 'Processing...' : 'Confirm'}
                      </button>
                    </div>
                  </>
                ) : item.decisionComment ? (
                  <div
                    style={{
                      marginTop: 12,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: item.status === 'approved' ? 'var(--success-soft)' : 'var(--warning-soft)',
                      border: item.status === 'approved'
                        ? '1px solid rgba(34, 197, 94, 0.24)'
                        : '1px solid rgba(245, 158, 11, 0.28)',
                      fontSize: 12,
                      color: item.status === 'approved' ? 'var(--success)' : 'var(--warning)',
                    }}
                  >
                    Note: {item.decisionComment}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function TaskCenterPage() {
  const { user } = useAuth();
  const { effectiveRole } = useMockRole();
  const activeRole = user?.isMock ? effectiveRole : user?.role;
  const isHqRole = activeRole === 'HQ';
  const isRegionRole = isRegionRoleValue(activeRole);
  const userScopeRegion = user?.effectiveRegion || user?.region || 'California';
  const router = useRouter();

  const [mainModule, setMainModule] = useState<MainModule>('relations');
  const [approvalTab, setApprovalTab] = useState<ApprovalTab>('all');
  // Handled requests are folded away by default so only what needs review is in view
  const [processedOpen, setProcessedOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('');
  // The summary numbers can be folded away; the choice is remembered on this computer.
  const [showStats, setShowStats] = useState(true);
  useEffect(() => {
    try { if (window.localStorage.getItem('approvals-summary') === 'hidden') setShowStats(false); } catch {}
  }, []);
  const toggleStats = () => {
    setShowStats((open) => {
      try { window.localStorage.setItem('approvals-summary', open ? 'hidden' : 'shown'); } catch {}
      return !open;
    });
  };
  const [orgDictStatusFilter, setOrgDictStatusFilter] = useState<string>('');
  const [orgDictKeyword, setOrgDictKeyword] = useState('');
  const [approvalKeyword, setApprovalKeyword] = useState('');
  const [scopeRegion, setScopeRegion] = useState(ALL_REGION_SCOPE);
  const [selectedApproval, setSelectedApproval] = useState<ApprovalItem | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<number | null>(null);
  const [detailMember, setDetailMember] = useState<MdmMemberResult | null>(null);
  const [detailAccount, setDetailAccount] = useState<MemberAccountDetail | undefined>(undefined);
  const [requesterDetailMap, setRequesterDetailMap] = useState<Record<string, MdmMemberResult>>({});
  const [decisionComment, setDecisionComment] = useState('');
  // Sliding highlight for the approval type tabs.
  // The top-level module tabs keep the original design (same as the HQ dashboard and Members), with no slider.
  const { containerRef: approvalTabsRef, indicatorStyle: approvalIndicatorStyle } =
    useTabIndicator<HTMLDivElement>(approvalTab);
  // C1: a just-processed row gets a color sweep, then leaves with the list refresh
  const [resolvedFlash, setResolvedFlash] = useState<{ key: string; action: 'approve' | 'reject' } | null>(null);
  const [memberSearchKeyword, setMemberSearchKeyword] = useState('');
  const [memberMenu, setMemberMenu] = useState<{ member: MemberRow; top: number; left: number } | null>(null);
  const [transferModalMember, setTransferModalMember] = useState<MemberRow | null>(null);
  const [showTransferRequestsModal, setShowTransferRequestsModal] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferSubmitting, setTransferSubmitting] = useState(false);
  const [transferProcessingId, setTransferProcessingId] = useState<number | null>(null);
  const [transferDecisionComments, setTransferDecisionComments] = useState<Record<number, string>>({});
  const [mockApprovals, setMockApprovals] = useState<ApprovalItem[] | null>(null);
  const [mockMembers, setMockMembers] = useState<MemberRow[] | null>(null);
  const [removedMemberIds, setRemovedMemberIds] = useState<string[]>([]);
  const [pendingMemberAction, setPendingMemberAction] = useState<{ member: MemberRow; action: 'pause' | 'resume' | 'remove' } | null>(null);
  const [memberPermissionMap, setMemberPermissionMap] = useState<Record<string, 'Region' | 'Local'>>({});

  const storageNs = user?.isMock ? 'demo' : 'live';
  const removedMembersKey = `interorbit:${storageNs}:task-center-removed-members`;
  const memberPermissionsKey = `interorbit:${storageNs}:task-center-member-permissions`;

  const [liveApprovals, setLiveApprovals] = useState<ApprovalItem[]>([]);
  const [liveAnnouncements, setLiveAnnouncements] = useState<AnnouncementItem[]>([]);
  const [allUsers, setAllUsers] = useState<UserDirectoryItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decisionSubmitting, setDecisionSubmitting] = useState(false);
  const [memberSubmitting, setMemberSubmitting] = useState(false);
  const [memberActionTarget, setMemberActionTarget] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (!user) return;

    if (activeRole === 'HQ') {
      setScopeRegion((current) => current || ALL_REGION_SCOPE);
      return;
    }

    setScopeRegion(userScopeRegion);
  }, [activeRole, user, userScopeRegion]);

  useEffect(() => {
    if (user && activeRole === 'LOCAL') {
      router.replace('/');
    }
  }, [activeRole, user, router]);

  useEffect(() => {
    if (activeRole === 'HQ' || isRegionRole) {
      setMainModule('relations');
    }
  }, [activeRole, isRegionRole]);

  useEffect(() => {
    setSelectedApproval(null);
    setMemberMenu(null);
    setTransferModalMember(null);
    setShowTransferRequestsModal(false);
    setTransferTargetId('');
    setTransferReason('');
    setTransferDecisionComments({});
    setMockApprovals(null);
    setMockMembers(null);
    setMemberPermissionMap({});
  }, [scopeRegion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(removedMembersKey);
      if (!raw) {
        setRemovedMemberIds([]);
        return;
      }
      const parsed = JSON.parse(raw) as Record<string, string[]>;
      setRemovedMemberIds(parsed[scopeRegion] || []);
    } catch {
      setRemovedMemberIds([]);
    }
  }, [scopeRegion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(memberPermissionsKey);
      if (!raw) {
        setMemberPermissionMap({});
        return;
      }
      const parsed = JSON.parse(raw) as Record<string, Record<string, 'Region' | 'Local'>>;
      setMemberPermissionMap(parsed[scopeRegion] || {});
    } catch {
      setMemberPermissionMap({});
    }
  }, [scopeRegion]);

  const persistRemovedMembers = useCallback((nextIds: string[]) => {
    setRemovedMemberIds(nextIds);
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(removedMembersKey);
      const parsed = raw ? JSON.parse(raw) as Record<string, string[]> : {};
      parsed[scopeRegion] = nextIds;
      window.localStorage.setItem(removedMembersKey, JSON.stringify(parsed));
    } catch {
      // ignore local persistence failures
    }
  }, [scopeRegion]);

  const persistMemberPermissions = useCallback((nextMap: Record<string, 'Region' | 'Local'>) => {
    setMemberPermissionMap(nextMap);
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(memberPermissionsKey);
      const parsed = raw ? JSON.parse(raw) as Record<string, Record<string, 'Region' | 'Local'>> : {};
      parsed[scopeRegion] = nextMap;
      window.localStorage.setItem(memberPermissionsKey, JSON.stringify(parsed));
    } catch {
      // ignore local persistence failures
    }
  }, [scopeRegion]);

  const loadTaskCenter = useCallback(async (silent = false) => {
    if (!user || activeRole === 'LOCAL') return;

    if (!silent) setLoading(true);
    if (!silent) setLoadError(null);
    startProgress();

    const [approvalsResult, announcementsResult, usersResult] = await Promise.all([
      (async () => {
        try {
          const response = await fetch('/api/approvals', { cache: 'no-store' });
          if (!response.ok) return { items: [] as ApprovalItem[], failed: true };
          const payload = await response.json() as ApprovalsPayload;
          return { items: flattenApprovals(payload, 'live'), failed: false };
        } catch {
          return { items: [] as ApprovalItem[], failed: true };
        }
      })(),
      (async () => {
        try {
          const response = await fetch('/api/announcements', { cache: 'no-store' });
          if (!response.ok) return { items: [] as AnnouncementItem[], failed: true };
          const payload = await response.json() as AnnouncementItem[];
          return { items: Array.isArray(payload) ? payload : [], failed: false };
        } catch {
          return { items: [] as AnnouncementItem[], failed: true };
        }
      })(),
      (async () => {
        try {
          const response = await fetch('/api/users?includeInactive=1', { cache: 'no-store' });
          if (!response.ok) return { items: [] as UserDirectoryItem[], failed: true };
          const payload = await response.json() as UserDirectoryItem[];
          return { items: Array.isArray(payload) ? payload : [], failed: false };
        } catch {
          return { items: [] as UserDirectoryItem[], failed: true };
        }
      })(),
    ]);

    setLiveApprovals(approvalsResult.items);
    setLiveAnnouncements(announcementsResult.items);
    setAllUsers(usersResult.items);
    if (!silent && approvalsResult.failed && announcementsResult.failed && usersResult.failed) {
      setLoadError('Failed to load; please try again later');
    }

    if (!silent) setLoading(false);
    doneProgress();
  }, [activeRole, user]);

  useEffect(() => {
    loadTaskCenter();
  }, [loadTaskCenter]);

  useEffect(() => {
    setDecisionComment('');
  }, [selectedApproval?.id, selectedApproval?.type]);

  useEffect(() => {
    if (!user || activeRole === 'LOCAL') return;

    const sourceApprovals = user.isMock
      ? (mockApprovals ?? (liveApprovals.length ? liveApprovals : buildMockApprovals(scopeRegion)))
      : liveApprovals;

    const visibleRequesters = sourceApprovals
      .filter((item) => (
        activeRole === 'HQ'
          ? isAllRegionScope(scopeRegion) || item.region === scopeRegion
          : item.region === userScopeRegion
      ))
      .map((item) => item.requestedBy)
      .filter((requester, index, list) => (
        requester.id && list.findIndex((candidate) => candidate.id === requester.id) === index
      ));

    const missingRequesters = visibleRequesters.filter((requester) => !requesterDetailMap[requester.id]);
    if (missingRequesters.length === 0) return;

    let cancelled = false;
    missingRequesters.forEach((requester) => {
      void fetchUserDetail(requester.id).then((result) => {
        if (cancelled || !result) return;
        setRequesterDetailMap((current) => ({
          ...current,
          [requester.id]: { ...requesterToMdmResult(requester), ...result.mdm },
        }));
      });
    });

    return () => {
      cancelled = true;
    };
  }, [activeRole, liveApprovals, mockApprovals, requesterDetailMap, scopeRegion, user, userScopeRegion]);

  if (!user || activeRole === 'LOCAL') {
    return null;
  }

  const isMockUser = Boolean(user.isMock);
  const concreteScopeRegion = isAllRegionScope(scopeRegion)
    ? userScopeRegion
    : scopeRegion;
  const approvalDataMode: DataMode = isMockUser ? 'mock' : 'live';
  const announcementDataMode: DataMode = isMockUser ? 'mock' : 'live';
  const scopedApprovals = (approvalDataMode === 'live'
    ? liveApprovals
    : (mockApprovals ?? (liveApprovals.length ? liveApprovals : buildMockApprovals(scopeRegion))))
    .filter((item) => (
      activeRole === 'HQ'
        ? isAllRegionScope(scopeRegion) || item.region === scopeRegion
        : item.region === userScopeRegion
    ));

  const announcements = announcementDataMode === 'live'
    ? liveAnnouncements
    : buildTaskCenterMockAnnouncements(concreteScopeRegion);

  const scopedLiveMembers = allUsers.filter((item) => (
    item.role === 'LOCAL'
    && (isAllRegionScope(scopeRegion) || item.region === scopeRegion)
  ));
  const memberDataMode: DataMode = isMockUser ? 'mock' : 'live';
  const members: MemberRow[] = (memberDataMode === 'live'
    ? scopedLiveMembers.map((item) => ({
      id: item.id,
      displayName: item.displayName,
      region: item.region,
      localOffice: item.localOffice,
      isActive: item.isActive,
      isMock: false,
    }))
    : (mockMembers ?? buildMockMembers(concreteScopeRegion)))
    .filter((item) => !removedMemberIds.includes(String(item.id)));

  const memberCandidates = buildMemberCandidates(allUsers, concreteScopeRegion, isMockUser).filter((candidate) => (
    !members.some((member) => (
      member.displayName === candidate.displayName
      && member.localOffice === candidate.localOffice
      && member.region === candidate.region
    ))
  ));
  const normalizedMemberKeyword = memberSearchKeyword.trim().toLowerCase();
  const candidateResults = memberCandidates
    .filter((item) => {
      if (!normalizedMemberKeyword) return false;
      return [item.displayName, item.localOffice, item.region]
        .map((value) => value.toLowerCase())
        .some((value) => value.includes(normalizedMemberKeyword));
    })
    .slice(0, 8);

  const approvalItems = scopedApprovals.filter((item) => item.type !== 'orgDict' && !isAutoTrace(item));
  const orgDictApprovalItems = scopedApprovals.filter((item) => item.type === 'orgDict');
  const autotraceItems = scopedApprovals.filter((item) => item.type !== 'transfer' && item.type !== 'orgDict' && isAutoTrace(item));
  const transferApprovals = scopedApprovals.filter((item) => item.type === 'transfer');
  const pendingTransferCount = transferApprovals.filter((item) => item.status === 'pending').length;

  const pendingApprovals = approvalItems.filter((item) => item.status === 'pending');
  const overviewCounts = {
    update: pendingApprovals.filter((item) => item.type === 'update').length,
    delete: pendingApprovals.filter((item) => item.type === 'delete').length,
    transfer: pendingApprovals.filter((item) => item.type === 'transfer').length,
  };

  const recentPendingApprovals = [...pendingApprovals]
    .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
    .slice(0, 5);

  const approvalTypeCounts = {
    all: approvalItems.length,
    update: approvalItems.filter((item) => item.type === 'update').length,
    delete: approvalItems.filter((item) => item.type === 'delete').length,
    transfer: approvalItems.filter((item) => item.type === 'transfer').length,
    autotrace: autotraceItems.length,
  };

  const typeScopedApprovals = approvalTab === 'autotrace'
    ? autotraceItems
    : approvalItems.filter((item) => approvalTab === 'all' || item.type === approvalTab);

  const filteredApprovals = typeScopedApprovals.filter((item) => {
    if (approvalTab !== 'autotrace' && statusFilter && item.status !== statusFilter) return false;
    return approvalKeywordMatched(item, approvalKeyword);
  });

  // Pending requests first under "Needs your review", handled ones under a foldable "Processed" header.
  // Log entries and an explicit status filter keep the plain list.
  const sectionedApprovals: Array<{ kind: 'head'; section: 'pending' | 'done'; count: number } | { kind: 'row'; item: (typeof filteredApprovals)[number] }> = (() => {
    if (approvalTab === 'autotrace' || statusFilter) return filteredApprovals.map(item => ({ kind: 'row' as const, item }));
    const pending = filteredApprovals.filter(item => item.status === 'pending');
    const done = filteredApprovals.filter(item => item.status !== 'pending');
    const out: Array<{ kind: 'head'; section: 'pending' | 'done'; count: number } | { kind: 'row'; item: (typeof filteredApprovals)[number] }> = [];
    if (pending.length) out.push({ kind: 'head', section: 'pending', count: pending.length }, ...pending.map(item => ({ kind: 'row' as const, item })));
    if (done.length) {
      out.push({ kind: 'head', section: 'done', count: done.length });
      if (processedOpen) out.push(...done.map(item => ({ kind: 'row' as const, item })));
    }
    return out;
  })();

  const filteredOrgDictApprovals = orgDictApprovalItems.filter((item) => {
    if (orgDictStatusFilter && item.status !== orgDictStatusFilter) return false;
    return approvalKeywordMatched(item, orgDictKeyword);
  });

  const transferTargets = (memberDataMode === 'live'
    ? scopedLiveMembers
      .filter((item) => item.isActive)
      .map((item) => ({
        id: String(item.id),
        label: item.displayName,
        description: item.localOffice || item.region || concreteScopeRegion,
      }))
    : members
      .filter((item) => item.isActive)
      .map((item) => ({
        id: String(item.id),
        label: item.displayName,
        description: item.localOffice || item.region || concreteScopeRegion,
      })))
    .filter((item) => item.id !== String(transferModalMember?.id || ''));

  const getMemberPermission = (member: MemberRow) => memberPermissionMap[String(member.id)] || 'Local';

  const updateItems = approvalItems.filter((item) => item.type === 'update');
  const deleteItems = approvalItems.filter((item) => item.type === 'delete');
  const updateApprovedCount = updateItems.filter((item) => item.status === 'approved').length;
  const deleteApprovedCount = deleteItems.filter((item) => item.status === 'approved').length;
  const updateApprovalRate = updateItems.length ? Math.round((updateApprovedCount / updateItems.length) * 100) : 0;
  const deleteApprovalRate = deleteItems.length ? Math.round((deleteApprovedCount / deleteItems.length) * 100) : 0;
  const memberKeyword = memberSearchKeyword.trim().toLowerCase();
  const filteredMembers = members.filter((member) => {
    if (!memberKeyword) return true;
    return [member.displayName, member.localOffice, member.region, getMemberPermission(member)]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(memberKeyword));
  });

  const selectedApprovalCanHandle = Boolean(
    selectedApproval
    && selectedApproval.status === 'pending'
    && (
      selectedApproval.type === 'orgDict'
        ? activeRole === 'HQ'
        : selectedApproval.type === 'transfer'
          ? isRegionRole || activeRole === 'HQ'
          : isRegionRole
    ),
  );

  const handleOverviewCardClick = (type: ApprovalType) => {
    if (type === 'transfer') return;
    if (type === 'orgDict') {
      setMainModule('orgDict');
      setOrgDictStatusFilter('pending');
      setOrgDictKeyword('');
      return;
    }
    setMainModule('relations');
    setApprovalTab(type);
    setStatusFilter('pending');
    setApprovalKeyword('');
  };

  const handleOpenApproval = (item: ApprovalItem) => {
    setSelectedApproval(item);
  };

  const handleApprovalAction = async (action: 'approve' | 'reject') => {
    if (!selectedApproval) return;

    if (selectedApproval.source === 'mock') {
      const approvedAt = new Date().toISOString();
      const nextStatus: ApprovalStatus = action === 'approve' ? 'approved' : 'rejected';

      setMockApprovals((current) => {
        const base = current ?? buildMockApprovals(scopeRegion);
        return base.map((item) => (
          item.id === selectedApproval.id && item.type === selectedApproval.type
            ? {
              ...item,
              status: nextStatus,
              approvedAt,
              decisionComment,
              approvedBy: { id: user.id, displayName: user.displayName },
              transferredCount: item.type === 'transfer' && nextStatus === 'approved'
                ? item.transferredCount || 12
                : item.transferredCount,
            }
            : item
        ));
      });

      setToast({ message: action === 'approve' ? 'Sample request approved' : 'Sample request rejected', type: 'success' });
      window.dispatchEvent(new CustomEvent(APPROVAL_CHANGE_EVENT));
      setSelectedApproval(null);
      setDecisionComment('');
      setResolvedFlash({ key: `${selectedApproval.type}-${selectedApproval.id}`, action });
      setTimeout(() => setResolvedFlash(null), APPROVAL_FLASH_MS);
      return;
    }

    const endpoint = {
      update: '/api/update-request/approve',
      delete: '/api/delete-request/approve',
      transfer: '/api/transfer-request/approve',
      orgDict: '/api/org-dict-request/approve',
    }[selectedApproval.type];

    setDecisionSubmitting(true);
    try {
      const requestId = selectedApproval.type === 'orgDict'
        ? selectedApproval.orgDictRequestId
        : selectedApproval.id;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          action,
          decisionComment,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Couldn’t process');
      }

      setToast({
        message: payload.message || (action === 'approve' ? 'Request approved' : 'Request rejected'),
        type: 'success',
      });
      window.dispatchEvent(new CustomEvent(APPROVAL_CHANGE_EVENT));
      setSelectedApproval(null);
      setDecisionComment('');
      // The row is still there after the dialog closes; give it a color sweep first (green for approve / orange for reject),
      // then refresh the list when the animation ends — otherwise the row vanishes before any feedback.
      setResolvedFlash({ key: `${selectedApproval.type}-${selectedApproval.id}`, action });
      await new Promise((resolve) => setTimeout(resolve, APPROVAL_FLASH_MS));
      setResolvedFlash(null);
      await loadTaskCenter(true);
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Couldn’t process',
        type: 'error',
      });
    } finally {
      setDecisionSubmitting(false);
    }
  };

  const handleAddMember = async (candidate: MemberCandidate) => {
    const displayName = String(candidate.displayName || '').trim();
    const localOffice = String(candidate.localOffice || '').trim();

    setMemberSubmitting(true);
    try {
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName,
          localOffice,
          region: candidate.region || concreteScopeRegion,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Couldn’t add member');
      }

      setToast({
        message: payload.initialPassword
          ? `${payload.message}; initial password ${payload.initialPassword}`
          : payload.message || 'Member added',
        type: 'success',
      });
      setMemberSearchKeyword('');
      await loadTaskCenter(true);
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Couldn’t add member',
        type: 'error',
      });
    } finally {
      setMemberSubmitting(false);
    }
  };

  const executeMemberAction = async (member: MemberRow, action: 'pause' | 'resume' | 'remove') => {
    if (member.isMock) {
      setMockMembers((current) => {
        const base = current ?? buildMockMembers(concreteScopeRegion);
        if (action === 'remove') {
          persistRemovedMembers([...removedMemberIds, String(member.id)]);
          return base.filter((item) => item.id !== member.id);
        }

        return base.map((item) => (
          item.id === member.id
            ? { ...item, isActive: action === 'resume' }
            : item
        ));
      });
      setMemberMenu(null);
      setToast({
        message: action === 'remove'
          ? 'Sample member deleted'
          : action === 'resume'
            ? 'Sample member restored'
            : 'Sample member suspended',
        type: 'success',
      });
      return;
    }

    const targetId = Number(member.id);
    setMemberActionTarget(targetId);
    try {
      const response = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: targetId,
          action,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Something went wrong');
      }

      if (action === 'remove') {
        persistRemovedMembers([...removedMemberIds, String(member.id)]);
      }

      setMemberMenu(null);
      setToast({ message: payload.message || 'Done', type: 'success' });
      await loadTaskCenter(true);
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Something went wrong',
        type: 'error',
      });
    } finally {
      setMemberActionTarget(null);
    }
  };

  const handleMemberAction = (member: MemberRow, action: 'pause' | 'resume' | 'remove') => {
    if (action === 'pause' || action === 'remove') {
      setPendingMemberAction({ member, action });
      setMemberMenu(null);
      return;
    }

    void executeMemberAction(member, action);
  };

  const confirmMemberAction = async () => {
    if (!pendingMemberAction) return;
    const { member, action } = pendingMemberAction;
    setPendingMemberAction(null);
    await executeMemberAction(member, action);
  };

  const handleTransferPermission = (member: MemberRow) => {
    setMemberMenu(null);
    setTransferModalMember(member);
    setTransferTargetId('');
    setTransferReason('');
  };

  const handleSubmitTransfer = async () => {
    if (!transferModalMember) return;
    if (!transferTargetId) {
      setToast({ message: 'Select a recipient', type: 'error' });
      return;
    }

    const targetLabel = transferTargets.find((item) => item.id === transferTargetId)?.label || '--';

    if (transferModalMember.isMock) {
      const now = new Date().toISOString();
      setMockApprovals((current) => {
        const base = current ?? buildMockApprovals(scopeRegion);
        const nextId = base.reduce((max, item) => Math.max(max, item.id), 9200) + 1;
        const transferRegion = transferModalMember.region || concreteScopeRegion;
        return [
          {
            id: nextId,
            type: 'transfer',
            source: 'mock',
            status: 'pending',
            region: transferRegion,
            reason: transferReason,
            createdAt: now,
            approvedAt: null,
            decisionComment: '',
            requestedBy: {
              id: user.id,
              displayName: user.displayName,
              region: transferRegion,
              localOffice: user.localOffice || transferRegion,
            },
            approvedBy: null,
            transferredCount: 0,
            fromUser: {
              id: String(transferModalMember.id),
              displayName: transferModalMember.displayName,
              region: transferModalMember.region,
              localOffice: transferModalMember.localOffice,
            },
            toUser: {
              id: String(transferTargetId || ''),
              displayName: targetLabel,
              region: transferRegion,
              localOffice: transferTargets.find((item) => item.id === transferTargetId)?.description || '',
            },
          },
          ...base,
        ];
      });
      setToast({ message: 'Sample transfer created', type: 'success' });
      setTransferModalMember(null);
      setTransferTargetId('');
      setTransferReason('');
      return;
    }

    setTransferSubmitting(true);
    try {
      const response = await fetch('/api/transfer-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromUserId: Number(transferModalMember.id),
          toUserId: Number(transferTargetId),
          reason: transferReason,
          direct: false,
          region: transferModalMember.region || concreteScopeRegion,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Couldn’t submit transfer');
      }

      setToast({
        message: payload.message || 'Transfer submitted; continue in the panel on the right',
        type: 'success',
      });
      setTransferModalMember(null);
      setTransferTargetId('');
      setTransferReason('');
      await loadTaskCenter(true);
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Couldn’t submit transfer',
        type: 'error',
      });
    } finally {
      setTransferSubmitting(false);
    }
  };

  const handleTransferDecision = async (item: ApprovalItem, action: 'approve' | 'reject') => {
    const decisionComment = transferDecisionComments[item.id] || '';

    if (item.source === 'mock') {
      const approvedAt = new Date().toISOString();
      const nextStatus: ApprovalStatus = action === 'approve' ? 'approved' : 'rejected';
      setMockApprovals((current) => {
        const base = current ?? buildMockApprovals(scopeRegion);
        return base.map((currentItem) => (
          currentItem.id === item.id && currentItem.type === 'transfer'
            ? {
              ...currentItem,
              status: nextStatus,
              approvedAt,
              decisionComment,
              approvedBy: { id: user.id, displayName: user.displayName },
              transferredCount: nextStatus === 'approved' ? currentItem.transferredCount || 12 : 0,
            }
            : currentItem
        ));
      });
      setToast({ message: action === 'approve' ? 'Sample transfer confirmed' : 'Sample transfer returned for changes', type: 'success' });
      window.dispatchEvent(new CustomEvent(APPROVAL_CHANGE_EVENT));
      setTransferDecisionComments((current) => ({ ...current, [item.id]: '' }));
      return;
    }

    setTransferProcessingId(item.id);
    try {
      const response = await fetch('/api/transfer-request/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: item.id,
          action,
          decisionComment,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Couldn’t process');
      }
      setToast({ message: payload.message || (action === 'approve' ? 'Transfer confirmed' : 'Transfer returned for changes'), type: 'success' });
      window.dispatchEvent(new CustomEvent(APPROVAL_CHANGE_EVENT));
      setTransferDecisionComments((current) => ({ ...current, [item.id]: '' }));
      await loadTaskCenter(true);
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Couldn’t process', type: 'error' });
    } finally {
      setTransferProcessingId(null);
    }
  };

  const handleOpenRequesterDetail = (requester: ApprovalRequester) => {
    const snapshot = requesterToMdmResult(requester);
    setDetailMember(snapshot);
    setDetailAccount(undefined);
    void fetchUserDetail(requester.id).then((result) => {
      if (!result) return;
      setDetailMember((current) => (current ? { ...current, ...result.mdm } : current));
      setDetailAccount(result.account);
    });
  };

  // Office changes are set up by HQ Admin directly, so approvals only cover relationships: four key numbers, always visible
  const summaryBlock = (
    <StatStrip
      fill
      style={{ marginTop: 14 }}
      items={[
        { label: 'Pending edits', value: overviewCounts.update, note: 'Waiting for review', tone: overviewCounts.update > 0 ? 'warn' : undefined },
        { label: 'Pending deletions', value: overviewCounts.delete, note: 'Waiting for review', tone: overviewCounts.delete > 0 ? 'warn' : undefined },
        { label: 'Edits approved', value: `${updateApprovalRate}%`, note: `${updateApprovedCount} of ${updateItems.length}` },
        { label: 'Deletions approved', value: `${deleteApprovalRate}%`, note: `${deleteApprovedCount} of ${deleteItems.length}` },
      ]}
    />
  );

  return (
    <div className="approvals-page-shell">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      {loading ? (
        <div className="io-logo-loading-center">
          <OrbitLogoLoader />
        </div>
      ) : loadError && liveApprovals.length === 0 && liveAnnouncements.length === 0 && allUsers.length === 0 ? (
        <ContentMessageState
          title="Couldn’t load"
          description={loadError}
          tone="error"
          actionLabel="Reload"
          onAction={() => { void loadTaskCenter(); }}
        />
      ) : (
        <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!isRegionRole && (
              <div className="card approvals-control-panel approvals-heading-panel">
                <div className="approvals-page-header">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h1 className="approvals-page-title">Approvals</h1>
                    <div className="approvals-page-summary">
                      Review changes to relationships and track status and outcomes.
                    </div>
                  </div>
                </div>
                {summaryBlock}
              </div>
            )}

            {/* ── REGION header + module tabs (outside the mainModule condition, always visible) ── */}
            {isRegionRole && (
              <div className="card approvals-control-panel approvals-heading-panel">
                <div className="approvals-page-header">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h1 className="approvals-page-title">Approvals</h1>
                    <div className="approvals-page-summary">
                      Review changes to relationships and track status and outcomes.
                    </div>
                  </div>
                </div>
                {summaryBlock}
              </div>
            )}

            {/* ── Relationships table ── */}
            {mainModule === 'relations' && (
            <div className="card approvals-table-panel" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="apv-toolbar">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'nowrap' }}>
                    <div className="dashboard-tabs" style={{ marginBottom: 0 }} ref={approvalTabsRef}>
                      {([
                        { key: 'all' as const, label: 'All', count: approvalTypeCounts.all },
                        { key: 'update' as const, label: 'Edits', count: approvalTypeCounts.update },
                        { key: 'delete' as const, label: 'Deletions', count: approvalTypeCounts.delete },
                        { key: 'transfer' as const, label: 'Transfers', count: approvalTypeCounts.transfer },
                        { key: 'autotrace' as const, label: 'Log', count: approvalTypeCounts.autotrace },
                      ]).map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          className={`dashboard-tab ${approvalTab === item.key ? 'dashboard-tab--active' : ''}`}
                          data-active={approvalTab === item.key}
                          onClick={() => setApprovalTab(item.key)}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>

                    <div style={{ display: 'flex', gap: 10, flexWrap: 'nowrap', alignItems: 'center' }}>
                      {isHqRole && (
                        <div className="form-group approvals-page-filter" style={{ marginBottom: 0 }}>
                          <DropdownSelect
                            value={scopeRegion}
                            onChange={setScopeRegion}
                            options={[
                              { value: ALL_REGION_SCOPE, label: ALL_REGION_LABEL },
                              ...REGION_OPTIONS.map((option) => ({ value: option, label: option })),
                            ]}
                            ariaLabel="Region"
                          />
                        </div>
                      )}

                      {approvalTab !== 'autotrace' && (
                        <DropdownSelect
                          style={{ width: 150 }}
                          value={statusFilter}
                          onChange={setStatusFilter}
                          options={[
                            { value: '', label: 'All statuses' },
                            { value: 'pending', label: 'Pending' },
                            { value: 'approved', label: 'Approved' },
                            { value: 'rejected', label: 'Rejected' },
                          ]}
                          ariaLabel="Status filter"
                        />
                      )}

                      <input
                        type="text"
                        className="form-input"
                        style={{ width: 220, maxWidth: '100%' }}
                        placeholder={approvalTab === 'autotrace' ? 'Search editor or name' : 'Search requests'}
                        value={approvalKeyword}
                        onChange={(event) => setApprovalKeyword(event.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>{approvalTab === 'autotrace' ? 'Change' : 'Request'}</th>
                        <th>{approvalTab === 'autotrace' ? 'Edited by' : 'Requester'}</th>
                        <th>{approvalTab === 'autotrace' ? 'Office' : 'Company / Office'}</th>
                        {approvalTab !== 'autotrace' && <th>Status</th>}
                        <th>{approvalTab === 'autotrace' ? 'Time' : 'Submitted'}</th>
                        <th style={{ width: 96, textAlign: 'center' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className="io-stagger">
                      {filteredApprovals.length === 0 ? (
                        <tr>
                          <td colSpan={approvalTab === 'autotrace' ? 6 : 7} style={{ textAlign: 'center', padding: 40, color: 'var(--text-secondary)' }}>
                            {approvalTab === 'autotrace' ? 'No matching entries' : 'No matching requests'}
                          </td>
                        </tr>
                      ) : (
                        sectionedApprovals.map((entry) => {
                          if (entry.kind === 'head') {
                            const isDone = entry.section === 'done';
                            return (
                              <tr key={`sec-${entry.section}`} className={`apv-section-row${isDone ? ' apv-section-row--done' : ''}`}>
                                <td colSpan={approvalTab === 'autotrace' ? 6 : 7}>
                                  {isDone ? (
                                    <button type="button" className="apv-fold" aria-expanded={processedOpen} onClick={() => setProcessedOpen(open => !open)}>
                                      <CaretRight className="h-3 w-3" style={{ transform: processedOpen ? 'rotate(90deg)' : undefined, transition: 'transform .2s' }} />
                                      <span>Processed</span>
                                      <em>{entry.count}</em>
                                      <i>{processedOpen ? 'Hide' : 'Show'}</i>
                                    </button>
                                  ) : (
                                    <span>Needs your review</span>
                                  )}
                                </td>
                              </tr>
                            );
                          }
                          const item = entry.item;
                          const rowKey = `${item.type}-${item.id}`;
                          const flash = resolvedFlash?.key === rowKey ? resolvedFlash.action : null;
                          return (
                          <tr
                            key={rowKey}
                            className={
                              flash === 'approve' ? 'approval-card--resolved'
                                : flash === 'reject' ? 'approval-card--rejected'
                                  : undefined
                            }
                            onClick={() => setSelectedApproval(item)}
                            style={{ cursor: 'pointer' }}
                          >
                            <td>
                              {isAutoTrace(item)
                                ? <span style={badgeStyle(AUTOTRACE_COLORS[item.type as 'update' | 'delete'])}>{TYPE_ICON[item.type]}{AUTOTRACE_LABEL[item.type] ?? TYPE_LABEL[item.type]}</span>
                                : <span style={badgeStyle(TYPE_COLORS[item.type])}>{TYPE_ICON[item.type]}{TYPE_LABEL[item.type]}</span>
                              }
                            </td>
                            <td title={approvalTitle(item)} className="apv-cell-wrap">
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{approvalTitle(item)}</div>
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>{approvalSubline(item)}</div>
                            </td>
                            <td>
                              <span
                                onClick={(event) => event.stopPropagation()}
                                style={{ display: 'inline-flex' }}
                              >
                                <EmployeeTag
                                  employee={requesterDetailMap[item.requestedBy.id] ?? requesterToMdmResult(item.requestedBy)}
                                  onClick={() => handleOpenRequesterDetail(item.requestedBy)}
                                />
                              </span>
                            </td>
                            <td>{approvalTab === 'autotrace' ? autotraceOrgName(item) : (item.requestedBy.localOffice || item.localOffice || '--')}</td>
                            {approvalTab !== 'autotrace' && (
                              <td>
                                <span style={badgeStyle(STATUS_COLORS[item.status])}>{STATUS_LABEL[item.status]}</span>
                              </td>
                            )}
                            <td>{formatDateTime(item.createdAt)}</td>
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedApproval(item);
                                }}
                              >
                                <span style={iconButtonStyle}>
                                  <Eye className="h-4 w-4" />
                                  View
                                </span>
                              </button>
                            </td>
                          </tr>
                        ); })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── Local offices table (HQ + REGION) ── */}
            {mainModule === 'orgDict' && (isHqRole || isRegionRole) && (
            <div className="card approvals-table-panel" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-headline" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Office Change Requests</div>
                    <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-secondary)' }}>
                      Review requests from regions to add, edit or deactivate offices
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end' }}>
                    {isHqRole ? (
                      <div className="form-group approvals-page-filter" style={{ marginBottom: 0 }}>
                        <DropdownSelect
                          value={scopeRegion}
                          onChange={setScopeRegion}
                          options={[
                            { value: ALL_REGION_SCOPE, label: ALL_REGION_LABEL },
                            ...REGION_OPTIONS.map((option) => ({ value: option, label: option })),
                          ]}
                          ariaLabel="Region"
                        />
                      </div>
                    ) : (
                      <div className="table-muted-pill">{userScopeRegion}</div>
                    )}
                    <DropdownSelect
                      style={{ width: 150 }}
                      value={orgDictStatusFilter}
                      onChange={setOrgDictStatusFilter}
                      options={[
                        { value: '', label: 'All statuses' },
                        { value: 'pending', label: 'Pending' },
                        { value: 'approved', label: 'Approved' },
                        { value: 'rejected', label: 'Rejected' },
                      ]}
                      ariaLabel="Status filter"
                    />
                    <input
                      type="text"
                      className="form-input"
                      style={{ width: 320, maxWidth: '100%' }}
                      placeholder="Search region / office / requester"
                      value={orgDictKeyword}
                      onChange={(event) => setOrgDictKeyword(event.target.value)}
                    />
                    <div className="table-muted-pill">{filteredOrgDictApprovals.length} total</div>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>Office Name</th>
                        <th>Region</th>
                        <th>Requester</th>
                        <th>Status</th>
                        <th>Submitted</th>
                        <th style={{ width: 96, textAlign: 'center' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className="io-stagger">
                      {filteredOrgDictApprovals.length === 0 ? (
                        <tr>
                          <td colSpan={7} style={{ textAlign: 'center', padding: 40, color: 'var(--text-secondary)' }}>
                            No office change requests match the current filters
                          </td>
                        </tr>
                      ) : (
                        filteredOrgDictApprovals.map((item) => (
                          <tr
                            key={`orgDict-${item.orgDictRequestId}`}
                            onClick={() => setSelectedApproval(item)}
                            style={{ cursor: 'pointer' }}
                          >
                            <td>
                              <span style={badgeStyle(item.orgDictRequestType ? ORG_DICT_TYPE_COLORS[item.orgDictRequestType] : TYPE_COLORS.orgDict)}>
                                {item.orgDictRequestType ? ORG_DICT_TYPE_LABEL[item.orgDictRequestType] : 'Office Change'}
                              </span>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.orgDictOrgName || '--'}</div>
                              {item.orgDictRequestType === 'update' && item.orgDictChanges && (() => {
                                try {
                                  const c = JSON.parse(item.orgDictChanges);
                                  return c.orgName ? <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Rename to: {c.orgName}</div> : null;
                                } catch { return null; }
                              })()}
                            </td>
                            <td>{item.region || '--'}</td>
                            <td>
                              <span
                                onClick={(event) => event.stopPropagation()}
                                style={{ display: 'inline-flex' }}
                              >
                                <EmployeeTag
                                  employee={requesterDetailMap[item.requestedBy.id] ?? requesterToMdmResult(item.requestedBy)}
                                  onClick={() => handleOpenRequesterDetail(item.requestedBy)}
                                />
                              </span>
                            </td>
                            <td>
                              <span style={badgeStyle(STATUS_COLORS[item.status])}>{STATUS_LABEL[item.status]}</span>
                            </td>
                            <td>{formatDateTime(item.createdAt)}</td>
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedApproval(item);
                                }}
                              >
                                <span style={iconButtonStyle}>
                                  <Eye className="h-4 w-4" />
                                  {item.status === 'pending' ? 'Review' : 'View'}
                                </span>
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            </div>
        </>
      )}

      {selectedApproval && (
        <ApprovalDetailModal
          item={selectedApproval}
          canHandle={selectedApprovalCanHandle}
          processing={decisionSubmitting}
          decisionComment={decisionComment}
          onDecisionCommentChange={setDecisionComment}
          requesterDetailMap={requesterDetailMap}
          onOpenRequesterDetail={handleOpenRequesterDetail}
          onOpenRecordDetail={setDetailRecordId}
          onClose={() => setSelectedApproval(null)}
          onAction={handleApprovalAction}
        />
      )}

      <RecordDetailModal
        open={detailRecordId !== null}
        recordId={detailRecordId}
        onClose={() => setDetailRecordId(null)}
        onToast={setToast}
      />

      {detailMember && (
        <MdmMemberDetailModal
          member={detailMember}
          accountDetail={detailAccount}
          onClose={() => {
            setDetailMember(null);
            setDetailAccount(undefined);
          }}
        />
      )}
    </div>
  );
}
