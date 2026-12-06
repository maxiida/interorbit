'use client';

import { segmentLabel } from '@/lib/dashboard/targetPanelConfig';
import { useEffect, useState, useCallback, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { usePathname, useSearchParams } from 'next/navigation';
import Toast from '@/components/Toast';
import { useAuth } from '@/components/AuthProvider';
import { useMockRole } from '@/components/MockRoleContext';
import CreateRecordModal from '@/components/CreateRecordModal';
import ImportRecordsModal from '@/components/ImportRecordsModal';
import DropdownSelect from '@/components/DropdownSelect';
import FilterChip from '@/components/FilterChip';
import RecordDetailModal from '@/components/RecordDetailModal';
import EmployeeTagList from '@/components/EmployeeTagList';
import { TableStateRow } from '@/components/StateDisplay';
import { OrbitLogoLoader, useProgressFetch } from '@/components/loading';
import { formatRecordListDisplay } from '@/lib/recordListDisplay';
import { SEGMENT_GROUPS, SEGMENT_NAMES, priorityLabel, segmentGroupOf } from '@/lib/segments';
import { formatLocation } from '@/lib/location';
import { FocusTags, LastContact, LevelText, RecordIssueFlag, StanceDot, StrengthBars, TypeChip } from '@/components/records/RecordCells';
import { CONTACT_LEVELS, FOCUS_AREAS, RELATIONSHIP_STRENGTHS, RELATIONSHIP_TYPES, STRENGTH_COLORS, TYPE_GROUPS } from '@/lib/relationshipModel';
import { usePreferences, RECORDS_PAGE_SIZES, type RecordsPageSize } from '@/lib/preferences';
import Pager from '@/components/Pager';
import {
  REGION_OPTIONS,
  isOwnHqRelation,
} from '@/lib/constants';
import {
  CaretUp,
  DotsThree,
  Plus,
  MagnifyingGlass,
  Sliders,
  X,
  MagicWand,
  UploadSimple,
  Trash,
} from '@phosphor-icons/react';
const ChevronUp = CaretUp;
const MoreHorizontal = DotsThree;
const Search = MagnifyingGlass;
const SlidersHorizontal = Sliders;
const AutoClassifyIcon = MagicWand;

const BATCH_DELETE_CONCURRENCY = 5;

// Menu anchoring: right edge lines up with the trigger, flips upward when there is no room below.
// Wide screens zoom <html>, so measured (screen) pixels are converted back to CSS pixels.
function anchorMenuToButton(rect: DOMRect, menuWidth: number, menuHeight: number) {
  const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
  const viewportHeight = window.innerHeight / zoom;
  const left = Math.max(12, rect.right / zoom - menuWidth);
  const openUpward = rect.bottom / zoom + menuHeight > viewportHeight - 20 && rect.top / zoom > menuHeight;
  const top = openUpward
    ? Math.max(12, rect.top / zoom - menuHeight - 6)
    : rect.bottom / zoom + 6;
  return { top, left };
}

// Estimate remaining time from items processed and elapsed time; returns readable text (e.g. "about 2 min 30 s").
function formatEta(processed: number, total: number, elapsedMs: number): string {
  if (processed <= 0 || processed >= total || elapsedMs <= 0) return '';
  const msPerItem = elapsedMs / processed;
  const remainingSec = Math.round((msPerItem * (total - processed)) / 1000);
  if (remainingSec < 60) return `about ${remainingSec} s`;
  const min = Math.floor(remainingSec / 60);
  const sec = remainingSec % 60;
  return sec > 0 ? `about ${min} min ${sec} s` : `about ${min} min`;
}

function parsePageParam(raw: string | null) {
  const parsed = Number.parseInt(raw || '1', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function ActionMenu({
  recordId,
  role,
  directEdit = false,
  onView,
  onEdit,
  onDeleteRequest,
  onDelete,
}: {
  recordId: number;
  role: string | undefined;
  /** The user's own HQ relationship: edit directly, no approval */
  directEdit?: boolean;
  onView: () => void;
  onEdit: () => void;
  onDeleteRequest: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const closeOnViewportChange = () => setOpen(false);

    document.addEventListener('mousedown', close);
    window.addEventListener('resize', closeOnViewportChange);
    window.addEventListener('scroll', closeOnViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('resize', closeOnViewportChange);
      window.removeEventListener('scroll', closeOnViewportChange, true);
    };
  }, [open]);

  const toggleMenu = () => {
    if (open) {
      setOpen(false);
      return;
    }

    if (btnRef.current) {
      setPos(anchorMenuToButton(btnRef.current.getBoundingClientRect(), 160, 148));
    }
    setOpen(true);
  };

  const menuItemStyle: React.CSSProperties = {
    width: '100%',
    whiteSpace: 'nowrap',
  };

  const dropdown =
    open && typeof document !== 'undefined'
      ? createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            zIndex: 9999,
            width: 160,
          }}
          className="account-menu-surface dropdown-menu-surface"
        >
          <button
            type="button"
            className="account-menu-item"
            style={menuItemStyle}
            onClick={() => {
              setOpen(false);
              onView();
            }}
          >
            View record
          </button>
          <button
            type="button"
            className="account-menu-item"
            style={{ ...menuItemStyle, color: 'var(--warning)' }}
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
          >
            {role === 'LOCAL' && !directEdit ? 'Request edit' : 'Edit record'}
          </button>
          <button
            type="button"
            className="account-menu-item account-menu-item--danger"
            style={menuItemStyle}
            onClick={() => {
              setOpen(false);
              if (role === 'LOCAL') onDeleteRequest();
              else onDelete();
            }}
          >
            {role === 'LOCAL' ? 'Request deletion' : 'Delete record'}
          </button>
        </div>,
        document.body,
      )
      : null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggleMenu}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 30,
          height: 30,
          borderRadius: 8,
          border: '1px solid var(--border-default)',
          background: open ? 'var(--surface-2)' : 'transparent',
          color: open ? 'var(--text-primary)' : 'var(--text-secondary)',
          cursor: 'pointer',
        }}
        title="Actions"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {dropdown}
    </>
  );
}

const shouldShowTargetOption = (target: any) => {
  const text = `${target?.name || ''} ${target?.description || ''}`;
  const isMediaThreshold = text.includes('media relationships') && /(>=|≥|at least)/.test(text);
  return !isMediaThreshold;
};


// ── Batch auto-classification: dry-run proposals ─────────────────────────────────────────────────
interface ClassifyFields {
  stakeholderType: string;
  targetCategoryId: number | null;
  targetName: string;
  adminLevel: string;
  titleLevel: string;
}

interface ClassifyProposal {
  recordId: number;
  /** updatedAt at dry-run time; used on write to detect whether someone else edited the record during review */
  updatedAt: string;
  region: string;
  city: string;
  orgName: string;
  department: string;
  contactName: string;
  contactTitle: string;
  before: ClassifyFields;
  proposed: ClassifyFields | null;
  flags: string[];
  notes: string[];
  defaultChecked: boolean;
}

interface ClassifyApplyResult {
  requested: number;
  applied: number[];
  appliedCount: number;
  skippedCount: number;
  skipped: { recordId: number; code: string; reason: string }[];
  infoAnomaly: number;
  employeeAnomaly: number;
}

// Review table order: records with no result first, then flagged ones, then clean ones.
function classifySortWeight(item: ClassifyProposal) {
  if (!item.defaultChecked) return 0;
  if (item.flags.length > 0) return 1;
  return 2;
}

const FILTER_KEYS = ['region', 'targetCategoryList', 'segmentGroup', 'city', 'titleLevel', 'updatedStatus', 'displayStatus', 'ownerOrgName', 'relType', 'typeGroup', 'contactLevel', 'strength', 'focus', 'keyContacts', 'overdue'] as const;
type FilterState = Record<typeof FILTER_KEYS[number], string>;
const EMPTY_FILTERS: FilterState = Object.fromEntries(FILTER_KEYS.map(k => [k, ''])) as FilterState;

