'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Pencil,
  Plus,
  ArrowClockwise,
  MagicWand,
  FloppyDisk,
  NotePencil,
  ArrowCounterClockwise,
  X,
  Eye,
  EyeSlash,
  ClockCounterClockwise,
  Handshake,
  MapPin,
  Phone,
} from '@phosphor-icons/react';
import { useAuth } from '@/components/AuthProvider';
import { useMockRole } from '@/components/MockRoleContext';
import DropdownSelect from '@/components/DropdownSelect';
import EmployeeMultiSelect, { parseMdmList, serializeMdmList } from '@/components/EmployeeMultiSelect';
import EmployeeTagList from '@/components/EmployeeTagList';
import MaintainerOrgTags from '@/components/MaintainerOrgTags';
import RelationTagBadges from '@/components/RelationTagBadges';
import { InlineLoadingState } from '@/components/StateDisplay';
import { usePresence } from '@/hooks/usePresence';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import { isUpdatedThisQuarter, getCurrentQuarterLabel } from '@/lib/quarterUtils';
import {
  INTERACTION_TYPE_OPTIONS,
  isOwnHqRelation,
} from '@/lib/constants';
import { FocusTags, LevelText, StanceDot, StrengthBars, TypeChip } from '@/components/records/RecordCells';
import {
  CONTACT_LEVELS,
  FOCUS_AREAS,
  OTHER_TYPE,
  RELATIONSHIP_STRENGTHS,
  RELATIONSHIP_TYPES,
  STANCES,
  STRENGTH_COLORS,
  TYPE_GROUPS,
  typeDef,
} from '@/lib/relationshipModel';

const RefreshCw = ArrowClockwise;
const AutoClassifyIcon = MagicWand;
const Save = FloppyDisk;
const SquarePen = NotePencil;
const Undo2 = ArrowCounterClockwise;

const UPDATE_REASON_MAX_LENGTH = 60;

type DetailTab = 'info' | 'interactions';

interface RecordDetailModalProps {
  open: boolean;
  recordId: number | null;
  initialTab?: DetailTab;
  /** Open straight into edit mode (the row menu's "Edit record"). */
  startInEdit?: boolean;
  onClose: () => void;
  onToast: (toast: { message: string; type: 'success' | 'error' }) => void;
  onUpdated?: () => void | Promise<void>;
}

interface EditableRecordForm {
  city: string;
  orgName: string;
  department: string;
  contactTitle: string;
  contactName: string;
  contactInfo: string;
  relType: string;
  contactLevel: string;
  stance: string;
  myStrength: string;
  focusAreas: string;
  maintainer: string;
  filler: string;
  maintainerOrg: string;
  maintainerDerivedRegionName: string;
  maintainerMilitaryBranchName: string;
  maintainerSecondaryOrgName: string;
  remark: string;
  stakeholderType: string;
  targetCategoryList: string;
  adminLevel: string;
  titleLevel: string;
  region: string;
  tagIds: number[];
  ownerOrgId: number | null;
}

type EditableTextFieldKey = Exclude<keyof EditableRecordForm, 'tagIds' | 'ownerOrgId'>;

interface InteractionDraft {
  id?: number;
  date: string;
  type: string;
  content: string;
  feedback: string;
}

const animatedBodyStyle = {
  transition: 'height 320ms cubic-bezier(0.22, 1, 0.36, 1)',
} as const;

function normalizeTagIds(tags: any[] | undefined, allTags: any[] = []) {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((tag) => {
      if (typeof tag === 'number') return tag;
      if (typeof tag === 'string') return allTags.find((item) => item.name === tag)?.id;
      return tag?.id ?? allTags.find((item) => item.name === tag?.name)?.id;
    })
    .filter((id): id is number => typeof id === 'number' && Number.isFinite(id));
}

/** The signed-in user's own strength with this contact (their connection), else the owner's. */
function myStrengthOf(record: any, myName: string): string {
  const connections: any[] = record?.connections || [];
  const mine = connections.find((c) => c.name === myName) || connections.find((c) => c.role === 'Owner');
  return mine ? String(mine.strength) : '';
}

function buildEditableForm(record: any, myName = ''): EditableRecordForm {
  return {
    city: record?.city || '',
    orgName: record?.orgName || '',
    department: record?.department || '',
    contactTitle: record?.contactTitle || '',
    contactName: record?.contactName || '',
    contactInfo: record?.contactInfo || '',
    relType: record?.relType || '',
    contactLevel: record?.contactLevel || '',
    stance: record?.stance || 'unknown',
    myStrength: myStrengthOf(record, myName),
    focusAreas: (record?.focusAreas || []).join(','),
    maintainer: record?.maintainer || '',
    filler: record?.filler || '',
    maintainerOrg: record?.maintainerOrg || '',
    maintainerDerivedRegionName: record?.maintainerDerivedRegionName || '',
    maintainerMilitaryBranchName: record?.maintainerMilitaryBranchName || '',
    maintainerSecondaryOrgName: record?.maintainerSecondaryOrgName || '',
    remark: record?.remark || '',
    stakeholderType: record?.stakeholderType || '',
    targetCategoryList: record?.targetCategoryList || '',
    adminLevel: record?.adminLevel || '',
    titleLevel: record?.titleLevel || '',
    region: record?.region || '',
    tagIds: normalizeTagIds(record?.tags),
    ownerOrgId: record?.ownerOrgId ?? null,
  };
}

/** How the new relationship fields read in the "Confirm saving changes" list. */
const RELATIONSHIP_CHANGE_FORMAT: Record<string, (value: string) => string> = {
  relType: (v) => v,
  contactLevel: (v) => v,
  stance: (v) => (v ? STANCES[v as keyof typeof STANCES]?.full || v : ''),
  myStrength: (v) => (v === '' ? '' : RELATIONSHIP_STRENGTHS.find((st) => String(st.value) === v)?.short || v),
  focusAreas: (v) => v.split(',').filter(Boolean).join(', '),
};

function headInitials(name?: string) {
  return (name || '?').replace(/^(Rep\.|Sen\.|Hon\.|Dr\.|Mayor) /, '').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
}

function relativeDays(date?: string | null) {
  if (!date) return 'Never';
  const days = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000));
  if (Number.isNaN(days)) return 'Never';
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 31 ? `${days} days ago` : days < 365 ? `${Math.floor(days / 30)} months ago` : `${Math.floor(days / 365)} years ago`;
}

function daysSince(dateString?: string) {
  if (!dateString) return null;
  const diff = Date.now() - new Date(dateString).getTime();
  return Math.max(0, Math.floor(diff / 86400000));
}

