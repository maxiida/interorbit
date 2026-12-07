import { parseMdmNames } from './peopleNames';
import { HELIX_RECORDS, enrichLegacyMockRecord } from '@/lib/mock/helixRecords';
import { legacyType } from '@/lib/relationshipModel';
import { relationshipFields, type Connection } from '@/lib/relationshipView';
import { MOCK_RECORDS, mockTagNamesFromIds, normalizeMockTagNames, type MockPrmRecord } from '@/lib/mock/records';
import { buildTaskCenterMockApprovals } from '@/lib/mock/taskCenter';
import { extractNewValues } from '@/lib/auditChanges';
import { MOCK_HQ_ADMIN, MOCK_PEOPLE, MOCK_REGION_ADMIN } from '@/lib/mock/people';
import { MOCK_SIM_USER, MOCK_SIM_REGION, type MockRole } from '@/lib/mockRole';

type MockInteractionLog = {
  id: number;
  recordId: number;
  date: string;
  type: string;
  content: string;
  feedback: string;
  createdBy: string;
  /** Colleagues who were also there */
  joined?: string;
  createdAt: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
  isDeleted?: boolean;
  deletedAt?: string | null;
  deletedBy?: string | null;
};

type MockUpdateRequest = any;
type MockDeleteRequest = any;

type Store = {
  records: MockPrmRecord[];
  interactions: MockInteractionLog[];
  updateRequests: MockUpdateRequest[];
  deleteRequests: MockDeleteRequest[];
  transferRequests: any[];
  approvalsSeeded?: boolean;
  nextRecordId: number;
  nextInteractionId: number;
  nextRequestId: number;
  /** Sizes right after seeding, to tell how much visitors have added since. */
  seededRecords?: number;
  seededInteractions?: number;
};

const globalStore = globalThis as typeof globalThis & { __interorbitMockStoreV7?: Store };

// The public demo keeps everything in memory. Visitor input is clipped, and once visitors have added a lot the
// store is rebuilt from the seed, so nobody can grow it until the process runs out of memory.
const MAX_DEMO_TEXT = 4000;
const MAX_DEMO_LIST = 50;
const MAX_DEMO_KEYS = 100;
const MAX_ADDED_RECORDS = 1000;
const MAX_ADDED_INTERACTIONS = 5000;
const MAX_DEMO_REQUESTS = 2000;