function readFiltersFromUrl(sp: URLSearchParams): FilterState {
  const f = { ...EMPTY_FILTERS };
  for (const k of FILTER_KEYS) {
    f[k] = sp.get(k) || '';
  }
  return f;
}

export default function RecordsPage() {
  const { user } = useAuth();
  const { effectiveRole } = useMockRole();
  const activeRole = user?.isMock ? effectiveRole : user?.role;
  const router = useRouter();
  const searchParams = useSearchParams();
  // /records/hq: HQ pool view — lists only HQ relationships the user owns or created
  const isHqScope = usePathname() === '/records/hq';
  const pfetch = useProgressFetch();
  const [records, setRecords] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [strengthCounts, setStrengthCounts] = useState<number[]>([0, 0, 0, 0, 0]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [preferences, setPreferences] = usePreferences();
  const pageSize = preferences.recordsPageSize;
  const openOnSingleClick = preferences.rowOpen === 'single';

  const page = parsePageParam(searchParams.get('page'));
  const keyword = searchParams.get('keyword') || '';
  const sortField = searchParams.get('sortField') || 'updatedAt';
  const sortOrder = (searchParams.get('sortOrder') === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc';
  const filters = readFiltersFromUrl(searchParams);

  const [keywordInput, setKeywordInput] = useState(keyword);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [issueCount, setIssueCount] = useState<number | null>(null);

  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [deleteRequestId, setDeleteRequestId] = useState<number | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  // Rows being deleted (B5): they disappear with the list refresh once batch delete finishes
  const [deletingIds, setDeletingIds] = useState<Set<number>>(new Set());
  const [batchDeletePhase, setBatchDeletePhase] = useState<'idle' | 'confirm' | 'progress' | 'done'>('idle');
  const [batchDeleteTotal, setBatchDeleteTotal] = useState(0);
  const [batchDeleteProgress, setBatchDeleteProgress] = useState({ processed: 0, success: 0, failed: 0 });
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  const [classifyPhase, setClassifyPhase] = useState<'idle' | 'confirm' | 'progress' | 'review' | 'done'>('idle');
  // Dry-run proposals live only in memory: the database is untouched, so a lost draft just means running again.
  const [classifyProposals, setClassifyProposals] = useState<ClassifyProposal[]>([]);
  const [classifyChecked, setClassifyChecked] = useState<Record<number, boolean>>({});
  const [classifyEdits, setClassifyEdits] = useState<Record<number, ClassifyFields>>({});
  const [classifyTruncated, setClassifyTruncated] = useState(false);
  const [classifyApplying, setClassifyApplying] = useState(false);
  const [classifyApplyResult, setClassifyApplyResult] = useState<ClassifyApplyResult | null>(null);
  const [classifyTotal, setClassifyTotal] = useState(0);
  const [classifyProgress, setClassifyProgress] = useState({ processed: 0, success: 0, failed: 0 });
  const [classifyEta, setClassifyEta] = useState('');
  const [classifyElapsed, setClassifyElapsed] = useState('');
  const [classifySpeed, setClassifySpeed] = useState('');
  const [classifyRegion, setClassifyRegion] = useState<string>('');
  const [classifyCountLoading, setClassifyCountLoading] = useState(false);
  const classifyAbortControllerRef = useRef<AbortController | null>(null);
  const classifyStartTimeRef = useRef(0);
  const classifyElapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const detailRecordId = searchParams.get('detail');
  const detailTab = searchParams.get('detailTab') === 'interactions' ? 'interactions' : 'info';


  const [targets, setTargets] = useState<any[]>([]);
  const [ownerOrgNames, setOwnerOrgNames] = useState<string[]>([]);
  const visibleTargets = targets.filter(shouldShowTargetOption);

  // How many relationships carry a warning flag, for the "Needs attention" switch. Refreshes with the list.
  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ displayStatus: 'Needs Attention', page: '1', pageSize: '1' });
    if (isHqScope) params.set('scope', 'hq');
    fetch(`/api/records?${params}`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => { if (alive && typeof data?.total === 'number') setIssueCount(data.total); })
      .catch(() => { });
    return () => { alive = false; };
  }, [records, isHqScope]);

  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const replaceRecordsUrl = useCallback((params: URLSearchParams) => {
    const next = params.toString();
    router.replace(next ? `/records?${next}` : '/records', { scroll: false });
  }, [router]);

  const buildUrlParams = useCallback((overrides: Record<string, string> = {}) => {
    const params = new URLSearchParams();
    const merged: Record<string, string> = {
      keyword,
      sortField,
      sortOrder,
      page: String(page),
      ...Object.fromEntries(Object.entries(filters).filter(([_, v]) => v !== '')),
      ...overrides,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (!v || (k === 'page' && v === '1') || (k === 'sortField' && v === 'updatedAt') || (k === 'sortOrder' && v === 'desc' && (merged.sortField || 'updatedAt') === 'updatedAt')) continue;
      params.set(k, v);
    }
    const detail = searchParams.get('detail');
    const detailTabParam = searchParams.get('detailTab');
    if (detail) params.set('detail', detail);
    if (detailTabParam) params.set('detailTab', detailTabParam);
    return params;
  }, [keyword, sortField, sortOrder, page, filters, searchParams]);

  useEffect(() => {
    setKeywordInput(keyword);
  }, [keyword]);

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setShowCreateModal(true);
    }
  }, [searchParams]);

  useEffect(() => {
    fetch('/api/targets').then(r => r.json()).then(d => { if (Array.isArray(d)) setTargets(d); }).catch(() => { });
  }, []);

  useEffect(() => {
    // Refetch after choosing a region so "All offices" lists only that region's offices; with no region, dedupe by name.
    // The HQ pool view must pass scope=hq, otherwise options come from the user's regular access scope
    // and list cities / offices that are not in the table at all.
    const params = new URLSearchParams();
    if (isHqScope) params.set('scope', 'hq');
    if (filters.region) params.set('region', filters.region);
    const qs = params.toString() ? `?${params}` : '';
    fetch(`/api/records/facets${qs}`)
      .then(r => r.json())
      .then(data => {

        if (data.ownerOrgNames) setOwnerOrgNames(data.ownerOrgNames);
      })
      .catch(() => { });
  }, [filters.region, isHqScope]);

  const fetchSignature = [isHqScope ? 'hq' : '', keyword, sortField, sortOrder, page, pageSize, ...FILTER_KEYS.map(k => filters[k])].join('|');

  const fetchRecords = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        keyword,
        sortField,
        sortOrder,
        ...Object.fromEntries(Object.entries(filters).filter(([_, value]) => value !== '')),
        ...(isHqScope ? { scope: 'hq' } : {}),
      });
      const res = await pfetch(`/api/records?${params}`, { signal: controller.signal });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Couldn’t load. Try again later.');
      }
      if (controller.signal.aborted) return;
      setRecords(data.data || []);
      setTotal(data.total || 0);
      if (Array.isArray(data.strengthCounts)) setStrengthCounts(data.strengthCounts);
      setTotalPages(data.totalPages || 1);
    } catch (error) {
      if ((error as any)?.name === 'AbortError') return;
      console.error(error);
      setRecords([]);
      setTotal(0);
      setTotalPages(1);
      setLoadError(error instanceof Error ? error.message : 'Failed to load; please try again later');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [fetchSignature]);

  useEffect(() => {
    fetchRecords();
    return () => { abortRef.current?.abort(); };
  }, [fetchRecords]);

  // Clear the batch selection when paging / filtering / sorting, so hidden records are never deleted by mistake
  useEffect(() => {
    setSelectedIds(new Set());
  }, [fetchSignature]);

  const goToPage = useCallback((targetPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, targetPage));
    const params = buildUrlParams({ page: String(clamped) });
    replaceRecordsUrl(params);
  }, [buildUrlParams, replaceRecordsUrl, totalPages]);

  const updateUrl = useCallback((overrides: Record<string, string>, resetPage = true) => {
    const params = buildUrlParams({ ...overrides, ...(resetPage ? { page: '1' } : {}) });
    replaceRecordsUrl(params);
  }, [buildUrlParams, replaceRecordsUrl]);

  // After changing "rows per page" in settings, the old page number is probably out of range; go back to page 1
  const lastPageSizeRef = useRef(pageSize);
  useEffect(() => {
    if (lastPageSizeRef.current === pageSize) return;
    lastPageSizeRef.current = pageSize;
    if (page !== 1) updateUrl({});
  }, [pageSize, page, updateUrl]);

  const handleSort = (field: string) => {
    const newOrder = sortField === field ? (sortOrder === 'asc' ? 'desc' : 'asc') : 'asc';
    updateUrl({ sortField: field, sortOrder: newOrder });
  };

  const handleFilterChange = (key: string, value: string) => {
    // Clear the selected office when the region changes: the office list refreshes and the old choice may no longer exist
    if (key === 'region') {
      updateUrl({ region: value, ownerOrgName: '' });
      return;
    }
    updateUrl({ [key]: value });
  };

  const handleKeywordSubmit = () => {
    updateUrl({ keyword: keywordInput });
  };

  const handleKeywordInputChange = (value: string) => {
    setKeywordInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      updateUrl({ keyword: value });
    }, 300);
  };

  useEffect(() => {
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, []);

  const clearFilters = () => {
    const params = new URLSearchParams();
    const detail = searchParams.get('detail');
    const detailTabParam = searchParams.get('detailTab');
    if (detail) params.set('detail', detail);
    if (detailTabParam) params.set('detailTab', detailTabParam);
    setKeywordInput('');
    replaceRecordsUrl(params);
  };

  const fetchClassifyCount = async (region?: string) => {
    setClassifyCountLoading(true);
    try {
      const payload: Record<string, unknown> = { countOnly: true };
      if (region && activeRole === 'HQ') payload.region = region;
      const res = await fetch('/api/records/classify-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ message: data.error || 'Couldn’t load segment counts', type: 'error' });
        return;
      }
      setClassifyTotal(data.unclassifiedCount);
    } catch {
      setToast({ message: 'Couldn’t load segment counts', type: 'error' });
    } finally {
      setClassifyCountLoading(false);
    }
  };

  const handleClassifyClick = async () => {
    setClassifyRegion('');
    setClassifyProposals([]);
    setClassifyChecked({});
    setClassifyEdits({});
    setClassifyTruncated(false);
    setClassifyApplyResult(null);
    await fetchClassifyCount();
    setClassifyPhase('confirm');
  };

  const formatElapsed = (ms: number) => {
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec} s`;
    const min = Math.floor(sec / 60);
    const s = sec % 60;
    return s > 0 ? `${min} min ${s} s` : `${min} min`;
  };

  const runClassify = async () => {
    setClassifyPhase('progress');
    setClassifyProgress({ processed: 0, success: 0, failed: 0 });
    setClassifyEta('');
    setClassifyElapsed('0 s');
    setClassifySpeed('');

    const controller = new AbortController();
    classifyAbortControllerRef.current = controller;
    const collected: ClassifyProposal[] = [];
    const startTime = Date.now();
    classifyStartTimeRef.current = startTime;

    classifyElapsedTimerRef.current = setInterval(() => {
      setClassifyElapsed(formatElapsed(Date.now() - startTime));
    }, 1000);

    try {
      const payload: Record<string, unknown> = { mode: 'dryRun' };
      if (classifyRegion && activeRole === 'HQ') payload.region = classifyRegion;
      const res = await fetch('/api/records/classify-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        setToast({ message: data?.error || 'Couldn’t classify records', type: 'error' });
        setClassifyPhase('done');
        fetchRecords();
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          let event: {
            type: string; total?: number; processed?: number; success?: number; failed?: number;
            message?: string; item?: ClassifyProposal; truncated?: boolean;
          };
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }

          if (event.type === 'start') {
            setClassifyTotal(event.total || 0);
          } else if (event.type === 'proposal') {
            if (event.item) collected.push(event.item);
          } else if (event.type === 'progress') {
            const processed = event.processed || 0;
            const total = event.total ?? classifyTotal;
            const elapsed = Date.now() - startTime;
            setClassifyProgress({ processed, success: event.success || 0, failed: event.failed || 0 });
            setClassifyEta(formatEta(processed, total || 0, elapsed));
            if (processed > 0 && elapsed > 0) {
              const perSec = (processed / elapsed) * 1000;
              setClassifySpeed(perSec >= 1 ? `${perSec.toFixed(1)} /s` : `${(60 * perSec).toFixed(1)} /min`);
            }
          } else if (event.type === 'done') {
            setClassifyProgress({ processed: event.processed || 0, success: event.success || 0, failed: event.failed || 0 });
            setClassifyTruncated(Boolean(event.truncated));
          } else if (event.type === 'error') {
            setToast({ message: event.message || 'Couldn’t classify records', type: 'error' });
          }
        }
      }
    } catch (error) {
      // Closing the dialog aborts the request; that is a normal stop, so no error is shown.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setToast({ message: 'Couldn’t classify records', type: 'error' });
      }
    } finally {
      classifyAbortControllerRef.current = null;
    }

    if (classifyElapsedTimerRef.current) {
      clearInterval(classifyElapsedTimerRef.current);
      classifyElapsedTimerRef.current = null;
    }

    // If the user closed the dialog (abort), it is already back to idle; do not switch it to review.
    if (controller.signal.aborted) return;

    setClassifyElapsed(formatElapsed(Date.now() - startTime));
    setClassifyEta('');

    // Suspicious ones first so they are easy to scan
    const sorted = [...collected].sort(
      (a, b) => classifySortWeight(a) - classifySortWeight(b) || a.recordId - b.recordId,
    );
    const checked: Record<number, boolean> = {};
    const edits: Record<number, ClassifyFields> = {};
    for (const item of sorted) {
      checked[item.recordId] = item.defaultChecked && Boolean(item.proposed);
      if (item.proposed) edits[item.recordId] = { ...item.proposed };
    }
    setClassifyProposals(sorted);
    setClassifyChecked(checked);
    setClassifyEdits(edits);

    if (sorted.length === 0) {
      setClassifyPhase('done');
      return;
    }
    // The dry run only computes and never writes, so the list does not need a refresh here.
    setClassifyPhase('review');
  };

  const updateClassifyEdit = (recordId: number, patch: Partial<ClassifyFields>) => {
    setClassifyEdits(prev => ({ ...prev, [recordId]: { ...prev[recordId], ...patch } }));
  };

  const setAllClassifyChecked = (value: boolean) => {
    setClassifyChecked(
      Object.fromEntries(
        classifyProposals.map(item => [item.recordId, value && Boolean(item.proposed)]),
      ),
    );
  };

  const classifyCheckedCount = classifyProposals.filter(item => classifyChecked[item.recordId]).length;

  const applyClassify = async () => {
    const items = classifyProposals
      .filter(item => classifyChecked[item.recordId] && classifyEdits[item.recordId])
      .map(item => {
        const edit = classifyEdits[item.recordId];
        return {
          recordId: item.recordId,
          updatedAt: item.updatedAt,
          stakeholderType: edit.stakeholderType,
          targetCategoryId: edit.targetCategoryId,
          adminLevel: edit.adminLevel,
          titleLevel: edit.titleLevel,
        };
      });

    if (items.length === 0) {
      setToast({ message: 'No records selected', type: 'error' });
      return;
    }

    setClassifyApplying(true);
    try {
      const res = await fetch('/api/records/classify-apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setToast({ message: data?.error || 'Couldn’t save', type: 'error' });
        return;
      }
      setClassifyApplyResult(data as ClassifyApplyResult);
      setClassifyPhase('done');
      fetchRecords();
    } catch {
      setToast({ message: 'Write request failed', type: 'error' });
    } finally {
      setClassifyApplying(false);
    }
  };

  // There is no dedicated audit table, so the write result is kept as a CSV (old → new values included)
  const exportClassifyResult = () => {
    const appliedIds = new Set(classifyApplyResult?.applied ?? []);
    const rows = classifyProposals.filter(item => appliedIds.has(item.recordId));
    const headers = [
      'RecordID', 'Region', 'Organization', 'Department', 'Name', 'Title',
      'Old stakeholder type', 'New stakeholder type', 'Old segment', 'New segment',
      'Old government level', 'New government level', 'Old seniority', 'New seniority',
    ];
    const escape = (value: unknown) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [headers.join(',')];
    for (const item of rows) {
      const edit = classifyEdits[item.recordId];
      lines.push([
        item.recordId, item.region, item.orgName, item.department, item.contactName, item.contactTitle,
        item.before.stakeholderType, edit?.stakeholderType,
        item.before.targetName, edit?.targetName,
        item.before.adminLevel, edit?.adminLevel,
        item.before.titleLevel, edit?.titleLevel,
      ].map(escape).join(','));
    }
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `batch-classification-${classifyRegion || 'all-regions'}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const closeClassifyModal = () => {
    classifyAbortControllerRef.current?.abort();
    classifyAbortControllerRef.current = null;
    if (classifyElapsedTimerRef.current) {
      clearInterval(classifyElapsedTimerRef.current);
      classifyElapsedTimerRef.current = null;
    }
    setClassifyPhase('idle');
    setClassifyProgress({ processed: 0, success: 0, failed: 0 });
    setClassifyEta('');
    setClassifyElapsed('');
    setClassifySpeed('');
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const res = await fetch(`/api/records/${deleteId}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Couldn’t delete');
      setToast({ message: 'Deleted', type: 'success' });
      setDeleteId(null);
      fetchRecords();
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Couldn’t delete', type: 'error' });
    }
  };

  // ── Batch delete: serial queue with concurrency 5, reusing DELETE /api/records/[id] ──────
  const runBatchDelete = async () => {
    const ids = records.map(record => Number(record.id)).filter(id => selectedIds.has(id));
    if (ids.length === 0) return;

    // Grey out these rows during deletion so it's visible that the checked ones are the ones being deleted
    setDeletingIds(new Set(ids));
    setBatchDeleteTotal(ids.length);
    setBatchDeleteProgress({ processed: 0, success: 0, failed: 0 });
    setBatchDeletePhase('progress');

    let cursor = 0;
    const worker = async () => {
      while (cursor < ids.length) {
        const id = ids[cursor];
        cursor += 1;
        let ok = false;
        try {
          const res = await fetch(`/api/records/${id}`, { method: 'DELETE' });
          ok = res.ok;
        } catch {
          ok = false;
        }
        setBatchDeleteProgress(prev => ({
          processed: prev.processed + 1,
          success: prev.success + (ok ? 1 : 0),
          failed: prev.failed + (ok ? 0 : 1),
        }));
      }
    };

    await Promise.all(Array.from({ length: Math.min(BATCH_DELETE_CONCURRENCY, ids.length) }, worker));

    setBatchDeletePhase('done');
    setSelectedIds(new Set());
    setDeletingIds(new Set());
    setSelectionMode(false);
    fetchRecords();
  };

  const closeBatchDeleteModal = () => {
    setBatchDeletePhase('idle');
    setBatchDeleteTotal(0);
    setBatchDeleteProgress({ processed: 0, success: 0, failed: 0 });
  };

  const handleDeleteRequest = async () => {
    if (!deleteRequestId) return;
    try {
      const res = await fetch('/api/delete-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recordId: deleteRequestId, reason: deleteReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Couldn’t submit');
      setToast({ message: 'Deletion sent to region for approval', type: 'success' });
      setDeleteRequestId(null);
      setDeleteReason('');
    } catch (error: any) {
      setToast({ message: error.message || 'Couldn’t submit', type: 'error' });
    }
  };

  const closeCreateModal = useCallback(() => {
    setShowCreateModal(false);

    if (searchParams.get('create') === '1') {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('create');
      replaceRecordsUrl(params);
    }
  }, [replaceRecordsUrl, searchParams]);

  const openDetailModal = useCallback((id: number, tab: 'info' | 'interactions' = 'info', edit = false) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('detail', String(id));
    params.set('detailTab', tab);
    if (edit) params.set('detailEdit', '1');
    else params.delete('detailEdit');
    replaceRecordsUrl(params);
  }, [replaceRecordsUrl, searchParams]);

  // In "click to open" mode, clicks on buttons/links (action menu, people tags) do not open the record;
  // nor does selecting text, so copying cell contents isn't interrupted by the dialog.
  const handleRowClick = useCallback((event: ReactMouseEvent<HTMLTableRowElement>, id: number) => {
    if (!openOnSingleClick) return;
    if ((event.target as HTMLElement | null)?.closest('button, a, input, [role="button"]')) return;
    if (window.getSelection()?.toString()) return;
    openDetailModal(id);
  }, [openOnSingleClick, openDetailModal]);

  const closeDetailModal = useCallback(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('detail');
    params.delete('detailTab');
    params.delete('detailEdit');
    replaceRecordsUrl(params);
  }, [replaceRecordsUrl, searchParams]);

  const sortIcon = (field: string) => {
    const isActive = sortField === field;
    if (!isActive) return null;
    // Rotating the same arrow 180° makes ascending/descending easier to read than swapping icons
    return (
      <span className={`records-sort-icon${sortOrder === 'desc' ? ' records-sort-icon--desc' : ''}`}>
        <ChevronUp size={12} />
      </span>
    );
  };

  const activeFilterCount = Object.values(filters).filter(Boolean).length + (keyword ? 1 : 0);
  // Batch selection is only for HQ accounts, after turning on batch mode at the top right
  const batchSelectAvailable = activeRole === 'HQ';
  const canBatchSelect = batchSelectAvailable && selectionMode;
  const pageRecordIds = records.map(record => Number(record.id));
  const selectedOnPageCount = pageRecordIds.filter(id => selectedIds.has(id)).length;
  const allOnPageSelected = pageRecordIds.length > 0 && selectedOnPageCount === pageRecordIds.length;
  // Local users only see their own office, so the Office column would always repeat one value.
  const showOfficeColumn = activeRole !== 'LOCAL';
  const colSpan = canBatchSelect ? 6 : 5;
  const showInitialRecordsLoading = loading && records.length === 0;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedOnPageCount > 0 && !allOnPageSelected;
    }
  }, [selectedOnPageCount, allOnPageSelected]);

  const toggleSelectAllOnPage = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allOnPageSelected) pageRecordIds.forEach(id => next.delete(id));
      else pageRecordIds.forEach(id => next.add(id));
      return next;
    });
  };

  // Not in batch mode → show the checkbox column; records selected → confirm dialog; nothing selected → hide the checkbox column
  const handleBatchDeleteClick = () => {
    if (!selectionMode) {
      setSelectionMode(true);
      return;
    }
    if (selectedOnPageCount === 0) {
      setSelectionMode(false);
      return;
    }
    setBatchDeletePhase('confirm');
  };

  const toggleSelectOne = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const activeStrengths = new Set(filters.strength ? filters.strength.split(',') : []);
  const toggleStrength = (short: string) => {
    const next = new Set(activeStrengths);
    if (next.has(short)) next.delete(short); else next.add(short);
    handleFilterChange('strength', RELATIONSHIP_STRENGTHS.filter(r => next.has(r.short)).map(r => r.short).join(','));
  };
  const moreFilterCount = ['contactLevel', 'focus', 'displayStatus', 'keyContacts', 'overdue'].filter(k => (filters as any)[k] && !(k === 'displayStatus' && (filters as any)[k] === 'Needs Attention')).length;
  const nudgeRegion = () => {
    const el = document.querySelector<HTMLElement>('[data-chip="region"]');
    if (!el) return;
    el.classList.remove('filter-chip--nudge');
    void el.offsetWidth;
    el.classList.add('filter-chip--nudge');
  };
  const showingIssues = filters.displayStatus === 'Needs Attention';
  const panelFilterCount = Object.entries(filters).filter(([key, value]) => value && !(key === 'displayStatus' && value === 'Needs Attention')).length;
  // Filters that arrive from dashboard links but have no chip of their own: show them as removable pills.
  const extraFilters = ([
    filters.typeGroup ? { key: 'typeGroup', label: 'Type group', value: filters.typeGroup } : null,
    filters.segmentGroup ? { key: 'segmentGroup', label: 'Segment', value: filters.segmentGroup } : null,
    filters.targetCategoryList ? { key: 'targetCategoryList', label: 'Target', value: filters.targetCategoryList } : null,
    filters.titleLevel ? { key: 'titleLevel', label: 'Title level', value: filters.titleLevel } : null,
    filters.updatedStatus ? { key: 'updatedStatus', label: 'Updated', value: filters.updatedStatus } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; value: string }>);

  return (
    <div className="records-shell">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      <div className="card records-header-card">
        {/* Title row */}
        <div className="records-toolbar-row">
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>{isHqScope ? 'Unassigned' : 'Relationships'}</h1>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
              {isHqScope
                ? 'HQ-level relationships span regions. Showing the ones you own or created.'
                : 'Manage all relationships in one place and filter by type, strength, location and office.'}
            </p>
          </div>

          <div className="records-action-row">
            {activeRole === 'HQ' && (
              <button className="icon-btn" onClick={() => setShowImportModal(true)} title="Import" aria-label="Import">
                <UploadSimple className="h-4 w-4" />
              </button>
            )}
            {batchSelectAvailable && (
              <button
                className={`icon-btn${selectedOnPageCount > 0 ? ' icon-btn--danger' : ''}${selectionMode ? ' is-active' : ''}`}
                onClick={handleBatchDeleteClick}
                title={selectionMode ? 'Select records, then click to delete them' : 'Select records to delete'}
                aria-label="Batch delete"
              >
                <Trash className="h-4 w-4" />
                {selectedOnPageCount > 0 && <span className="icon-btn__count">{selectedOnPageCount}</span>}
              </button>
            )}
            {activeRole !== 'LOCAL' && (
              <button className="btn btn-secondary" onClick={handleClassifyClick} title="Classify unclassified relationships with AI">
                <AutoClassifyIcon className="h-4 w-4" />
                AI Classify
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
              <Plus className="h-4 w-4" />
              New Relationship
            </button>
          </div>
        </div>

        {/* Search + filter chips: the common filters sit in the row, the rest under "More" */}
        <div className="records-filter-bar">
          <div className="records-search-wrap">
            <Search className="h-4 w-4" />
            <input
              type="text"
              className="search-input"
              placeholder="Search…"
              title="Searches name, organization, city, department, title, contact info, owner and office"
              value={keywordInput}
              onChange={event => handleKeywordInputChange(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') { if (debounceRef.current) clearTimeout(debounceRef.current); handleKeywordSubmit(); } }}
            />
            {keywordInput && (
              <button
                type="button"
                className="records-search-clear"
                aria-label="Clear search"
                onClick={() => { if (debounceRef.current) clearTimeout(debounceRef.current); setKeywordInput(''); updateUrl({ keyword: '' }); }}
              >
                <X weight="bold" />
              </button>
            )}
          </div>

          <FilterChip
            label="Type"
            width={360}
            searchable
            searchPlaceholder="Find a type"
            value={filters.relType}
            onChange={value => handleFilterChange('relType', value)}
            options={RELATIONSHIP_TYPES.map(t => ({ value: t.short, label: t.full, description: t.description, group: TYPE_GROUPS[t.group].label, groupColor: TYPE_GROUPS[t.group].color }))}
          />
          <FilterChip
            label="Strength"
            width={320}
            value={filters.strength}
            onChange={value => handleFilterChange('strength', value)}
            options={[...RELATIONSHIP_STRENGTHS].reverse().map(r => ({
              value: r.short,
              label: r.short,
              description: r.description,
              count: strengthCounts[r.value],
              render: (
                <span className="filter-chip-menu__strength" style={{ color: STRENGTH_COLORS[r.value] }}>
                  <StrengthBars value={r.value} showLabel={false} />
                  {r.short === r.full ? r.short : r.full}
                </span>
              ),
            }))}
          />
          {activeRole === 'HQ' && (
            <FilterChip
              label="Region"
              single
              searchable
              chipKey="region"
              width={260}
              value={filters.region}
              onChange={value => handleFilterChange('region', value)}
              options={REGION_OPTIONS.map(option => ({ value: option, label: option }))}
            />
          )}
          {showOfficeColumn && (
            <FilterChip
              label="Office"
              single
              searchable
              chipKey="office"
              locked={activeRole === 'HQ' && !filters.region}
              lockedHint="Choose a region first"
              onLockedClick={nudgeRegion}
              width={300}
              value={filters.ownerOrgName}
              onChange={value => handleFilterChange('ownerOrgName', value)}
              options={ownerOrgNames.map(name => ({ value: name, label: name }))}
            />
          )}

          <button
            type="button"
            className={`records-filter-toggle${filtersOpen ? ' is-open' : ''}`}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(open => !open)}
          >
            <SlidersHorizontal className="h-4 w-4" />
            More
            {moreFilterCount > 0 && <span className="records-filter-toggle__count">{moreFilterCount}</span>}
          </button>

          <div className="records-view-switch" role="group" aria-label="View">
            <button type="button" aria-pressed={!showingIssues} onClick={() => handleFilterChange('displayStatus', '')}>
              All
            </button>
            <button
              type="button"
              className="records-view-switch__issues"
              aria-pressed={showingIssues}
              onClick={() => handleFilterChange('displayStatus', 'Needs Attention')}
            >
              Attention
              {issueCount != null && <span>{issueCount.toLocaleString()}</span>}
            </button>
          </div>
          <button type="button" className="records-clear-filters" onClick={clearFilters} disabled={activeFilterCount === 0}>Clear</button>
          <span className="records-count">{loading && records.length === 0 ? '' : `${total.toLocaleString()} ${total === 1 ? 'relationship' : 'relationships'}`}</span>
        </div>

        {/* Strength mix of the current list; click a segment to filter */}
        <div className="records-strength-strip">
          <span className="records-strength-strip__label">Strength</span>
          <div className="records-strength-strip__track" role="group" aria-label="Strength distribution">
            {RELATIONSHIP_STRENGTHS.map(r => {
              const n = strengthCounts[r.value];
              if (!n) return null;
              const on = !activeStrengths.size || activeStrengths.has(r.short);
              return (
                <button
                  key={r.value}
                  type="button"
                  title={`${r.short}: ${n}`}
                  aria-label={`${r.short}: ${n}`}
                  style={{ flex: n, background: STRENGTH_COLORS[r.value], opacity: on ? 1 : 0.25 }}
                  onClick={() => toggleStrength(r.short)}
                />
              );
            })}
          </div>
          <div className="records-strength-strip__legend">
            {RELATIONSHIP_STRENGTHS.map(r => (
              <button key={r.value} type="button" className={activeStrengths.has(r.short) ? 'is-on' : ''} onClick={() => toggleStrength(r.short)}>
                <i style={{ background: STRENGTH_COLORS[r.value] }} />
                {r.short} <b>{strengthCounts[r.value]}</b>
              </button>
            ))}
          </div>
        </div>

        <div className={`records-filter-collapse${filtersOpen ? ' records-filter-collapse--open' : ''}`} aria-hidden={!filtersOpen}>
          <div className="records-filter-collapse__inner">
          <div className="records-filter-chips" role="group" aria-label="Filters">
            <FilterChip
              label="Level"
              width={360}
              value={filters.contactLevel}
              onChange={value => handleFilterChange('contactLevel', value)}
              options={CONTACT_LEVELS.map(l => ({ value: l.short, label: l.full, description: l.description }))}
            />
            <FilterChip
              label="Focus"
              width={340}
              searchable
              searchPlaceholder="Find a focus area"
              value={filters.focus}
              onChange={value => handleFilterChange('focus', value)}
              options={FOCUS_AREAS.map(f => ({ value: f.short, label: f.full, group: f.group }))}
            />
            <FilterChip
              label="Status"
              single
              width={300}
              value={filters.displayStatus === 'Needs Attention' ? '' : filters.displayStatus}
              onChange={value => handleFilterChange('displayStatus', value)}
              options={[
                { value: 'Incomplete Info', label: 'Data Issue', group: 'Needs attention' },
                { value: 'Missing Info', label: 'Missing Fields', group: 'Needs attention' },
                { value: 'Duplicate', label: 'Duplicate', group: 'Needs attention' },
                { value: 'Owner Inactive', label: 'Owner Inactive', group: 'Needs attention' },
                { value: 'Not Updated', label: 'Stale', group: 'Needs attention' },
                { value: 'Not Maintained', label: 'No Recent Activity', group: 'Needs attention' },
                { value: 'Unclassified', label: 'Unclassified', group: 'Needs attention' },
                { value: 'Insufficient Info', label: 'Not Enough Info', group: 'Needs attention' },
                { value: 'Updated', label: 'Updated', group: 'Healthy' },
                { value: 'Maintained', label: 'Engaged', group: 'Healthy' },
              ]}
            />
            <span className="records-filter-chips__divider" aria-hidden="true" />
            <button
              type="button"
              className={`records-toggle-chip${filters.keyContacts ? ' is-on' : ''}`}
              aria-pressed={Boolean(filters.keyContacts)}
              onClick={() => handleFilterChange('keyContacts', filters.keyContacts ? '' : '1')}
            >
              Key contacts
            </button>
            <button
              type="button"
              className={`records-toggle-chip${filters.overdue ? ' is-on' : ''}`}
              aria-pressed={Boolean(filters.overdue)}
              onClick={() => handleFilterChange('overdue', filters.overdue ? '' : '1')}
            >
              Overdue
            </button>
            {extraFilters.map(item => (
              <span key={item.key} className="records-filter-pill">
                <span>{item.label}</span>
                <strong>{item.value}</strong>
                <button type="button" aria-label={`Remove ${item.label} filter`} onClick={() => handleFilterChange(item.key, '')}>
                  <X weight="bold" />
                </button>
              </span>
            ))}
          </div>
          </div>
        </div>
      </div>

      <div className={`card records-list-card${showInitialRecordsLoading ? ' records-list-card--loading' : ''}`} style={{ padding: 0, overflow: 'hidden' }} aria-busy={showInitialRecordsLoading}>
        <div className="records-table-scroll">
          <table className="data-table records-table--stacked">
            <thead>
              <tr>
                {canBatchSelect && (
                  <th style={{ width: 48, textAlign: 'center', whiteSpace: 'nowrap' }}>
                    <span className="records-select-check">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectAllOnPage}
                        disabled={pageRecordIds.length === 0}
                        aria-label="Select page"
                        title="Select page"
                        className="records-select-checkbox"
                      />
                      <svg className="records-select-check__mark" viewBox="0 0 12 12" aria-hidden="true">
                        <path d="M2.4 6.3 4.9 8.8 9.6 3.3" />
                      </svg>
                    </span>
                  </th>
                )}
                <th onClick={() => handleSort('contactName')} style={{ textAlign: 'left', width: '27%', whiteSpace: 'nowrap', cursor: 'pointer' }}>Contact{sortIcon('contactName')}</th>
                <th onClick={() => handleSort('orgName')} style={{ textAlign: 'left', width: '33%', whiteSpace: 'nowrap', cursor: 'pointer' }}>Organization{sortIcon('orgName')}</th>
                <th onClick={() => handleSort('strength')} style={{ textAlign: 'left', width: '20%', whiteSpace: 'nowrap', cursor: 'pointer' }}>Relationship{sortIcon('strength')}</th>
                <th onClick={() => handleSort('maintainer')} style={{ textAlign: 'left', width: '20%', whiteSpace: 'nowrap', cursor: 'pointer' }}>Owner{sortIcon('maintainer')}</th>
                <th style={{ width: 56, textAlign: 'center', whiteSpace: 'nowrap' }} aria-label="Actions" />
              </tr>
            </thead>
            <tbody
              className={`io-stagger${loading && records.length > 0 ? ' io-list--switching' : ''}`}
            >
              {showInitialRecordsLoading ? (
                <tr className="records-loading-spacer" aria-hidden="true">
                  <td colSpan={colSpan} />
                </tr>
              ) : loadError ? (
                <TableStateRow colSpan={colSpan} mode="error" title="Couldn’t load" description={loadError} />
              ) : records.length === 0 ? (
                <TableStateRow colSpan={colSpan} mode="empty" title="No data" description="No matching relationships." />
              ) : (
                records.map(record => {
                  const listDisplay = formatRecordListDisplay(record);

                  return (
                    <tr
                      key={record.id}
                      className={deletingIds.has(Number(record.id)) ? 'records-row--deleting' : undefined}
                      onClick={event => handleRowClick(event, record.id)}
                      onDoubleClick={openOnSingleClick ? undefined : () => openDetailModal(record.id)}
                      style={{ cursor: 'pointer' }}
                    >
                    {canBatchSelect && (
                      <td
                        style={{ textAlign: 'center', verticalAlign: 'middle' }}
                        onClick={event => event.stopPropagation()}
                        onDoubleClick={event => event.stopPropagation()}
                      >
                        <span className="records-select-check">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(Number(record.id))}
                            onChange={() => toggleSelectOne(Number(record.id))}
                            aria-label="Select this record"
                            className="records-select-checkbox"
                          />
                          <svg className="records-select-check__mark" viewBox="0 0 12 12" aria-hidden="true">
                            <path d="M2.4 6.3 4.9 8.8 9.6 3.3" />
                          </svg>
                        </span>
                      </td>
                    )}
                    <td style={{ verticalAlign: 'middle', textAlign: 'left' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span className="records-cell-main" style={{ fontWeight: 600, fontSize: 13.5 }}>{record.contactName || '--'}</span>
                        <StanceDot stance={(record as any).stance} />
                        <RecordIssueFlag record={record} />
                      </div>
                      <div className="records-cell-sub">
                        <span className="records-cell-ellipsis">{listDisplay.contactTitle}</span>
                        {(record as any).contactLevel && <span className="records-level-chip"><LevelText level={(record as any).contactLevel} /></span>}
                      </div>
                    </td>
                    <td style={{ verticalAlign: 'middle', textAlign: 'left' }}>
                      <div title={listDisplay.orgName} className="records-cell-main records-cell-main--wrap" style={{ fontSize: 13 }}>{listDisplay.orgName || '--'}</div>
                      <div className="records-cell-sub">
                        <TypeChip type={(record as any).relType} size="sm" />
                        <span className="records-cell-ellipsis">
                          {[formatLocation(listDisplay.city, record.region), showOfficeColumn ? ((record as any).office || (record as any).ownerOrgName) : ''].filter(Boolean).join(' · ') || '--'}
                        </span>
                      </div>
                    </td>
                    <td style={{ verticalAlign: 'middle', textAlign: 'left' }}>
                      <StrengthBars value={(record as any).strength} />
                      <div className="records-cell-sub"><FocusTags items={(record as any).focusAreas} /></div>
                    </td>
                    <td style={{ verticalAlign: 'middle', textAlign: 'left' }}>
                      <EmployeeTagList raw={record.maintainer} names={(record as any).maintainerNames} />
                      <div className="records-cell-sub">Last contact <LastContact date={record.latestInteractionDate} /></div>
                    </td>
                    <td style={{ textAlign: 'center' }} onDoubleClick={e => e.stopPropagation()}>
                      <ActionMenu
                        recordId={record.id}
                        role={activeRole}
                        directEdit={isOwnHqRelation(record, [user?.id, user?.username])}
                        onView={() => openDetailModal(record.id)}
                        onEdit={() => openDetailModal(record.id, 'info', true)}
                        onDeleteRequest={() => {
                          setDeleteRequestId(record.id);
                          setDeleteReason('');
                        }}
                        onDelete={() => setDeleteId(record.id)}
                      />
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
          {showInitialRecordsLoading && (
            <div className="records-table-loading-overlay" role="status" aria-label="Loading relationships">
              <OrbitLogoLoader size={56} />
            </div>
          )}
        </div>

        <div className="records-footer">
          <Pager
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={pageSize}
            pageSizeOptions={RECORDS_PAGE_SIZES}
            loading={showInitialRecordsLoading}
            onPage={goToPage}
            onPageSize={size => setPreferences({ recordsPageSize: size as RecordsPageSize })}
          />
        </div>
      </div>

      <CreateRecordModal
        open={showCreateModal}
        targets={targets}
        onClose={closeCreateModal}
        onCreated={fetchRecords}
        onToast={setToast}
      />

      <ImportRecordsModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImported={fetchRecords}
        onToast={setToast}
      />

      <RecordDetailModal
        open={Boolean(detailRecordId)}
        recordId={detailRecordId ? Number(detailRecordId) : null}
        initialTab={detailTab}
        startInEdit={searchParams.get('detailEdit') === '1'}
        onClose={closeDetailModal}
        onToast={setToast}
        onUpdated={fetchRecords}
      />

      {deleteId && (
        <div className="modal-overlay" onClick={() => setDeleteId(null)}>
          <div className="modal-content" onClick={event => event.stopPropagation()}>
            <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Confirm deletion</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: 14, margin: '0 0 20px' }}>Delete this record? This cannot be undone.</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {batchDeletePhase !== 'idle' && (
        <div className="modal-overlay" onClick={batchDeletePhase === 'progress' ? undefined : closeBatchDeleteModal}>
          <div className="modal-content" onClick={event => event.stopPropagation()} style={{ maxWidth: 440 }}>
            {batchDeletePhase === 'confirm' && (
              <>
                <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Batch Delete</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: 14, margin: '0 0 20px' }}>
                  Delete these records? Total:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>{selectedOnPageCount}</strong>{' '}
                  records. This cannot be undone.
                </p>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn btn-secondary" onClick={closeBatchDeleteModal}>Cancel</button>
                  <button className="btn btn-danger" onClick={runBatchDelete}>Delete</button>
                </div>
              </>
            )}

            {batchDeletePhase === 'progress' && (() => {
              const pct = batchDeleteTotal > 0
                ? Math.min(100, Math.round((batchDeleteProgress.processed / batchDeleteTotal) * 100))
                : 0;
              return (
                <>
                  <h3 style={{ margin: '0 0 14px', fontSize: 16 }}>Deleting…</h3>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4, color: 'var(--text-secondary)' }}>
                      <span>{batchDeleteProgress.processed} / {batchDeleteTotal}</span>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{pct}%</span>
                    </div>
                    <div style={{ height: 10, borderRadius: 999, background: 'var(--surface-2)', overflow: 'hidden' }}>
                      <div className="progress-bar-active" style={{
                        height: '100%',
                        borderRadius: 999,
                        background: 'var(--brand-400)',
                        width: `${pct}%`,
                        transition: 'width 0.3s ease',
                      }} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 16, justifyContent: 'center', fontSize: 13 }}>
                    <span style={{ color: 'var(--success)' }}>Succeeded: {batchDeleteProgress.success}</span>
                    <span style={{ color: 'var(--error)' }}>Failed: {batchDeleteProgress.failed}</span>
                  </div>
                </>
              );
            })()}

            {batchDeletePhase === 'done' && (
              <>
                <h3 style={{ margin: '0 0 14px', fontSize: 16 }}>Deletion complete</h3>
                <div style={{ display: 'flex', gap: 20, marginBottom: 20, padding: '12px 16px', background: 'var(--surface-2)', borderRadius: 10 }}>
                  <div style={{ textAlign: 'center', flex: 1 }}>
                    <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--success)' }}>{batchDeleteProgress.success}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>Succeeded</div>
                  </div>
                  <div style={{ width: 1, background: 'var(--border-default)' }} />
                  <div style={{ textAlign: 'center', flex: 1 }}>
                    <div style={{ fontSize: 24, fontWeight: 700, color: batchDeleteProgress.failed > 0 ? 'var(--error)' : 'var(--text-secondary)' }}>{batchDeleteProgress.failed}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>Failed</div>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button className="btn btn-primary" onClick={closeBatchDeleteModal}>Close</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {deleteRequestId && (
        <div className="modal-overlay" onClick={() => { setDeleteRequestId(null); setDeleteReason(''); }}>
          <div className="modal-content" onClick={event => event.stopPropagation()}>
            <h3 style={{ margin: '0 0 8px', fontSize: 16 }}>Request Deletion</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: 14, margin: '0 0 16px' }}>After you submit, a region admin will decide whether to delete this record.</p>
            <div className="form-group" style={{ marginBottom: 16 }}>
              <label className="form-label" style={{ fontSize: 13 }}>Reason (optional)</label>
              <textarea
                className="form-textarea"
                placeholder="Helps the reviewer decide"
                value={deleteReason}
                onChange={event => setDeleteReason(event.target.value)}
                style={{ minHeight: 72, fontSize: 13, resize: 'vertical' }}
              />
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => { setDeleteRequestId(null); setDeleteReason(''); }}>Cancel</button>
              <button className="btn btn-danger" onClick={handleDeleteRequest}>Submit Request</button>
            </div>
          </div>
        </div>
      )}

      {classifyPhase !== 'idle' && (
        <div
          className="modal-overlay modal-overlay--soft"
          onClick={classifyPhase === 'progress' || classifyPhase === 'review' ? undefined : closeClassifyModal}
        >
          <div
            className={`modal-content io-task-modal${classifyPhase === 'review' ? ' io-task-modal--wide' : ''}`}
            onClick={event => event.stopPropagation()}
          >
            <div className="io-task-modal__header">
              <div>
                <h2 className="io-task-modal__title">
                  {classifyPhase === 'confirm' && 'Batch classify'}
                  {classifyPhase === 'progress' && `Running dry run${classifyRegion ? ` (${classifyRegion})` : ''}…`}
                  {classifyPhase === 'review' && 'Review classification results'}
                  {classifyPhase === 'done' && (classifyApplyResult ? 'Write complete' : 'Dry run complete')}
                </h2>
                <p className="io-task-modal__desc">
                  {classifyPhase === 'confirm' && 'AI suggests types from organization name and city. You review before anything is saved.'}
                  {classifyPhase === 'progress' && (
                    <>
                      Elapsed {classifyElapsed}
                      {classifySpeed && ` · ${classifySpeed}`}
                      {classifyEta && ` · About ${classifyEta}`}
                    </>
                  )}
                  {classifyPhase === 'review' && 'Below are the AI suggestions; you can edit them. Check the ones that look right, then write them to the database together.'}
                  {classifyPhase === 'done' && (classifyApplyResult ? 'Written to the database.' : 'No records need classification this time.')}
                </p>
              </div>
              {classifyPhase !== 'progress' && (
                <button
                  type="button"
                  className="io-task-modal__close"
                  onClick={() => {
                    if (classifyPhase === 'review' && !window.confirm('Closing discards this dry run and you will need to run it again. Close anyway?')) return;
                    closeClassifyModal();
                  }}
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="io-task-modal__body">
              {classifyPhase === 'confirm' && (
                <>
                  {activeRole === 'HQ' && (
                    <div>
                      <label className="io-task-modal__field-label">Scope</label>
                      <DropdownSelect
                        value={classifyRegion}
                        onChange={async value => {
                          setClassifyRegion(value);
                          await fetchClassifyCount(value || undefined);
                        }}
                        options={[{ value: '', label: 'All regions' }, ...REGION_OPTIONS.map(option => ({ value: option, label: option }))]}
                        ariaLabel="Scope"
                        searchable
                      />
                    </div>
                  )}
                  <div className="io-task-modal__note">
                    {classifyCountLoading ? (
                      'Counting records to classify…'
                    ) : (
                      <>
                        <strong>{classifyTotal}</strong> unclassified relationships{classifyRegion ? ` in ${classifyRegion}` : ''}. Incomplete or inactive-owner records are skipped.
                      </>
                    )}
                  </div>
                </>
              )}

              {classifyPhase === 'progress' && (() => {
                const pct = classifyTotal > 0 ? Math.min(100, Math.round((classifyProgress.processed / classifyTotal) * 100)) : 0;
                return (
                  <>
                    <div>
                      <div className="io-task-modal__progress-meta">
                        <span>{classifyProgress.processed} / {classifyTotal}</span>
                        <span className="io-task-modal__progress-pct">{pct}%</span>
                      </div>
                      <div className="io-task-modal__progress-track">
                        <div className="io-task-modal__progress-fill progress-bar-active" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="io-task-modal__note">Nothing is written to the database during the dry run; you can cancel any time.</div>
                  </>
                );
              })()}

              {classifyPhase === 'review' && (
                <div className="classify-review">
                  <div className="classify-review__toolbar">
                    <div className="classify-review__summary">
                      Total <strong>{classifyProposals.length}</strong>  · Selected{' '}
                      <strong>{classifyCheckedCount}</strong> 
                      {classifyProposals.some(item => item.flags.length > 0) && (
                        <span className="classify-review__warncount">
                          {' '}· Needs attention: {classifyProposals.filter(item => item.flags.length > 0).length} 
                        </span>
                      )}
                    </div>
                    <div className="classify-review__actions">
                      <button className="btn btn-secondary btn-sm" onClick={() => setAllClassifyChecked(true)}>Select all</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setAllClassifyChecked(false)}>Select none</button>
                    </div>
                  </div>

                  {classifyTruncated && (
                    <div className="io-task-modal__note">
                      More records than one run can handle; only the first {classifyProposals.length} were returned. Run again after writing these.
                    </div>
                  )}

                  <div className="classify-review__list">
                    {classifyProposals.map(item => {
                      const edit = classifyEdits[item.recordId];
                      const checked = Boolean(classifyChecked[item.recordId]);
                      return (
                        <div
                          key={item.recordId}
                          className={`classify-review__row${item.flags.length > 0 ? ' is-flagged' : ''}${checked ? '' : ' is-unchecked'}`}
                        >
                          <input
                            type="checkbox"
                            className="classify-review__check"
                            checked={checked}
                            disabled={!item.proposed}
                            onChange={event => {
                              const next = event.target.checked;
                              setClassifyChecked(prev => ({ ...prev, [item.recordId]: next }));
                            }}
                            aria-label={`Write ${item.orgName} ${item.contactName}`}
                          />
                          <div className="classify-review__main">
                            <div className="classify-review__title">
                              <span>{item.orgName}{item.department ? ` · ${item.department}` : ''}</span>
                              <span className="classify-review__person">{item.contactName} {item.contactTitle}</span>
                              {activeRole === 'HQ' && item.region && (
                                <span className="classify-review__region">{item.region}</span>
                              )}
                            </div>

                            {item.notes.length > 0 && (
                              <div className="classify-review__notes">{item.notes.join('; ')}</div>
                            )}

                            {edit ? (
                              <div className="classify-review__fields">
                                <div className="classify-review__field">
                                  <span className="classify-review__field-label">Segment</span>
                                  <span className="classify-review__old">{segmentLabel(item.before.targetName) || 'empty'}</span>
                                  <span className="classify-review__arrow">→</span>
                                  <DropdownSelect
                                    value={edit.targetCategoryId == null ? '' : String(edit.targetCategoryId)}
                                    onChange={value => {
                                      const id = value ? Number(value) : null;
                                      const hit = targets.find((target: any) => target.id === id);
                                      updateClassifyEdit(item.recordId, {
                                        targetCategoryId: id,
                                        targetName: hit?.name || '',
                                      });
                                    }}
                                    options={(() => {
                                      const options = [
                                        { value: '', label: 'Not set' },
                                        ...visibleTargets.map((target: any) => ({ value: String(target.id), label: segmentLabel(target.name) })),
                                      ];
                                      // AI may pick a list item hidden by shouldShowTargetOption;
                                      // add it to the options, otherwise the dropdown looks empty and the suggestion is invisible.
                                      const current = edit.targetCategoryId == null ? '' : String(edit.targetCategoryId);
                                      if (current && !options.some(option => option.value === current)) {
                                        options.push({ value: current, label: edit.targetName || `#${current}` });
                                      }
                                      return options;
                                    })()}
                                    ariaLabel="Segment"
                                    searchable
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="classify-review__failed">No classification result for this record; it cannot be written.</div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {classifyPhase === 'done' && classifyApplyResult && (
                <>
                  <div className="io-task-modal__stat-grid">
                    <div className="io-task-modal__stat">
                      <div className="io-task-modal__stat-value" style={{ color: 'var(--success)' }}>{classifyApplyResult.appliedCount}</div>
                      <div className="io-task-modal__stat-label">Written</div>
                    </div>
                    <div className="io-task-modal__stat">
                      <div className="io-task-modal__stat-value" style={{ color: classifyApplyResult.skippedCount > 0 ? 'var(--error)' : 'var(--text-secondary)' }}>{classifyApplyResult.skippedCount}</div>
                      <div className="io-task-modal__stat-label">Skipped</div>
                    </div>
                  </div>
                  {classifyApplyResult.infoAnomaly > 0 && (
                    <div className="io-task-modal__note">
                      Of these, {classifyApplyResult.infoAnomaly} were flagged as incomplete after writing (missing key fields or duplicates).
                    </div>
                  )}
                  {classifyApplyResult.skipped.length > 0 && (
                    <div className="classify-review__skiplist">
                      {classifyApplyResult.skipped.map(entry => (
                        <div key={entry.recordId} className="classify-review__skiprow">
                          <span>#{entry.recordId}</span>
                          <span>{entry.reason}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="io-task-modal__footer">
              {classifyPhase === 'confirm' && (
                <>
                  <button className="btn btn-secondary" onClick={closeClassifyModal}>Cancel</button>
                  <button className="btn btn-primary" onClick={runClassify} disabled={classifyTotal === 0 || classifyCountLoading}>
                    <AutoClassifyIcon className="h-4 w-4" />
                    Classify
                  </button>
                </>
              )}
              {classifyPhase === 'progress' && (
                <button className="btn btn-secondary" onClick={closeClassifyModal}>Cancel Dry Run</button>
              )}
              {classifyPhase === 'review' && (
                <>
                  <button
                    className="btn btn-secondary"
                    onClick={() => {
                      if (!window.confirm('Discarding throws away this dry run and you will need to run it again. Discard?')) return;
                      closeClassifyModal();
                    }}
                  >
                    Discard
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={applyClassify}
                    disabled={classifyApplying || classifyCheckedCount === 0}
                  >
                    {classifyApplying ? 'Writing…' : `Write to database (${classifyCheckedCount} )`}
                  </button>
                </>
              )}
              {classifyPhase === 'done' && (
                <>
                  {classifyApplyResult && classifyApplyResult.appliedCount > 0 && (
                    <button className="btn btn-secondary" onClick={exportClassifyResult}>Export results</button>
                  )}
                  <button className="btn btn-primary" onClick={closeClassifyModal}>Close</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