export default function RecordDetailModal({
  open,
  recordId,
  initialTab = 'info',
  startInEdit = false,
  onClose,
  onToast,
  onUpdated,
}: RecordDetailModalProps) {
  const { user } = useAuth();
  const { effectiveRole } = useMockRole();
  const activeRole = user?.isMock ? effectiveRole : user?.role;
  const myName = user?.displayName || user?.username || '';
  const contentMeasureRef = useRef<HTMLDivElement | null>(null);
  const [record, setRecord] = useState<any>(null);
  const [targets, setTargets] = useState<any[]>([]);
  const [allTags, setAllTags] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<DetailTab>(initialTab);
  const [animatedBodyHeight, setAnimatedBodyHeight] = useState<number | null>(null);

  const [showAddInteraction, setShowAddInteraction] = useState(false);
  // Activity starts open as the third column; the header button collapses it
  const [activityOpen, setActivityOpen] = useState(true);
  const [revealed, setRevealed] = useState<{ email: boolean; phone: boolean }>({ email: false, phone: false });
  const [showConfirmUpdateModal, setShowConfirmUpdateModal] = useState(false);
  const [showSubmitEditModal, setShowSubmitEditModal] = useState(false);
  const [showAiOverwriteModal, setShowAiOverwriteModal] = useState(false);

  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmingUpdate, setConfirmingUpdate] = useState(false);
  const [refreshingAiClassification, setRefreshingAiClassification] = useState(false);
  const [submittingInteraction, setSubmittingInteraction] = useState(false);
  const [savingInteractionEdit, setSavingInteractionEdit] = useState(false);
  const [deletingInteractionId, setDeletingInteractionId] = useState<number | null>(null);

  const [form, setForm] = useState<EditableRecordForm>(() => buildEditableForm(null));
  const [maintainerList, setMaintainerList] = useState<MdmMemberResult[]>([]);
  const [fillerList, setFillerList] = useState<MdmMemberResult[]>([]);
  const [newInteraction, setNewInteraction] = useState<InteractionDraft>({
    date: '',
    type: 'Call',
    content: '',
    feedback: '',
  });
  const [editingInteractionId, setEditingInteractionId] = useState<number | null>(null);
  const [interactionDraft, setInteractionDraft] = useState<InteractionDraft | null>(null);
  const [editReason, setEditReason] = useState('');
  const [nextStep, setNextStep] = useState({ text: '', due: '' });
  const [joined, setJoined] = useState('');
  const [orgOptions, setOrgOptions] = useState<{ id: number; orgName: string }[]>([]);
  const { isPresent, isExiting } = usePresence(open, 200);
  const confirmUpdatePresence = usePresence(showConfirmUpdateModal, 200);
  const aiOverwritePresence = usePresence(showAiOverwriteModal, 200);
  const submitEditPresence = usePresence(showSubmitEditModal, 200);

  const fetchRecord = async (id: number) => {
    const response = await fetch(`/api/records/${id}`);
    if (!response.ok) throw new Error('load_failed');
    const data = await response.json();
    setRecord(data);
    setForm(buildEditableForm(data, myName));
    setMaintainerList(parseMdmList(data.maintainer, data.maintainerNames));
    setFillerList(parseMdmList(data.filler, data.fillerNames));
    return data;
  };

  useEffect(() => {
    const s = serializeMdmList(maintainerList);
    setForm((cur) => cur.maintainer === s ? cur : { ...cur, maintainer: s });
  }, [maintainerList]);

  useEffect(() => {
    const s = serializeMdmList(fillerList);
    setForm((cur) => cur.filler === s ? cur : { ...cur, filler: s });
  }, [fillerList]);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setActivityOpen(true);
    setRevealed({ email: false, phone: false });
  }, [initialTab, open]);

  useEffect(() => {
    const region = record?.region;
    if (!region) { setOrgOptions([]); return; }
    fetch(`/api/org-dict?region=${encodeURIComponent(region)}`)
      .then(r => r.json())
      .then(data => setOrgOptions(Array.isArray(data) ? data : []))
      .catch(() => setOrgOptions([]));
  }, [record?.region]);

  useEffect(() => {
    if (!open || !recordId) return;

    setLoading(true);
    Promise.all([
      fetchRecord(recordId),
      fetch('/api/targets').then(response => response.json()).catch(() => []),
      fetch('/api/tags').then(response => response.json()).catch(() => []),
    ])
      .then(([, targetList, tagList]) => {
        setTargets(Array.isArray(targetList) ? targetList : []);
        setAllTags(Array.isArray(tagList) ? tagList : []);
        setShowAddInteraction(false);
        setShowConfirmUpdateModal(false);
        setShowSubmitEditModal(false);
        setShowAiOverwriteModal(false);
        setEditing(startInEdit);
        setEditReason('');
        setEditingInteractionId(null);
        setInteractionDraft(null);
        setNewInteraction({ date: '', type: 'Call', content: '', feedback: '' });
      })
      .catch(() => {
        setRecord(null);
        onToast({ message: 'Couldn’t load details. Try again.', type: 'error' });
      })
      .finally(() => setLoading(false));
  }, [open, recordId, onToast]);

  useEffect(() => {
    if (!record || allTags.length === 0) return;
    const tagIds = normalizeTagIds(record.tags, allTags);
    setForm((current) => {
      if (current.tagIds.length === tagIds.length && current.tagIds.every((id) => tagIds.includes(id))) {
        return current;
      }
      return { ...current, tagIds };
    });
  }, [allTags, record]);

  useEffect(() => {
    if (!open) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  useLayoutEffect(() => {
    if (!open || !contentMeasureRef.current) return;

    const measure = () => {
      if (!contentMeasureRef.current) return;
      setAnimatedBodyHeight(contentMeasureRef.current.offsetHeight);
    };

    measure();

    const observer = new ResizeObserver(() => measure());
    observer.observe(contentMeasureRef.current);

    return () => observer.disconnect();
  }, [
    open,
    loading,
    activeTab,
    record,
    editing,
    showAddInteraction,
    editingInteractionId,
    interactionDraft,
  ]);

  const title = useMemo(() => {
    if (!record) return '';
    const org = record.orgName || '';
    const city = record.city && !org.toLowerCase().includes(record.city.toLowerCase()) ? record.city : '';
    const place = [org, city].filter(Boolean).join(', ');
    return [place, record.contactTitle].filter(Boolean).join(' · ');
  }, [record]);

  const subtitle = useMemo(() => {
    if (!record) return '';
    return [record.contactName, record.contactInfo].filter(Boolean).join(' · ');
  }, [record]);

  const targetOptions = useMemo(() => targets.map(target => target.name), [targets]);
  // HQ relationships have no region approver, so requests would hang forever; HQ relationships the user maintains are saved directly (same as the server).
  const isOwnHqRecord = useMemo(
    () => isOwnHqRelation(record, [user?.id, user?.username]),
    [record, user?.id, user?.username],
  );
  const canDirectSaveEdit = activeRole !== 'LOCAL' || isOwnHqRecord;
  const recordDisplayStatus = (record as any)?.displayStatus || (isUpdatedThisQuarter(record?.lastConfirmedAt) ? 'Updated' : 'Not Updated');
  // Calculated per record by the backend, with the specific reason (which field is missing / which record it duplicates / who has left)
  const anomalyReasons: string[] = useMemo(
    () => ((record as any)?.anomalyReasons as string[] | undefined) ?? [],
    [record],
  );
  const classifyStage: string = (record as any)?.classifyStage || '';

  const statusLabel = useMemo(() => {
    if (recordDisplayStatus === 'Owner Inactive') return 'Owner Inactive';
    if (recordDisplayStatus === 'Incomplete Info') return 'Data Issue';
    if (!record?.lastConfirmedAt) return 'Unconfirmed: contact info not verified yet';
    const quarterLabel = getCurrentQuarterLabel();
    if (recordDisplayStatus === 'Not Updated') return `Stale: not confirmed in ${quarterLabel}`;
    const dateText = new Date(record.lastConfirmedAt).toLocaleDateString('en-US');
    return `Updated: confirmed on ${dateText} (${quarterLabel})`;
  }, [recordDisplayStatus, record?.lastConfirmedAt]);

  // The pill shows a few words; the full sentence stays in its tooltip.
  const statusShort = useMemo(() => {
    if (recordDisplayStatus === 'Owner Inactive') return 'Owner inactive';
    if (recordDisplayStatus === 'Incomplete Info') return 'Data issue';
    if (!record?.lastConfirmedAt) return 'Not verified';
    if (recordDisplayStatus === 'Not Updated') return 'Stale';
    return `Confirmed ${new Date(record.lastConfirmedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  }, [recordDisplayStatus, record?.lastConfirmedAt]);

  const changedFields = useMemo(() => {
    if (!record) return {};
    const currentRecordTagIds = normalizeTagIds(record.tags, allTags);
    const extractUids = (v: string) => {
      try {
        const arr = JSON.parse(v);
        if (Array.isArray(arr))
          return new Set(arr.map((e: any) => String(e.code || e.id || '')).filter(Boolean));
      } catch { /* not JSON */ }
      return new Set(v.split(',').map((s) => s.trim()).filter(Boolean));
    };
    return Object.fromEntries(
      Object.entries(form).filter(([key, value]) => {
        if (key === 'tagIds') {
          if (!canDirectSaveEdit) return false;
          const nextIds = Array.isArray(value) ? value : [];
          if (currentRecordTagIds.length !== nextIds.length) return true;
          return nextIds.some((id) => !currentRecordTagIds.includes(id));
        }
        const oldVal = key === 'myStrength' ? myStrengthOf(record, myName) : String(record[key] || '');
        const newVal = String(value || '');
        if (oldVal === newVal) return false;
        if (key === 'maintainer' || key === 'filler') {
          // The people picker swaps a stored name for the user's id once it loads: same people, not a change.
          const oldNames = String(record[`${key}Names`] || oldVal).split(/[,，/]/).map((n) => n.trim()).filter(Boolean).sort().join('|');
          const newNames = (key === 'maintainer' ? maintainerList : fillerList).map((e) => (e.name || '').trim()).filter(Boolean).sort().join('|');
          if (oldNames && oldNames === newNames) return false;
          const oldUids = extractUids(oldVal);
          const newUids = extractUids(newVal);
          if (oldUids.size !== newUids.size) return true;
          if (Array.from(oldUids).some((uid) => !newUids.has(uid))) return true;
          return false;
        }
        return true;
      }),
    );
  }, [allTags, canDirectSaveEdit, fillerList, form, maintainerList, myName, record]);

  const setField = (field: EditableTextFieldKey, value: string) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const setSingleTag = (value: string) => {
    const tagId = Number(value);
    setForm((current) => ({
      ...current,
      tagIds: tagId ? [tagId] : [],
    }));
  };

  const formatTagIds = (tagIds: number[]) => {
    if (!tagIds.length) return '(empty)';
    return allTags
      .filter((tag) => tagIds.includes(tag.id))
      .map((tag) => tag.name)
      .join(', ') || '(empty)';
  };

  const startEditingInteraction = (log: any) => {
    setEditingInteractionId(log.id);
    setInteractionDraft({
      id: log.id,
      date: log.date || '',
      type: log.type || 'Call',
      content: log.content || '',
      feedback: log.feedback || '',
    });
  };

  const cancelAddInteraction = () => {
    setShowAddInteraction(false);
    setNextStep({ text: '', due: '' });
    setNewInteraction({ date: '', type: 'Call', content: '', feedback: '' });
  };

  const cancelInteractionEditing = () => {
    setEditingInteractionId(null);
    setInteractionDraft(null);
  };

  const handleEditSubmit = async () => {
    if (!recordId || !record) return;
    if (Object.keys(changedFields).length === 0) {
      setEditing(false);
      setEditReason('');
      return;
    }

    // Normalize maintainer/filler to UID comma-string before sending to API.
    // form.maintainer/filler holds serializeMdmList() JSON; API must receive plain UIDs.
    const normalizedChanges = { ...changedFields };
    if ('maintainer' in normalizedChanges) {
      normalizedChanges.maintainer = maintainerList.map((e) => e.code || e.id).filter(Boolean).join(',');
    }
    if ('filler' in normalizedChanges) {
      normalizedChanges.filler = fillerList.map((e) => e.code || e.id).filter(Boolean).join(',');
    }

    setSavingEdit(true);
    try {
      if (!canDirectSaveEdit) {
        const response = await fetch('/api/update-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recordId, changes: normalizedChanges, reason: editReason.trim() }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || 'Couldn’t submit the change request');
        onToast({ message: 'Changes sent for approval', type: 'success' });
        setShowSubmitEditModal(false);
        setEditing(false);
        setEditReason('');
        setForm({ ...buildEditableForm(record, myName), tagIds: normalizeTagIds(record?.tags, allTags) });
        setMaintainerList(parseMdmList(record?.maintainer, record?.maintainerNames));
        setFillerList(parseMdmList(record?.filler, record?.fillerNames));
        return;
      }

      const response = await fetch(`/api/records/${recordId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(normalizedChanges),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'Couldn’t save');

      await fetchRecord(recordId);
      await onUpdated?.();
      onToast({ message: 'Relationship saved', type: 'success' });
      setShowSubmitEditModal(false);
      setEditing(false);
      setEditReason('');
    } catch (error: any) {
      onToast({ message: error?.message || 'Couldn’t save', type: 'error' });
    } finally {
      setSavingEdit(false);
    }
  };

  const cancelEditing = () => {
    setEditing(false);
    setShowSubmitEditModal(false);
    setEditReason('');
    setForm({ ...buildEditableForm(record, myName), tagIds: normalizeTagIds(record?.tags, allTags) });
    setMaintainerList(parseMdmList(record?.maintainer, record?.maintainerNames));
    setFillerList(parseMdmList(record?.filler, record?.fillerNames));
  };

  const openEditSubmitConfirm = () => {
    if (Object.keys(changedFields).length === 0) {
      onToast({ message: 'No changes to submit', type: 'error' });
      return;
    }
    if (!canDirectSaveEdit && !editReason.trim()) {
      onToast({ message: 'Add a reason before submitting', type: 'error' });
      return;
    }
    setShowSubmitEditModal(true);
  };

  const handleConfirmUpdate = async () => {
    if (!recordId) return;

    setConfirmingUpdate(true);
    try {
      const response = await fetch(`/api/records/${recordId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ _action: 'confirm_update' }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'Couldn’t confirm the update');
      await fetchRecord(recordId);
      setShowConfirmUpdateModal(false);
      onToast({ message: 'This relationship is marked as updated', type: 'success' });
    } catch (error: any) {
      onToast({ message: error?.message || 'Couldn’t confirm the update', type: 'error' });
    } finally {
      setConfirmingUpdate(false);
    }
  };

  const handleRefreshAiClassification = async () => {
    if (!recordId) return;

    setRefreshingAiClassification(true);
    try {
      const response = await fetch(`/api/records/${recordId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ _action: 'reclassify' }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'Couldn’t refresh AI classification');

      await fetchRecord(recordId);
      await onUpdated?.();
      setShowAiOverwriteModal(false);
      const warning = payload?._classify?.classificationWarning || payload?._classify?.warnings?.[0];
      onToast({
        message: warning ? `AI classification refreshed; please review: ${warning}` : 'AI classification refreshed and replaced the previous one',
        type: 'success',
      });
    } catch (error: any) {
      onToast({ message: error?.message || 'Couldn’t refresh AI classification', type: 'error' });
    } finally {
      setRefreshingAiClassification(false);
    }
  };

  const handleAddInteraction = async () => {
    if (!recordId) return;
    if (!newInteraction.date || !newInteraction.content || !newInteraction.feedback) {
      onToast({ message: 'Date, notes and feedback are required', type: 'error' });
      return;
    }

    setSubmittingInteraction(true);
    try {
      const response = await fetch('/api/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordId, ...newInteraction, joined: joined.trim(),
          ...(nextStep.text.trim() ? { nextStep: nextStep.text.trim(), nextStepDue: nextStep.due } : {}),
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'Couldn’t add the activity');

      if (user?.isMock && nextStep.text.trim()) {
        const saved = await fetch(`/api/records/${recordId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nextStep: nextStep.text.trim(), nextStepDue: nextStep.due }),
        });
        if (!saved.ok) throw new Error('The activity was added, but the next step couldn’t be saved');
      }
      setNextStep({ text: '', due: '' });
      setJoined('');
      await fetchRecord(recordId);
      setShowAddInteraction(false);
      setNewInteraction({ date: '', type: 'Call', content: '', feedback: '' });
      onToast({ message: 'Activity added', type: 'success' });
    } catch (error: any) {
      onToast({ message: error?.message || 'Couldn’t add the activity', type: 'error' });
    } finally {
      setSubmittingInteraction(false);
    }
  };

  const handleSaveInteractionEdit = async () => {
    if (!interactionDraft?.id || !recordId) return;
    if (!interactionDraft.date || !interactionDraft.content || !interactionDraft.feedback) {
      onToast({ message: 'Date, notes and feedback are required', type: 'error' });
      return;
    }

    setSavingInteractionEdit(true);
    try {
      const response = await fetch('/api/interactions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(interactionDraft),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'Couldn’t save activity changes');

      await fetchRecord(recordId);
      cancelInteractionEditing();
      onToast({ message: 'Activity updated', type: 'success' });
    } catch (error: any) {
      onToast({ message: error?.message || 'Couldn’t save activity changes', type: 'error' });
    } finally {
      setSavingInteractionEdit(false);
    }
  };

  const handleDeleteInteraction = async (id: number) => {
    if (!recordId || deletingInteractionId !== null) return;

    setDeletingInteractionId(id);
    try {
      const response = await fetch('/api/interactions', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'Couldn’t delete the activity');

      await fetchRecord(recordId);
      if (editingInteractionId === id) cancelInteractionEditing();
      onToast({ message: 'Activity deleted', type: 'success' });
    } catch (error: any) {
      onToast({ message: error?.message || 'Couldn’t delete the activity', type: 'error' });
    } finally {
      setDeletingInteractionId(null);
    }
  };

  // One label / value row of the detail grid; in edit mode the value is swapped for its input.
  // Twelve small squares: one per month, filled when something was logged that month
  const { monthSquares, yearCount } = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 11 + i, 1));
    const list: any[] = record?.interactions || [];
    const squares = months.map(m => list.some(log => { const d = new Date(log.date); return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth(); }));
    const count = list.filter(log => { const d = new Date(log.date); return !Number.isNaN(+d) && +d >= +months[0]; }).length;
    return { monthSquares: squares, yearCount: count };
  }, [record]);

  // Email and phone stay masked until the eye is clicked. The record stores one contact field, so a missing
  // half is filled with placeholder text.
  const emailOf = (r: any) => {
    const raw = String(r.contactInfo || '');
    const found = raw.match(/[^\s,;]+@[^\s,;]+/);
    if (found) return found[0];
    return `${String(r.contactName || 'contact').toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@example.com`;
  };
  const phoneOf = (r: any) => {
    const raw = String(r.contactInfo || '');
    const found = raw.match(/\+?\d[\d\s().-]{6,}\d/);
    if (found) return found[0];
    const seed = Array.from(String(r.contactName || 'x')).reduce((a, c) => a + c.charCodeAt(0), 0);
    return `(555) 010-${String(1000 + (seed % 9000))}`;
  };
  const secretView = (value: string, key: 'email' | 'phone') => (
    <span className="rel-secret">
      <span className="rel-secret__val">{revealed[key] ? value : '•'.repeat(Math.min(14, Math.max(8, value.length)))}</span>
      <button type="button" className="rel-secret__eye" onClick={() => setRevealed(cur => ({ ...cur, [key]: !cur[key] }))} aria-label={`${revealed[key] ? 'Hide' : 'Show'} ${key}`} title={revealed[key] ? 'Hide' : 'Show'}>
        {revealed[key] ? <EyeSlash size={15} /> : <Eye size={15} />}
      </button>
    </span>
  );

  const kvRow = (label: string, view: ReactNode, edit?: ReactNode, required = false) => (
    <>
      <div className="rel-kv__k">{label}{editing && edit && required && <span className="rel-kv__req">*</span>}</div>
      <div className={`rel-kv__v${editing && edit ? ' rel-kv__v--edit' : ''}`}>{editing && edit ? edit : view}</div>
    </>
  );

  const textInput = (key: EditableTextFieldKey, label: string) => (
    <input type="text" className="form-input" value={form[key]} onChange={event => setField(key, event.target.value)} aria-label={label} />
  );

  const canEditAiClassifier = Boolean(user);
  const canEditRegion = activeRole === 'HQ';


  if (!isPresent) return null;

  return (
    <>
      <div className={`modal-overlay modal-overlay--soft${isExiting ? ' is-exiting' : ''}`} onClick={onClose}>
        <div className={`modal-content create-record-modal record-detail-modal rel-modal${activityOpen ? ' rel-modal--activity' : ''}${isExiting ? ' is-exiting' : ''}`} onClick={event => event.stopPropagation()}>
          <div className="rel-modal__head">
            {loading || !record ? (
              <h2 className="rel-modal__name">{loading ? 'Loading…' : 'Untitled relationship'}</h2>
            ) : (
              <>
                <span className="rel-modal__avatar">{headInitials(record.contactName)}</span>
                <div className="rel-modal__heading">
                  <h2 className="rel-modal__name">
                    {record.contactName || 'Unnamed contact'}
                    <StanceDot stance={record.stance} />
                  </h2>
                  <div className="rel-modal__sub">{title || 'No organization'}</div>
                </div>
              </>
            )}
            <div className="rel-modal__head-side">
              {!loading && record && <StrengthBars value={record.strength} />}
              {!loading && record && (
                <button type="button" className={`rel-act-toggle${activityOpen ? ' is-on' : ''}`} aria-pressed={activityOpen} onClick={() => setActivityOpen(v => !v)} title={activityOpen ? 'Hide activity' : 'Show activity'}>
                  <ClockCounterClockwise size={15} />
                  Activity
                  {record.interactions?.length ? <span className="rel-act-toggle__n">{record.interactions.length}</span> : null}
                </button>
              )}
              {!loading && record && (
                <button
                  type="button"
                  title={editing ? statusLabel : `${statusLabel}. Click to confirm the update`}
                  disabled={editing}
                  onClick={() => setShowConfirmUpdateModal(true)}
                  className={`record-detail-status record-detail-status--button ${recordDisplayStatus === 'Updated' ? 'record-detail-status--fresh' : 'record-detail-status--outdated'}`}
                >
                  <span className="record-detail-status__dot" />
                  {statusShort}
                </button>
              )}
              <button type="button" className="rel-modal__close" onClick={onClose} aria-label="Close relationship details">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Issue reasons: calculated per record by the backend, so users can see exactly what to fix when they open it. */}
          {!loading && record && (anomalyReasons.length > 0 || classifyStage === 'INSUFFICIENT_INFO') && (
            <div className="record-detail-anomaly">
              <ul className="record-detail-anomaly__list">
                {anomalyReasons.map((reason, index) => (
                  <li key={`reason-${index}`}>{reason}</li>
                ))}
                {classifyStage === 'INSUFFICIENT_INFO' && (
                  <li>AI classification needs more info: add organization, department or title details, then reclassify</li>
                )}
              </ul>
            </div>
          )}

          {editing ? (
            <div className="rel-editing-bar">
              <span>{canDirectSaveEdit ? 'Editing. Changes save directly.' : 'Editing. Your changes go to approval.'}</span>
              {!canDirectSaveEdit && (
                <div className="rel-editing-bar__reason">
                  <input
                    type="text"
                    className="form-input"
                    value={editReason}
                    maxLength={UPDATE_REASON_MAX_LENGTH}
                    onChange={event => setEditReason(event.target.value)}
                    placeholder="Reason for the change"
                    aria-label="Reason for the change"
                  />
                  <span>{editReason.length}/{UPDATE_REASON_MAX_LENGTH}</span>
                </div>
              )}
            </div>
          ) : null}

          <div
            className="record-detail-body-viewport"
            style={{
              height: animatedBodyHeight ? `${animatedBodyHeight}px` : undefined,
              ...animatedBodyStyle,
            }}
          >
            <div ref={contentMeasureRef} className="rel-modal__body">
              {loading ? (
                <div className="record-detail-empty">
                  <InlineLoadingState message="Loading relationship details…" minHeight={160} />
                </div>
              ) : !record ? (
                <div className="record-detail-empty">Record not found or you do not have access</div>
              ) : (
                <>
                <div className="rel-lastline">
                  <span className="rel-lastline__k">Last contact</span>
                  <b>{relativeDays(record.latestInteractionDate)}</b>
                  <span className="rel-lastline__months" aria-hidden="true">
                    {monthSquares.map((on, index) => <i key={index} className={on ? 'is-on' : ''} />)}
                  </span>
                  <span className="rel-lastline__n">{yearCount} interaction{yearCount === 1 ? '' : 's'} this year</span>
                </div>
                <div className={`rel-cols ${activityOpen ? 'rel-cols--3' : 'rel-cols--2'}`}>
                  <div>
                    <div className="rel-sec-t">Contact</div>
                    <div className="rel-box rel-kv">
                      {kvRow('Name', record.contactName || '—', textInput('contactName', 'Name'), true)}
                      {kvRow('Title', record.contactTitle || '—', textInput('contactTitle', 'Title'), true)}
                      {kvRow('Level', <LevelText level={record.contactLevel} />, (
                        <DropdownSelect
                          value={form.contactLevel}
                          onChange={(value) => setField('contactLevel', value)}
                          options={CONTACT_LEVELS.map((l) => ({ value: l.short, label: `${l.short} · ${l.full}` }))}
                          ariaLabel="Level"
                          disabled={!canEditAiClassifier}
                        />
                      ))}
                      {kvRow('Department', record.department || '—', textInput('department', 'Department'))}
                      {kvRow('Email', secretView(emailOf(record), 'email'), textInput('contactInfo', 'Contact info (email / phone)'), true)}
                      {!editing && kvRow('Phone', secretView(phoneOf(record), 'phone'))}
                    </div>

                    <div className="rel-sec-t">Organization</div>
                    <div className="rel-box rel-kv">
                      {kvRow('Name', record.orgName || '—', textInput('orgName', 'Organization'), true)}
                      {kvRow('Type', (
                        <span className="rel-kv__inline"><TypeChip type={record.relType} size="sm" /><span className="rel-muted">{typeDef(record.relType).full}</span></span>
                      ), (
                        <DropdownSelect
                          value={form.relType}
                          onChange={(value) => setField('relType', value)}
                          options={[
                            ...RELATIONSHIP_TYPES.map((t) => ({ value: t.short, label: t.full, group: TYPE_GROUPS[t.group].label, groupColor: TYPE_GROUPS[t.group].color })),
                            { value: OTHER_TYPE.short, label: OTHER_TYPE.full },
                          ]}
                          ariaLabel="Type"
                          disabled={!canEditAiClassifier}
                        />
                      ))}
                      {kvRow('City', record.city || '—', textInput('city', 'City'), true)}
                      {kvRow('Office', record.ownerOrg?.orgName || record.office || '—', (
                        <DropdownSelect
                          value={form.ownerOrgId != null ? String(form.ownerOrgId) : ''}
                          onChange={(v) => setForm(cur => ({ ...cur, ownerOrgId: v ? Number(v) : null }))}
                          options={[{ value: '', label: 'Select' }, ...orgOptions.map(o => ({ value: String(o.id), label: o.orgName }))]}
                          ariaLabel="Office"
                        />
                      ), true)}
                    </div>
                  </div>

                  <div>
                    <div className="rel-sec-t">Your relationship</div>
                    <div className="rel-box rel-box--pad">
                      <div className={`rel-ladder${editing ? ' rel-ladder--edit' : ''}`} role="group" aria-label="Your relationship strength">
                        {RELATIONSHIP_STRENGTHS.map((st) => {
                          const on = form.myStrength === String(st.value);
                          const c = STRENGTH_COLORS[st.value];
                          return (
                            <button
                              key={st.value}
                              type="button"
                              title={st.description}
                              disabled={!editing}
                              aria-pressed={on}
                              style={on ? { background: `${c}26`, borderColor: `${c}88`, color: c } : undefined}
                              onClick={() => setField('myStrength', String(st.value))}
                            >
                              {st.short}
                            </button>
                          );
                        })}
                      </div>
                      <div className="rel-muted rel-ladder__desc">
                        {(() => {
                          const cur = RELATIONSHIP_STRENGTHS.find((st) => String(st.value) === form.myStrength);
                          return cur ? `${cur.full}: ${cur.description}` : 'Not set yet.';
                        })()}
                      </div>
                      <div className="rel-kv rel-kv--flush">
                        {kvRow('Stance', <StanceDot stance={record.stance} showLabel />, (
                          <div className="rel-pick" role="group" aria-label="Stance">
                            {(Object.keys(STANCES) as (keyof typeof STANCES)[]).map((key) => (
                              <button key={key} type="button" aria-pressed={form.stance === key} onClick={() => setField('stance', key)}>{STANCES[key].full}</button>
                            ))}
                          </div>
                        ))}
                        {kvRow('Focus', <FocusTags items={record.focusAreas} max={6} />, (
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
                                  onClick={() => setField('focusAreas', (on ? selected.filter((x) => x !== area.short) : [...selected, area.short]).join(','))}
                                >
                                  {area.short}
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rel-sec-t">Ownership</div>
                    <div className="rel-box rel-kv">
                      {kvRow('Owner', <EmployeeTagList raw={record.maintainer} names={record.maintainerNames} compact />, (
                        <EmployeeMultiSelect label="Owner" required value={maintainerList} onChange={setMaintainerList} />
                      ), true)}
                      {kvRow('Filler', <EmployeeTagList raw={record.filler} names={record.fillerNames} compact />, (
                        <EmployeeMultiSelect label="Filler" required value={fillerList} onChange={setFillerList} />
                      ), true)}
                      {record.nextStep && kvRow('Next step', <>{record.nextStep}{record.nextStepDue ? <span className="rel-muted"> · due {record.nextStepDue}</span> : null}</>)}
                      {kvRow('Notes', record.remark || '—', (
                        <textarea className="form-textarea" value={form.remark} onChange={event => setField('remark', event.target.value)} rows={2} style={{ resize: 'none' }} aria-label="Notes" />
                      ))}
                    </div>

                    {!editing && (record.connections || []).length > 1 && (
                      <>
                        <div className="rel-sec-t">Also knows them</div>
                        <div className="rel-box">
                          {(record.connections as any[]).filter((c) => c.role !== 'Owner').map((c, i) => (
                            <div key={`${c.name}-${i}`} className="rel-conn">
                              <span className="rel-conn__avatar">{headInitials(c.name)}</span>
                              <span className="rel-conn__name">{c.name}<span className="rel-muted">{c.office ? ` · ${c.office}` : ''}</span></span>
                              <StrengthBars value={c.strength} />
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  {activityOpen && (
                  <div className="rel-activity">
                    <div className="rel-activity__head">
                      <div className="rel-sec-t">Activity{record.interactions?.length ? <span className="rel-tabs__n">{record.interactions.length}</span> : null}</div>
                      {!showAddInteraction && (
                        <button type="button" className="rel-activity__add" onClick={() => setShowAddInteraction(true)}>
                          <Plus className="h-3.5 w-3.5" /> Log
                        </button>
                      )}
                    </div>

                    {showAddInteraction && (
                      <section className="rel-activity__form">
                        <div className="rel-activity__row">
                          <input type="date" className="form-input" aria-label="Activity date" value={newInteraction.date} onChange={event => setNewInteraction(current => ({ ...current, date: event.target.value }))} />
                        </div>
                        <div className="rel-typecards" role="group" aria-label="Activity type">
                          {INTERACTION_TYPE_OPTIONS.map(option => {
                            const Icon = option === 'Call' ? Phone : option === 'Site Visit' ? MapPin : Handshake;
                            return (
                              <button key={option} type="button" aria-pressed={newInteraction.type === option} className={newInteraction.type === option ? 'is-on' : ''} onClick={() => setNewInteraction(current => ({ ...current, type: option }))}>
                                <Icon size={16} />
                                <span>{option}</span>
                              </button>
                            );
                          })}
                        </div>
                        <textarea className="form-textarea" rows={3} value={newInteraction.content} onChange={event => setNewInteraction(current => ({ ...current, content: event.target.value }))} placeholder="What happened?" style={{ resize: 'none' }} aria-label="Activity notes" />
                        <textarea className="form-textarea" rows={2} value={newInteraction.feedback} onChange={event => setNewInteraction(current => ({ ...current, feedback: event.target.value }))} placeholder="Feedback from them (optional)" style={{ resize: 'none' }} aria-label="Activity feedback" />
                        {/* "Who else joined" is only stored for demo data so far; the next step is saved in both modes */}
                        {user?.isMock && (
                          <input type="text" className="form-input" value={joined} onChange={event => setJoined(event.target.value)} placeholder="Who else joined (optional)" aria-label="Who else joined" />
                        )}
                        {(
                          <div className="rel-activity__row">
                            <input type="text" className="form-input" style={{ flex: 1, minWidth: 0 }} value={nextStep.text} onChange={event => setNextStep(current => ({ ...current, text: event.target.value }))} placeholder="Next step (optional)" aria-label="Next step" />
                            <input type="date" className="form-input" style={{ width: 140 }} aria-label="Next step due date" value={nextStep.due} onChange={event => setNextStep(current => ({ ...current, due: event.target.value }))} />
                          </div>
                        )}
                        <div className="rel-activity__actions">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={cancelAddInteraction} disabled={submittingInteraction}>Cancel</button>
                          <button type="button" className="btn btn-primary btn-sm" onClick={handleAddInteraction} disabled={submittingInteraction}>{submittingInteraction ? 'Adding…' : 'Add'}</button>
                        </div>
                      </section>
                    )}

                    <ol className="rel-timeline">
                      {(record.interactions || []).map((log: any) => {
                        const isEditingCard = editingInteractionId === log.id && interactionDraft;
                        const typeName = (isEditingCard ? interactionDraft.type : log.type) || 'Call';
                        const typeKey = typeName.toLowerCase().replace(/\s+/g, '-');
                        return (
                          <li key={log.id} className={`rel-timeline__node rel-timeline__node--${typeKey}`}>
                            <span className="rel-timeline__dot" aria-hidden="true" />
                            <div className="rel-timeline__head">
                              <span className="rel-timeline__date">{isEditingCard ? interactionDraft.date || 'Editing' : log.date || 'No date'}</span>
                              <span className={`record-interaction-type-tag record-interaction-type-tag--${typeKey}`}>{typeName}</span>
                              <span className="rel-timeline__tools">
                                <button type="button" title={isEditingCard ? 'Cancel' : 'Edit'} aria-label={isEditingCard ? 'Cancel editing' : 'Edit activity'} onClick={() => (isEditingCard ? cancelInteractionEditing() : startEditingInteraction(log))} disabled={deletingInteractionId === log.id}>
                                  {isEditingCard ? <Undo2 className="h-3.5 w-3.5" /> : <SquarePen className="h-3.5 w-3.5" />}
                                </button>
                                <button type="button" className="is-danger" title="Delete" aria-label="Delete activity" onClick={() => handleDeleteInteraction(log.id)} disabled={deletingInteractionId === log.id}>
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </span>
                            </div>
                            {isEditingCard ? (
                              <div className="rel-activity__form rel-activity__form--inline">
                                <div className="rel-activity__row">
                                  <input type="date" className="form-input" aria-label="Activity date" value={interactionDraft.date} onChange={event => setInteractionDraft(current => current ? { ...current, date: event.target.value } : current)} />
                                  <DropdownSelect
                                    value={interactionDraft.type}
                                    onChange={value => setInteractionDraft(current => current ? { ...current, type: value } : current)}
                                    options={INTERACTION_TYPE_OPTIONS.map(option => ({ value: option, label: option }))}
                                    ariaLabel="Activity type"
                                  />
                                </div>
                                <textarea className="form-textarea" rows={3} value={interactionDraft.content} onChange={event => setInteractionDraft(current => current ? { ...current, content: event.target.value } : current)} style={{ resize: 'none' }} aria-label="Activity notes" />
                                <textarea className="form-textarea" rows={2} value={interactionDraft.feedback} onChange={event => setInteractionDraft(current => current ? { ...current, feedback: event.target.value } : current)} style={{ resize: 'none' }} aria-label="Activity feedback" />
                                <div className="rel-activity__actions">
                                  <button type="button" className="btn btn-secondary btn-sm" onClick={cancelInteractionEditing} disabled={savingInteractionEdit}>Cancel</button>
                                  <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveInteractionEdit} disabled={savingInteractionEdit}>{savingInteractionEdit ? 'Saving…' : 'Save'}</button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className="rel-timeline__text">{log.content || 'No notes'}</p>
                                {log.feedback && <p className="rel-timeline__feedback">“{log.feedback}”</p>}
                                <div className="rel-timeline__meta">{log.createdByName || log.createdBy || 'System'}{log.joined ? ` · with ${log.joined}` : ''}</div>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                    {!showAddInteraction && (!record.interactions || record.interactions.length === 0) && (
                      <div className="rel-activity__empty">No activity yet. Log the first call, visit or meeting.</div>
                    )}
                  </div>
                  )}
                </div>
                </>
              )}
            </div>
          </div>

          {/* The footer shows only what can be done in the current state, and the blue primary button is always this step's main action.
              Closing is handled by the × in the title bar (including Esc / clicking the backdrop), so there is no separate "Back". */}
          <div className="create-record-actions record-detail-actions record-detail-actions--stable">
            {editing ? (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary create-record-submit-button record-detail-action-button"
                    onClick={cancelEditing}
                    disabled={savingEdit}
                  >
                    <Undo2 className="h-4 w-4" />
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary create-record-submit-button record-detail-action-button"
                    onClick={openEditSubmitConfirm}
                    disabled={savingEdit}
                  >
                    <Save className="h-4 w-4" />
                    {savingEdit
                      ? (canDirectSaveEdit ? 'Saving...' : 'Submitting...')
                      : (canDirectSaveEdit ? 'Save' : 'Submit Changes')}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary create-record-submit-button record-detail-action-button record-detail-action-button"
                    onClick={() => setShowConfirmUpdateModal(true)}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Confirm Update
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary create-record-submit-button record-detail-action-button"
                    onClick={() => setEditing(true)}
                  >
                    <Pencil className="h-4 w-4" />
                    Edit
                  </button>
                </>
            )}
          </div>
        </div>
      </div>

      {confirmUpdatePresence.isPresent && (
        <div className={`modal-overlay modal-overlay--soft${confirmUpdatePresence.isExiting ? ' is-exiting' : ''}`} onClick={() => setShowConfirmUpdateModal(false)}>
          <div className={`modal-content record-confirm-update-modal${confirmUpdatePresence.isExiting ? ' is-exiting' : ''}`} onClick={event => event.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px', fontSize: 16, color: 'var(--text-primary)' }}>Confirm relationship info is up to date</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              Please confirm that this contact's city, organization, title, name and contact info have all been re-verified.
            </p>
            <p style={{ margin: '0 0 20px', fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              After you confirm, this relationship is marked "Updated" and its last confirmed time is refreshed.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setShowConfirmUpdateModal(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleConfirmUpdate} disabled={confirmingUpdate}>
                {confirmingUpdate ? 'Confirming...' : 'Confirm and Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      {aiOverwritePresence.isPresent && (
        <div className={`modal-overlay modal-overlay--soft${aiOverwritePresence.isExiting ? ' is-exiting' : ''}`} onClick={() => !refreshingAiClassification && setShowAiOverwriteModal(false)}>
          <div className={`modal-content record-confirm-update-modal${aiOverwritePresence.isExiting ? ' is-exiting' : ''}`} onClick={event => event.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px', fontSize: 16, color: 'var(--text-primary)' }}>Refresh AI Classification</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              The system will re-run AI classification using this relationship's city, organization, department, title and other details.
            </p>
            <p style={{ margin: '0 0 20px', fontSize: 13, lineHeight: 1.7, color: 'var(--warning)' }}>
              Confirming will replace the current stakeholder type, segment, government level and seniority. Review the result for accuracy after refreshing.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setShowAiOverwriteModal(false)} disabled={refreshingAiClassification}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleRefreshAiClassification} disabled={refreshingAiClassification}>
                {refreshingAiClassification ? 'Refreshing...' : 'Replace and Refresh'}
              </button>
            </div>
          </div>
        </div>
      )}

      {submitEditPresence.isPresent && (
        <div className={`modal-overlay modal-overlay--soft${submitEditPresence.isExiting ? ' is-exiting' : ''}`} onClick={() => !savingEdit && setShowSubmitEditModal(false)}>
          <div className={`modal-content record-confirm-update-modal${submitEditPresence.isExiting ? ' is-exiting' : ''}`} onClick={event => event.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px', fontSize: 16, color: 'var(--text-primary)' }}>
              {canDirectSaveEdit ? 'Confirm saving changes' : 'Confirm submitting change request'}
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              Fields changed: {Object.keys(changedFields).length}.
              {canDirectSaveEdit ? 'Changes save immediately and are logged.' : 'Submitting sends it for approval.'}
            </p>
            {Object.keys(changedFields).length > 0 && (
              <div className="record-detail-submit-summary">
                <div className="record-detail-submit-summary__label">Changes</div>
                <div className="record-detail-submit-summary__list">
                  {Object.entries(changedFields).map(([key, nextValue]) => {
                    const previousValue = key === 'tagIds'
                      ? formatTagIds(normalizeTagIds(record?.tags, allTags))
                      : key === 'maintainer'
                        ? (record?.maintainerNames || record?.maintainer || '')
                        : key === 'filler'
                          ? (record?.fillerNames || record?.filler || '')
                          : key in RELATIONSHIP_CHANGE_FORMAT
                            ? RELATIONSHIP_CHANGE_FORMAT[key](key === 'myStrength' ? myStrengthOf(record, myName) : (Array.isArray(record?.[key]) ? record[key].join(',') : String(record?.[key] ?? '')))
                            : (record ? String(record[key] ?? '') : '');
                    const nextDisplayValue = key === 'tagIds'
                      ? formatTagIds(Array.isArray(nextValue) ? nextValue : [])
                      : key === 'maintainer'
                        ? (maintainerList.map((e) => e.name).filter(Boolean).join(' / ') || '(empty)')
                        : key === 'filler'
                          ? (fillerList.map((e) => e.name).filter(Boolean).join(' / ') || '(empty)')
                          : key in RELATIONSHIP_CHANGE_FORMAT
                            ? (RELATIONSHIP_CHANGE_FORMAT[key](String(nextValue ?? '')) || '(empty)')
                            : String(nextValue || '(empty)');
                    const label = ({
                      relType: 'Type',
                      contactLevel: 'Level',
                      stance: 'Stance',
                      myStrength: 'Your relationship',
                      focusAreas: 'Focus areas',
                      stakeholderType: 'Stakeholder Type',
                      adminLevel: 'Government Level',
                      targetCategoryList: 'Segment',
                      city: 'City',
                      orgName: 'Organization',
                      department: 'Department',
                      contactTitle: 'Contact Title',
                      titleLevel: 'Seniority',
                      contactName: 'Name',
                      contactInfo: 'Contact Info',
                      maintainer: 'Owner',
                      filler: 'Filler',
                      maintainerOrg: 'Owner\'s Org',
                      ownerOrgId: 'Office',
                      remark: 'Notes',
                      region: 'Region',
                      tagIds: 'Tags',
                    } as Record<string, string>)[key] || key;

                    return (
                      <div key={key} className="record-detail-submit-change">
                        <div className="record-detail-submit-change__field">{label}</div>
                        <div className="record-detail-submit-change__values">
                          <div className="record-detail-submit-change__value record-detail-submit-change__value--previous">
                            {previousValue || <span>(empty)</span>}
                          </div>
                          <div className="record-detail-submit-change__arrow">→</div>
                          <div className="record-detail-submit-change__value record-detail-submit-change__value--next">
                            {nextDisplayValue}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setShowSubmitEditModal(false)} disabled={savingEdit}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleEditSubmit} disabled={savingEdit}>
                {savingEdit ? (canDirectSaveEdit ? 'Saving...' : 'Submitting...') : (canDirectSaveEdit ? 'Confirm Save' : 'Confirm Submit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