function clipDemoInput<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return (value.length > MAX_DEMO_TEXT ? value.slice(0, MAX_DEMO_TEXT) : value) as T;
  if (value === null || typeof value !== 'object') return value;
  if (depth >= 4) return (Array.isArray(value) ? [] : {}) as T;
  if (Array.isArray(value)) return value.slice(0, MAX_DEMO_LIST).map((item) => clipDemoInput(item, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  Object.entries(value as Record<string, unknown>).slice(0, MAX_DEMO_KEYS).forEach(([key, item]) => {
    out[key] = clipDemoInput(item, depth + 1);
  });
  return out as T;
}

function resetDemoStoreIfOversized() {
  const store = globalStore.__interorbitMockStoreV7;
  if (!store) return;
  const addedRecords = store.records.length - (store.seededRecords ?? store.records.length);
  const addedInteractions = store.interactions.length - (store.seededInteractions ?? store.interactions.length);
  if (
    addedRecords >= MAX_ADDED_RECORDS
    || addedInteractions >= MAX_ADDED_INTERACTIONS
    || store.updateRequests.length >= MAX_DEMO_REQUESTS
    || store.deleteRequests.length >= MAX_DEMO_REQUESTS
  ) {
    delete globalStore.__interorbitMockStoreV7; // getStore() seeds a fresh one
  }
}

function cloneRecord(record: MockPrmRecord): MockPrmRecord {
  return { ...record, tags: normalizeMockTagNames(record.tags) };
}

// Each relationship gets a short history: the latest logged interaction plus two to four earlier ones,
// so the activity timeline in the detail popup has something to show.
// Colleagues who log or join an interaction come from the record's own office, then its region.
function colleaguesFor(record: MockPrmRecord): string[] {
  const active = MOCK_PEOPLE.filter((p) => p.isActive);
  const office = active.filter((p) => record.localOffice && p.localOffice === record.localOffice);
  const region = active.filter((p) => record.region === 'HQ' ? p.role === 'HQ' : p.region === record.region);
  const names = Array.from(new Set([...office, ...region].map((p) => p.displayName)));
  return names.length ? names : [MOCK_HQ_ADMIN.displayName];
}
const HISTORY_TEMPLATES: Record<string, string[]> = {
  Visit: [
    'Quarterly visit with {first} to review policy priorities',
    'Met {first} at {org} to walk through our regional roadmap',
    'Introduced our new regional lead to {first}',
    'Coffee with {first}: swapped notes on the upcoming session',
  ],
  'Site Visit': [
    'Hosted {first} for a facility tour and a workforce briefing',
    'Joint site walk with the {org} team on local hiring plans',
  ],
  Call: [
    'Short call with {first} to follow up on last meeting',
    'Called {first} with a heads-up on an upcoming filing',
    'Checked in with {first} on timeline and next steps',
  ],
};
const HISTORY_FEEDBACK = [
  'Open to a follow-up next quarter',
  'Asked for a one-page briefing on local jobs',
  'Positive; wants to meet our executive sponsor',
  'Neutral; needs more data before taking a position',
  'Supportive, and will mention us in the committee',
  'Prefers short calls over formal meetings',
];

function buildInteractionHistory(records: MockPrmRecord[]): MockInteractionLog[] {
  const logs: MockInteractionLog[] = [];
  let nextId = 50000;
  records.forEach((record) => {
    if (!record.latestInteractionDate || !record.latestInteractionRecord) return;
    const owner = record.filler || MOCK_SIM_USER;
    const pool = colleaguesFor(record).filter((name) => name !== owner);
    const colleagues = pool.length ? pool : [MOCK_HQ_ADMIN.displayName];
    logs.push({
      id: nextId++,
      recordId: record.id,
      date: record.latestInteractionDate,
      type: record.id % 3 === 0 ? 'Call' : record.id % 7 === 0 ? 'Site Visit' : 'Visit',
      content: record.latestInteractionRecord,
      feedback: record.latestInteractionFeedback || HISTORY_FEEDBACK[record.id % HISTORY_FEEDBACK.length],
      createdBy: owner,
      joined: record.id % 4 === 0 ? colleagues[record.id % colleagues.length] : undefined,
      createdAt: record.updatedAt || new Date().toISOString(),
      isDeleted: false,
    });
    const first = (record.contactName || 'them').replace(/^(Rep\.|Sen\.|Hon\.|Dr\.|Mayor) /, '').split(' ')[0];
    const extra = 2 + (record.id % 3);
    let when = new Date(record.latestInteractionDate).getTime();
    for (let i = 0; i < extra; i++) {
      const types = ['Visit', 'Call', 'Site Visit', 'Call', 'Visit'];
      const type = types[(record.id + i) % types.length];
      const templates = HISTORY_TEMPLATES[type];
      when -= (18 + ((record.id * (i + 3)) % 40)) * 86_400_000;
      const date = new Date(when).toISOString().slice(0, 10);
      logs.push({
        id: nextId++,
        recordId: record.id,
        date,
        type,
        content: templates[(record.id + i) % templates.length].replace('{first}', first).replace('{org}', record.orgName || 'their office'),
        feedback: HISTORY_FEEDBACK[(record.id + i * 2) % HISTORY_FEEDBACK.length],
        createdBy: i % 2 === 0 ? owner : colleagues[(record.id + i) % colleagues.length],
        joined: (record.id + i) % 3 === 0 ? colleagues[(record.id + i + 2) % colleagues.length] : undefined,
        createdAt: new Date(when).toISOString(),
        isDeleted: false,
      });
    }
  });
  return logs;
}

function getStore(): Store {
  if (!globalStore.__interorbitMockStoreV7) {
    // Keep most records current relative to today so the demo never looks stale.
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const quarterStart = new Date(new Date().getFullYear(), Math.floor(new Date().getMonth() / 3) * 3, 1);
    const sinceQuarterStart = Math.max(1, Math.floor((Date.now() - quarterStart.getTime()) / 86_400_000));
    const records: MockPrmRecord[] = MOCK_RECORDS.map(cloneRecord).map((record, index) => {
      const recent = daysAgo((index * 7) % sinceQuarterStart);
      return {
        ...record,
        lastConfirmedAt: index % 5 === 4 ? record.lastConfirmedAt : recent,
        updatedAt: index % 5 === 4 ? record.updatedAt : recent,
        latestInteractionDate: index % 4 === 3 || !record.latestInteractionDate ? record.latestInteractionDate : recent.slice(0, 10),
        interactionDateDt: index % 4 === 3 || !record.latestInteractionDate ? record.interactionDateDt : recent,
      };
    }).map((record, index): MockPrmRecord => enrichLegacyMockRecord(record as MockPrmRecord, index, legacyType(record)))
      // Helix Dynamics records already carry dates relative to today.
      .concat(HELIX_RECORDS.map(cloneRecord));
    globalStore.__interorbitMockStoreV7 = {
      records,
      interactions: buildInteractionHistory(records),
      updateRequests: [],
      deleteRequests: [],
      transferRequests: [],
      nextRecordId: Math.max(...records.map(record => record.id), 1000) + 1,
      nextInteractionId: 60000,
      nextRequestId: 70000,
    };
  }
  const store = globalStore.__interorbitMockStoreV7;
  if (!store.approvalsSeeded) {
    store.approvalsSeeded = true;
    seedApprovals(store);
    store.seededRecords = store.records.length;
    store.seededInteractions = store.interactions.length;
  }
  return store;
}

// Seeded requests live in the store with the ones made this session, so approving one edits the record.
// Requests already decided (and admins' direct edits) are applied, so records match what the Approvals page says happened.
function seedApprovals(store: Store) {
  const base = buildTaskCenterMockApprovals('');
  store.updateRequests.push(...base.updateRequests.map((r) => ({ ...r, changes: { ...r.changes } })));
  store.deleteRequests.push(...base.deleteRequests.map((r) => ({ ...r })));
  store.transferRequests = base.transferRequests.map((r) => ({ ...r }));
  base.updateRequests.filter((r) => r.status === 'approved').forEach((r) => updateMockRecord(r.recordId, extractNewValues(r.changes)));
  base.deleteRequests.filter((r) => r.status === 'approved').forEach((r) => deleteMockRecord(r.recordId));
}

export function listMockRecords() {
  return getStore().records;
}

export function findMockRecord(id: number) {
  return getStore().records.find(record => record.id === id) || null;
}

export function listMockInteractions(recordId: number) {
  return getStore().interactions
    .filter(log => log.recordId === recordId && !log.isDeleted)
    .sort((left, right) => right.date.localeCompare(left.date) || right.createdAt.localeCompare(left.createdAt));
}

export function createMockRecord(rawBody: Record<string, any>, mockRole: MockRole) {
  resetDemoStoreIfOversized();
  const body = clipDemoInput(rawBody || {});
  const store = getStore();
  const now = new Date().toISOString();
  const region = mockRole === 'HQ'
    ? String(body.region || MOCK_SIM_REGION)
    : MOCK_SIM_REGION;
  const filler = mockRole === 'LOCAL' ? MOCK_SIM_USER : String(body.filler || MOCK_HQ_ADMIN.displayName);
  const localOffice = mockRole === 'LOCAL' ? 'Los Angeles Office' : String(body.localOffice || body.maintainerOrg || 'Los Angeles Office');

  const record: MockPrmRecord = {
    id: store.nextRecordId++,
    orgName: String(body.orgName || ''),
    contactName: String(body.contactName || ''),
    contactTitle: String(body.contactTitle || ''),
    department: String(body.department || ''),
    city: String(body.city || ''),
    region,
    localOffice,
    stakeholderType: String(body.stakeholderType || ''),
    adminLevel: String(body.adminLevel || ''),
    targetCategoryList: String(body.targetCategoryList || ''),
    priority: String(body.priority || ''),
    maintainer: String(body.maintainer || filler),
    filler,
    maintainerOrg: String(body.maintainerOrg || localOffice),
    remark: String(body.remark || ''),
    contactInfo: String(body.contactInfo || ''),
    isDeleted: false,
    titleLevel: String(body.titleLevel || ''),
    totalInteractions: 0,
    latestInteractionDate: '',
    latestInteractionRecord: '',
    latestInteractionFeedback: '',
    createdAt: now,
    updatedAt: now,
    lastConfirmedAt: now,
    tags: mockTagNamesFromIds(body.tagIds),
  };

  // Saved people are a JSON list, so name the owner here; the creator holds the strength picked on the form
  const owner = parseMdmNames(record.maintainer)[0];
  if (owner) record.connections = [{ name: owner, office: localOffice, strength: 0, role: 'Owner' }];
  applyRelationshipChanges(record, body, mockRole === 'LOCAL' ? MOCK_SIM_USER : (parseMdmNames(record.filler)[0] || record.filler));

  store.records.unshift(record);

  if (body.latestInteractionDate && body.latestInteractionRecord) {
    createMockInteraction({
      recordId: record.id,
      date: body.latestInteractionDate,
      type: body.latestInteractionType || 'Visit',
      content: body.latestInteractionRecord,
      feedback: body.latestInteractionFeedback || 'Logged',
    }, filler);
  }

  return record;
}

const RELATIONSHIP_KEYS = new Set(['relType', 'contactLevel', 'stance', 'nextStep', 'nextStepDue']);

/** Writes the new relationship fields: Type/Level/stance as strings, focus areas as a list, and the editor's own
 *  strength onto their connection (added as a Support connection when they had none). */
function applyRelationshipChanges(record: MockPrmRecord, changes: Record<string, any>, editor?: string) {
  RELATIONSHIP_KEYS.forEach((key) => {
    if (changes[key] !== undefined && changes[key] !== null) (record as any)[key] = String(changes[key]);
  });
  if (changes.focusAreas !== undefined && changes.focusAreas !== null) {
    const list = Array.isArray(changes.focusAreas) ? changes.focusAreas : String(changes.focusAreas).split(/[,，]/);
    record.focusAreas = list.map((item: unknown) => String(item).trim()).filter(Boolean);
  }
  if (changes.myStrength !== undefined && changes.myStrength !== null && changes.myStrength !== '') {
    const strength = Math.max(0, Math.min(4, Number(changes.myStrength))) as Connection['strength'];
    const base = relationshipFields(record);
    const connections = base.connections.map((c) => ({ ...c }));
    const name = editor || connections[0]?.name || String(record.maintainer || '');
    const mine = connections.find((c) => c.name === name);
    if (mine) mine.strength = strength;
    else connections.push({ name, office: base.office, strength, role: 'Support' });
    record.connections = connections;
  }
}

export function updateMockRecord(id: number, rawChanges: Record<string, any>, editor?: string) {
  const changes = clipDemoInput(rawChanges || {});
  const record = findMockRecord(id);
  if (!record || record.isDeleted) return null;
  applyRelationshipChanges(record, changes, editor);
  const blocked = new Set(['id', 'createdAt', 'isDeleted', 'deletedAt', 'deletedByUserId', 'focusAreas', 'connections', 'myStrength', ...RELATIONSHIP_KEYS]);
  if (Array.isArray(changes.tagIds)) {
    record.tags = mockTagNamesFromIds(changes.tagIds);
  } else if (Array.isArray(changes.tags)) {
    record.tags = normalizeMockTagNames(changes.tags);
  }
  Object.entries(changes).forEach(([key, value]) => {
    if (!blocked.has(key) && value !== undefined && value !== null && key in record) {
      if (key === 'tags') return;
      (record as any)[key] = String(value);
    }
  });
  record.updatedAt = new Date().toISOString();
  record.lastConfirmedAt = record.updatedAt;
  return record;
}

export function deleteMockRecord(id: number) {
  const record = findMockRecord(id);
  if (!record) return null;
  record.isDeleted = true;
  record.updatedAt = new Date().toISOString();
  return record;
}

export function createMockInteraction(rawBody: Record<string, any>, createdBy = MOCK_SIM_USER) {
  resetDemoStoreIfOversized();
  const body = clipDemoInput(rawBody || {});
  const store = getStore();
  const record = findMockRecord(Number(body.recordId));
  if (!record || record.isDeleted) return null;
  const now = new Date().toISOString();
  const log: MockInteractionLog = {
    id: store.nextInteractionId++,
    recordId: record.id,
    date: String(body.date || ''),
    type: String(body.type || 'Visit'),
    content: String(body.content || ''),
    feedback: String(body.feedback || ''),
    createdBy,
    joined: String(body.joined || ''),
    createdAt: now,
    isDeleted: false,
  };
  store.interactions.push(log);
  record.latestInteractionDate = log.date;
  record.latestInteractionRecord = log.content;
  record.latestInteractionFeedback = log.feedback;
  record.totalInteractions = store.interactions.filter(item => item.recordId === record.id && !item.isDeleted).length;
  record.updatedAt = now;
  return log;
}

export function updateMockInteraction(rawBody: Record<string, any>) {
  const body = clipDemoInput(rawBody || {});
  const store = getStore();
  const log = store.interactions.find(item => item.id === Number(body.id));
  if (!log) return null;
  log.date = String(body.date || log.date);
  log.type = String(body.type || log.type);
  log.content = String(body.content || log.content);
  log.feedback = String(body.feedback || log.feedback);
  log.updatedAt = new Date().toISOString();
  const latest = listMockInteractions(log.recordId)[0];
  const record = findMockRecord(log.recordId);
  if (record && latest) {
    record.latestInteractionDate = latest.date;
    record.latestInteractionRecord = latest.content;
    record.latestInteractionFeedback = latest.feedback;
    record.updatedAt = new Date().toISOString();
  }
  return log;
}

export function deleteMockInteraction(id: number) {
  const log = getStore().interactions.find(item => item.id === id);
  if (!log || log.isDeleted) return null;
  const now = new Date().toISOString();
  log.isDeleted = true;
  log.deletedAt = now;

  const latest = listMockInteractions(log.recordId)[0];
  const record = findMockRecord(log.recordId);
  if (record) {
    record.latestInteractionDate = latest?.date || '';
    record.latestInteractionRecord = latest?.content || '';
    record.latestInteractionFeedback = latest?.feedback || '';
    record.totalInteractions = getStore().interactions.filter(item => item.recordId === record.id && !item.isDeleted).length;
    record.updatedAt = now;
  }

  return log;
}

function recordSnapshot(record: MockPrmRecord) {
  const { id, orgName, contactName, contactTitle, department, city, region, stakeholderType, adminLevel, targetCategoryList, priority, maintainer, filler, maintainerOrg, remark, contactInfo, isDeleted } = record;
  return { id, orgName, contactName, contactTitle, department, city, region, stakeholderType, adminLevel, targetCategoryList, priority, maintainer, filler, maintainerOrg, remark, contactInfo, isDeleted };
}

export function createMockUpdateRequest(recordId: number, rawChanges: Record<string, string>, rawReason = '') {
  resetDemoStoreIfOversized();
  const changes = clipDemoInput(rawChanges || {});
  const reason = clipDemoInput(rawReason);
  const store = getStore();
  const record = findMockRecord(recordId);
  if (!record || record.isDeleted) return null;
  const req: MockUpdateRequest = {
    id: store.nextRequestId++,
    recordId,
    region: record.region,
    localOffice: record.localOffice || 'Los Angeles Office',
    status: 'pending',
    reason,
    createdAt: new Date().toISOString(),
    approvedAt: null,
    decisionComment: '',
    requestedBy: { id: 2, displayName: MOCK_SIM_USER, region: record.region, localOffice: record.localOffice || 'Los Angeles Office' },
    approvedBy: null,
    changes,
    record: recordSnapshot(record),
  };
  store.updateRequests.unshift(req);
  return req;
}

export function createMockDeleteRequest(recordId: number, rawReason = '') {
  resetDemoStoreIfOversized();
  const reason = clipDemoInput(rawReason);
  const store = getStore();
  const record = findMockRecord(recordId);
  if (!record || record.isDeleted) return null;
  const req: MockDeleteRequest = {
    id: store.nextRequestId++,
    recordId,
    region: record.region,
    localOffice: record.localOffice || 'Los Angeles Office',
    status: 'pending',
    reason,
    createdAt: new Date().toISOString(),
    approvedAt: null,
    decisionComment: '',
    requestedBy: { id: 2, displayName: MOCK_SIM_USER, region: record.region, localOffice: record.localOffice || 'Los Angeles Office' },
    approvedBy: null,
    record: recordSnapshot(record),
  };
  store.deleteRequests.unshift(req);
  return req;
}

/** Demo approvals: the seeded requests live in the store with the ones made this session, so approving one edits the record. */
export function listMockApprovals(regionName: string) {
  const store = getStore();
  const inRegion = (item: { region: string }) => !regionName || item.region === regionName;
  const newestFirst = (a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt);
  return {
    updateRequests: store.updateRequests.filter(inRegion).sort(newestFirst),
    deleteRequests: store.deleteRequests.filter(inRegion).sort(newestFirst),
    transferRequests: store.transferRequests.filter(inRegion).sort(newestFirst),
  };
}

export function approveMockRequest(type: 'update' | 'delete', requestId: number, action: 'approve' | 'reject', decisionComment = '') {
  const store = getStore();
  const list = type === 'update' ? store.updateRequests : store.deleteRequests;
  const req = list.find(item => item.id === requestId);
  if (!req || req.status !== 'pending') return null;
  req.status = action === 'approve' ? 'approved' : 'rejected';
  req.approvedAt = new Date().toISOString();
  req.decisionComment = clipDemoInput(decisionComment);
  req.approvedBy = { id: 1, displayName: MOCK_REGION_ADMIN.displayName };
  if (action === 'approve') {
    if (type === 'update' && 'changes' in req) updateMockRecord(req.recordId, req.changes);
    if (type === 'delete') deleteMockRecord(req.recordId);
  }
  return req;
}
