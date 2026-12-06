export type TaskCenterApprovalStatus = 'pending' | 'approved' | 'rejected';
export type TaskCenterApprovalType = 'update' | 'delete' | 'transfer';
export type TaskCenterAnnouncementPriority = 'normal' | 'high' | 'urgent';

interface MockRequestedBy {
  id: string;
  displayName: string;
  region: string;
  localOffice: string;
}

interface MockApprovedBy {
  id: string;
  displayName: string;
}

interface MockRecord {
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

interface MockApprovalBase {
  id: number;
  region: string;
  status: TaskCenterApprovalStatus;
  reason: string;
  createdAt: string;
  approvedAt: string | null;
  decisionComment: string;
  requestedBy: MockRequestedBy;
  approvedBy: MockApprovedBy | null;
}

export interface TaskCenterMockUpdateRequest extends MockApprovalBase {
  recordId: number;
  localOffice: string;
  changes: Record<string, string>;
  record: MockRecord;
}

export interface TaskCenterMockDeleteRequest extends MockApprovalBase {
  recordId: number;
  localOffice: string;
  record: MockRecord;
}

export interface TaskCenterMockTransferRequest extends MockApprovalBase {
  transferredCount: number;
  fromUser: { id: number; displayName: string; localOffice: string; region: string };
  toUser: { id: number; displayName: string; localOffice: string; region: string };
}

export interface TaskCenterMockAnnouncement {
  id: number;
  title: string;
  content: string;
  priority: TaskCenterAnnouncementPriority;
  createdAt: string;
  expiresAt: string | null;
}

export interface TaskCenterMockMemberCandidate {
  id: string;
  displayName: string;
  localOffice: string;
  region: string;
}

const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

export function buildTaskCenterMockApprovals(regionName: string) {
  const region = regionName || 'California';

  return {
    updateRequests: [
      {
        id: 9001,
        recordId: 1006,
        region,
        localOffice: 'Los Angeles Office',
        status: 'pending' as const,
        reason: 'Add the latest feedback and update the owner.',
        createdAt: daysFromNow(-2),
        approvedAt: null,
        decisionComment: '',
        requestedBy: { id: 'EMP000002', displayName: 'James Carter', region, localOffice: 'Los Angeles Office' },
        approvedBy: null,
        changes: {
          maintainer: 'James Carter / Victor Lane',
          remark: 'Quarterly follow-up done; latest next steps need to be recorded.',
          priority: 'High Priority',
        },
        record: {
          id: 1006,
          orgName: 'Los Angeles County Department of Consumer Affairs',
          contactName: 'Amara Lopez',
          contactTitle: 'Section Chief',
          department: 'Consumer Protection Division',
          city: 'Los Angeles',
          region,
          stakeholderType: 'Government Agencies',
          adminLevel: 'County',
          targetCategoryList: 'Regulators',
          priority: 'Needs Improvement',
          maintainer: 'James Carter',
          filler: 'James Carter',
          maintainerOrg: 'California Region',
          remark: 'Recent complaint needs coordination; relationship needs work',
          contactInfo: 'Office landline',
          isDeleted: false,
        },
      },
      {
        id: 9002,
        recordId: 1009,
        region,
        localOffice: 'San Francisco Office',
        status: 'approved' as const,
        reason: 'Fill in the contact title and owner unit.',
        createdAt: daysFromNow(-6),
        approvedAt: daysFromNow(-6),
        decisionComment: 'Source is clear; approved.',
        requestedBy: { id: 'EMP000003', displayName: 'Emily Chen', region, localOffice: 'San Francisco Office' },
        approvedBy: { id: 'EMP000001', displayName: 'Priya Raman' },
        changes: {
          contactTitle: 'Head of Industry Development',
          maintainerOrg: 'San Francisco Office',
        },
        record: {
          id: 1009,
          orgName: 'City of Orlando Department of Industry & Technology',
          contactName: 'Gavin Tran',
          contactTitle: 'Division Chief',
          department: 'Industry Development Division',
          city: 'San Francisco',
          region,
          stakeholderType: 'Government Agencies',
          adminLevel: 'County',
          targetCategoryList: 'Regulators',
          priority: 'Keep in Touch',
          maintainer: 'Emily Chen',
          filler: 'Emily Chen',
          maintainerOrg: 'San Francisco Office',
          remark: '',
          contactInfo: 'Office direct line',
          isDeleted: false,
        },
      },
      {
        id: 9003,
        recordId: 1013,
        region,
        localOffice: 'San Diego Office',
        status: 'rejected' as const,
        reason: 'Standardize the contact notes format.',
        createdAt: daysFromNow(-8),
        approvedAt: daysFromNow(-8),
        decisionComment: 'Too vague; specify the fields and resubmit.',
        requestedBy: { id: 'EMP000004', displayName: 'Michael Rivera', region, localOffice: 'San Diego Office' },
        approvedBy: { id: 'EMP000001', displayName: 'Priya Raman' },
        changes: {
          remark: 'Visit notes to be added',
        },
        record: {
          id: 1013,
          orgName: 'San Diego County Department of Industry & Technology',
          contactName: 'Calvin Brooks',
          contactTitle: 'Deputy Director',
          department: 'Industry Development Section',
          city: 'San Diego',
          region,
          stakeholderType: 'Government Agencies',
          adminLevel: 'County',
          targetCategoryList: 'Regulators',
          priority: 'Needs Improvement',
          maintainer: 'Michael Rivera',
          filler: 'Michael Rivera',
          maintainerOrg: 'San Diego Office',
          remark: '',
          contactInfo: 'Office landline',
          isDeleted: false,
        },
      },
    ],
    deleteRequests: [
      {
        id: 9101,
        recordId: 1015,
        region,
        localOffice: 'San Diego Office',
        status: 'pending' as const,
        reason: 'This contact has left the role; the relationship is no longer valid.',
        createdAt: daysFromNow(-2),
        approvedAt: null,
        decisionComment: '',
        requestedBy: { id: 'EMP000004', displayName: 'Michael Rivera', region, localOffice: 'San Diego Office' },
        approvedBy: null,
        record: {
          id: 1015,
          orgName: 'San Diego Small Business Alliance',
          contactName: 'Rachel Nash',
          contactTitle: 'Executive Secretary',
          department: 'Secretariat',
          city: 'San Diego',
          region,
          stakeholderType: 'Associations & Experts',
          adminLevel: 'County',
          targetCategoryList: 'Industry associations',
          priority: 'Keep in Touch',
          maintainer: 'Michael Rivera',
          filler: 'Michael Rivera',
          maintainerOrg: 'San Diego Office',
          remark: '',
          contactInfo: 'Association main line',
          isDeleted: false,
        },
      },
      {
        id: 9102,
        recordId: 1011,
        region,
        localOffice: 'San Francisco Office',
        status: 'approved' as const,
        reason: 'Duplicate record; merged with another.',
        createdAt: daysFromNow(-9),
        approvedAt: daysFromNow(-9),
        decisionComment: 'Checked the primary record; deletion approved.',
        requestedBy: { id: 'EMP000003', displayName: 'Emily Chen', region, localOffice: 'San Francisco Office' },
        approvedBy: { id: 'EMP000001', displayName: 'Priya Raman' },
        record: {
          id: 1011,
          orgName: 'Florida Business Council',
          contactName: 'Hannah Moreno',
          contactTitle: 'Deputy Secretary General',
          department: 'Secretariat',
          city: 'San Francisco',
          region,
          stakeholderType: 'Associations & Experts',
          adminLevel: 'County',
          targetCategoryList: 'Industry associations',
          priority: 'Keep in Touch',
          maintainer: 'Emily Chen',
          filler: 'Emily Chen',
          maintainerOrg: 'San Francisco Office',
          remark: '',
          contactInfo: 'Mobile (same as phone)',
          isDeleted: true,
        },
      },
    ],
    transferRequests: [
      {
        id: 9201,
        region,
        status: 'pending' as const,
        reason: 'Role change: hand all relationships over to the successor.',
        createdAt: daysFromNow(-3),
        approvedAt: null,
        decisionComment: '',
        transferredCount: 0,
        requestedBy: { id: 'EMP000002', displayName: 'James Carter', region, localOffice: 'Los Angeles Office' },
        approvedBy: null,
        fromUser: { id: 'EMP000002', displayName: 'James Carter', localOffice: 'Los Angeles Office', region },
        toUser: { id: 'EMP000005', displayName: 'Victor Lane', localOffice: 'Los Angeles Office', region },
      },
      {
        id: 9202,
        region,
        status: 'approved' as const,
        reason: 'Scope change: a dedicated owner takes over.',
        createdAt: daysFromNow(-10),
        approvedAt: daysFromNow(-10),
        decisionComment: 'Checked both accounts and the record scope.',
        transferredCount: 4,
        requestedBy: { id: 'EMP000003', displayName: 'Emily Chen', region, localOffice: 'San Francisco Office' },
        approvedBy: { id: 'EMP000001', displayName: 'Priya Raman' },
        fromUser: { id: 'EMP000003', displayName: 'Emily Chen', localOffice: 'San Francisco Office', region },
        toUser: { id: 'EMP000006', displayName: 'Adam Fisher', localOffice: 'San Francisco Office', region },
      },
    ],
  };
}

export function buildTaskCenterMockAnnouncements(regionName: string): TaskCenterMockAnnouncement[] {
  const region = regionName || 'California';

  return [
    {
      id: 8001,
      title: 'Follow up with overdue key contacts',
      content: `Key contacts not reached in 60+ days are flagged as overdue.\n\nThis week: open the Overdue list, log a call or visit for each contact you own, and set a next step with a due date. If someone has moved on, send a transfer request instead of leaving the record to age.`,
      priority: 'urgent',
      createdAt: daysFromNow(-1),
      expiresAt: daysFromNow(10),
    },
    {
      id: 8005,
      title: `${region} quarterly review: Thursday 10:00`,
      content: 'Each office presents its three biggest target gaps and who will close them. Please update strength ratings before the session so the coverage numbers are current. Slides are not needed; the dashboard is the agenda.',
      priority: 'high',
      createdAt: daysFromNow(-2),
      expiresAt: daysFromNow(5),
    },
    {
      id: 8004,
      title: 'Close the gaps on your target list',
      content: 'A target counts as covered once someone holds a Working relationship or stronger. Each office should pick its biggest gaps and name who will reach out.',
      priority: 'high',
      createdAt: daysFromNow(-3),
      expiresAt: null,
    },
    {
      id: 8002,
      title: 'Writing reviewer comments',
      content: 'When rejecting a request, add a short comment so local members can fix and resubmit it. Good comments name the field and the fix, for example: "Title looks outdated, please confirm on the official site."',
      priority: 'normal',
      createdAt: daysFromNow(-4),
      expiresAt: null,
    },
    {
      id: 8006,
      title: 'New: AI Classify and strength filters',
      content: 'Relationships now has an AI Classify action for unclassified records and multi-select Type and Strength filters. The strength bar under the filters shows how the current list splits, and clicking a colour filters to it.',
      priority: 'normal',
      createdAt: daysFromNow(-6),
      expiresAt: null,
    },
    {
      id: 8003,
      title: 'Member access review',
      content: 'Region admins can review local accounts in the task center; suspend long-unused access first. Accounts with no sign-in for 90 days are listed at the top of Members.',
      priority: 'normal',
      createdAt: daysFromNow(-9),
      expiresAt: null,
    },
    {
      id: 8007,
      title: 'Year-end data check',
      content: 'Before the year closes, confirm contact title, city and organization for every Trusted or Advocate relationship. Use Confirm Update on the detail page once you have re-verified them.',
      priority: 'normal',
      createdAt: daysFromNow(-12),
      expiresAt: daysFromNow(24),
    },
  ];
}

export const taskCenterMockMemberCandidates: TaskCenterMockMemberCandidate[] = [
  { id: 'candidate-ca-1', displayName: 'James Carter',   localOffice: 'Los Angeles Office', region: 'California' },
  { id: 'candidate-ca-2', displayName: 'Emily Chen', localOffice: 'San Francisco Office', region: 'California' },
  { id: 'candidate-ca-3', displayName: 'Michael Rivera', localOffice: 'San Diego Office', region: 'California' },
  { id: 'candidate-ca-4', displayName: 'Victor Lane',   localOffice: 'Los Angeles Office', region: 'California' },
  { id: 'candidate-sz-1', displayName: 'Daniel Brooks',   localOffice: 'Houston Office', region: 'Texas' },
  { id: 'candidate-sz-2', displayName: 'Chloe Sanders',   localOffice: 'Dallas Office', region: 'Texas' },
  { id: 'candidate-jj-1', displayName: 'Sarah Thompson',   localOffice: 'Washington, DC Office', region: 'Mid-Atlantic' },
  { id: 'candidate-sd-1', displayName: 'Olivia Bennett', localOffice: 'Chicago Office', region: 'Illinois' },
];

/** Demo-only HQ extras: one scheduled and one draft announcement, so those tabs have something to show. */
export function buildTaskCenterMockUnpublished(): (TaskCenterMockAnnouncement & { status: 'scheduled' | 'draft'; scheduledAt: string | null })[] {
  return [
    { id: 8101, title: 'Q1 planning template is ready', content: 'Use the attached template for your Q1 plan. Due January 15.', priority: 'normal', createdAt: daysFromNow(-1), expiresAt: daysFromNow(40), status: 'scheduled', scheduledAt: daysFromNow(3) },
    { id: 8102, title: 'Holiday coverage: who is on call', content: 'Draft: list on-call contacts per region for Dec 24 – Jan 2.', priority: 'normal', createdAt: daysFromNow(-1), expiresAt: null, status: 'draft', scheduledAt: null },
  ] as any;
}
