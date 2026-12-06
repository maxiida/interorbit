import { findMockPerson, MOCK_PEOPLE, regionDirectorOf } from './people';
import { findDemoRegion } from './offices';
import { MOCK_RECORDS, type MockPrmRecord } from './records';
import { HELIX_RECORDS } from './helixRecords';
import { FIELD_LABELS } from '@/lib/constants';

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
  changes: Record<string, string | { label: string; old: string; new: string }>;
  record: MockRecord;
}

export interface TaskCenterMockDeleteRequest extends MockApprovalBase {
  recordId: number;
  localOffice: string;
  record: MockRecord;
}

export interface TaskCenterMockTransferRequest extends MockApprovalBase {
  transferredCount: number;
  fromUser: { id: string; displayName: string; localOffice: string; region: string };
  toUser: { id: string; displayName: string; localOffice: string; region: string };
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
// Requests land during the working day, not all at midnight
const submittedAt = (age: number, seq: number) => new Date(Date.now() - age * 86_400_000 - ((seq * 7919) % 480 + 60) * 60_000).toISOString();

// ── Demo approvals ────────────────────────────────────────────────────────────
// Every request is raised by a real member of the demo staff list, on a relationship that exists in the demo
// records, and is decided by that region's director (HQ: the HQ admin). IDs are unique across regions.

type Status = TaskCenterApprovalStatus;
type UpdateScenario = { kind: 'update'; region: string; by: string; contact: string; status: Status; age: number; reason: string; changes: Record<string, string>; comment?: string };
type DeleteScenario = { kind: 'delete'; region: string; by: string; contact: string; status: Status; age: number; reason: string; comment?: string };
type TransferScenario = { kind: 'transfer'; region: string; by: string; from: string; to: string; status: Status; age: number; reason: string; comment?: string };
type DirectEdit = { kind: 'direct-edit'; region: string; by: string; contact: string; age: number; changes: Record<string, string>; note: string };
type DirectDelete = { kind: 'direct-delete'; region: string; by: string; contact: string; age: number; note: string };
type Scenario = UpdateScenario | DeleteScenario | TransferScenario | DirectEdit | DirectDelete;

const U = (region: string, by: string, contact: string, status: Status, age: number, reason: string, changes: Record<string, string>, comment?: string): UpdateScenario =>
  ({ kind: 'update', region, by, contact, status, age, reason, changes, comment });
const D = (region: string, by: string, contact: string, status: Status, age: number, reason: string, comment?: string): DeleteScenario =>
  ({ kind: 'delete', region, by, contact, status, age, reason, comment });
const T = (region: string, by: string, from: string, to: string, status: Status, age: number, reason: string, comment?: string): TransferScenario =>
  ({ kind: 'transfer', region, by, from, to, status, age, reason, comment });

// Admins edit directly, without a request: these show in the Approvals Log as the editor's own change history.
const E = (region: string, by: string, contact: string, age: number, note: string, changes: Record<string, string>): DirectEdit =>
  ({ kind: 'direct-edit', region, by, contact, age, note, changes });
const X = (region: string, by: string, contact: string, age: number, note: string): DirectDelete =>
  ({ kind: 'direct-delete', region, by, contact, age, note });

const SCENARIOS: Scenario[] = [
  // California
  U('California', 'James Carter', 'Elena Lopez', 'pending', 0, 'Elena was promoted on Nov 18; the county press release confirms the new title.', { contactTitle: 'Deputy Director, Industry & Technology', titleLevel: 'Senior' }),
  U('California', 'Sofia Martinez', 'Rosa Delgado', 'pending', 1, 'Council District 9 moves to me with the community portfolio; James stays on as support.', { maintainer: 'Sofia Martinez' }),
  U('California', 'Emily Chen', 'Sarah Kim', 'pending', 2, 'Added the scheduler’s line after the Phase 2 permitting meeting so requests stop going through the main switchboard.', { contactInfo: '(916) 555-0142 (scheduler)' }),
  U('California', 'Michael Rivera', 'Luis Herrera', 'pending', 3, 'The design center lease decision is due in January; this needs monthly contact until then.', { priority: 'High Priority' }),
  U('California', 'Raj Patel', 'Lena Park', 'pending', 4, 'She is the assigned commissioner on the large-load tariff proceeding.', { department: 'Office of Commissioner Park', remark: 'Assigned commissioner, large-load tariff proceeding' }),
  U('California', 'Victor Lane', 'Marcus Mitchell', 'approved', 6, 'New title after the county OEM reorganization.', { contactTitle: 'Chief Deputy Director' }, 'Matches the county org chart.'),
  U('California', 'Adam Fisher', 'Olivia Grant', 'rejected', 7, 'She offered an editorial board slot for our CEO.', { priority: 'High Priority' }, 'One meeting isn’t enough to make this high priority. Log the next two touchpoints first.'),
  U('California', 'Sofia Martinez', 'Jordan Lee', 'approved', 12, 'Jordan asked us to use the newsroom desk line for anything on deadline.', { contactInfo: '(213) 555-0187 (newsroom desk)' }, 'Approved.'),
  U('California', 'Connor McAllister', 'Karen Chen', 'rejected', 15, 'She moved to the South Bay bureau.', { city: 'Chula Vista' }, 'The paper’s site still lists her in the downtown newsroom. Add a source and resubmit.'),
  D('California', 'Michael Rivera', 'Rachel Nguyen', 'pending', 1, 'Rachel left the Alliance in October; her successor already has a separate record.'),
  D('California', 'James Carter', 'Derek Park', 'pending', 2, 'The show was cancelled and Derek left the Herald; no forwarding contact.'),
  D('California', 'Emily Chen', 'Hannah Mitchell', 'approved', 9, 'Duplicate of the record Raj Patel created in September.', 'Checked the primary record; deletion approved.'),
  D('California', 'Victor Lane', 'Andre Wilson', 'rejected', 14, 'No contact in four months.', 'Being quiet isn’t a reason to delete. Hand it to DeShawn for the apprenticeship program instead.'),
  T('California', 'Carlos Mendoza', 'Victor Lane', 'Sofia Martinez', 'pending', 1, 'Victor moves to the Sacramento office in January; his Los Angeles relationships go to Sofia.'),
  T('California', 'Steven Okamoto', 'Jessica Alvarez', 'Melissa Duarte', 'pending', 3, 'Jessica is on parental leave January to April; Melissa covers her legislative staff contacts.'),
  T('California', 'Priya Raman', 'Adam Fisher', 'James Carter', 'approved', 20, 'The statewide media list is now run from the Los Angeles office.', 'Both confirmed; reporters were told about the change.'),
  T('California', 'Emily Chen', 'Emily Chen', 'Raj Patel', 'rejected', 11, 'Rebalance the Bay Area workload.', 'Raj already carries the CPUC docket. Move the working-level contacts only and keep the commissioners with you.'),

  // Texas
  U('Texas', 'Courtney Hollis', 'Holly Murphy', 'pending', 1, 'Promoted after the county reorganization in November.', { contactTitle: 'Director, Economic Development', titleLevel: 'Senior' }),
  U('Texas', 'Chloe Sanders', 'Rep. Carl Whitman', 'pending', 2, 'Named vice chair of Higher Education for the 2027 session.', { contactTitle: 'State Representative; Vice Chair, Higher Education Committee' }),
  U('Texas', 'Luis Garza', 'Theo Dawson', 'rejected', 9, 'He moved to the energy desk.', { department: 'Energy Desk' }, 'His byline this week is still on the city budget. Check again after the holidays.'),
  D('Texas', 'Bryan Caldwell', 'Ryan Ortega', 'pending', 4, 'The podcast ended in September; nothing left to track.'),
  T('Texas', 'Daniel Brooks', 'Deborah Klein', 'Tiffany Moore', 'approved', 25, 'Deborah left the company on October 31; her Dallas relationships need an owner.', 'Approved. Tiffany, please introduce yourself to each contact this month.'),

  // New York
  U('New York', 'Samantha Weiss', 'Sofia Kim', 'pending', 0, 'Sofia was named technology editor last week.', { contactTitle: 'Technology Editor' }),
  U('New York', 'Keisha Robinson', 'Jonah Jordan', 'approved', 5, 'Direct line from his new business card.', { contactInfo: '(212) 555-0164 (direct)' }, 'Approved.'),
  D('New York', 'Keisha Robinson', 'Brianna Kim', 'approved', 11, 'Duplicate: the Albany office added her under the same organization.', 'Merged notes into the Albany record first.'),
  T('New York', 'Ryan Mitchell', 'Ryan Mitchell', 'Christopher Lamb', 'pending', 2, 'State-level contacts move to the new Albany office.'),

  // Florida
  U('Florida', 'Nathan Price', 'Wesley Walsh', 'pending', 1, 'Promoted when the department merged with economic development.', { contactTitle: 'Deputy Director', titleLevel: 'Senior' }),
  U('Florida', 'Brittany Coleman', 'Grace Bennett', 'pending', 3, 'She moves to the statehouse beat for the 2027 session.', { department: 'Tallahassee Bureau', city: 'Tallahassee' }),
  D('Florida', 'Derek Lawson', 'Alicia Lambert', 'rejected', 10, 'Her term as chair ended.', 'She stays on the board. Update the title instead of deleting.'),
  T('Florida', 'Maria Lopez', 'Nathan Price', 'Derek Lawson', 'pending', 5, 'Nathan joins the Tallahassee team for session (January to March); Derek covers Orlando.'),

  // Illinois
  U('Illinois', 'Kevin Doyle', 'Blake Harper', 'pending', 2, 'He asked us to text rather than call.', { contactInfo: 'Text (312) 555-0129' }),
  D('Illinois', 'Aisha Johnson', 'Gavin Zimmerman', 'approved', 18, 'Left the Business Council for a private-sector role.', 'Approved.'),
  T('Illinois', 'Olivia Bennett', 'Olivia Bennett', 'Kevin Doyle', 'pending', 1, 'Day-to-day Cook County contacts move to the office lead; I stay on as sponsor.'),

  // Pennsylvania
  U('Pennsylvania', 'Tyler Morgan', 'Farah Hayes', 'pending', 1, 'New title after the city’s commerce reorganization.', { contactTitle: 'Deputy Commerce Director' }),
  U('Pennsylvania', 'Danielle Ferraro', 'Tara Bennett', 'rejected', 6, 'She is writing a series on data center power use.', { priority: 'High Priority' }, 'Agree it matters, but keep it at Keep in Touch until we have a briefing scheduled.'),
  T('Pennsylvania', 'Thomas Kearney', 'Gary Lutz', 'Joseph Kraus', 'approved', 30, 'Gary retired on September 30.', 'Approved.'),

  // New Jersey
  U('New Jersey', 'Luis Santiago', 'Sam Keller', 'pending', 2, 'The Council moved him to policy.', { department: 'Policy & Public Affairs' }),
  U('New Jersey', 'Tanisha Brown', 'Sofia Mitchell', 'approved', 8, 'Updated after the November site visit.', { contactInfo: '(973) 555-0153 (office)' }, 'Approved.'),
  D('New Jersey', 'Hannah Reed', 'Elena Nguyen', 'pending', 4, 'The Ledger ended its print edition and Elena was laid off; no new outlet yet.'),

  // Washington
  T('Washington', 'Jennifer Takahashi', 'Justin Bell', 'Andrew Kim', 'pending', 0, 'Justin left in November; his Seattle relationships need an owner before year-end.'),
  U('Washington', 'Rachel Svensson', 'Aaron Ramirez', 'pending', 1, 'He now hosts the morning business segment.', { contactTitle: 'Host, Morning Business Report' }),
  D('Washington', 'Daniel Yoon', 'Hannah Sullivan', 'rejected', 6, 'Duplicate record.', 'Not a duplicate: the other Hannah Sullivan is at the Seattle Chamber.'),

  // New England
  U('New England', 'Alexandra Reyes', 'Brianna Hayes', 'pending', 1, 'Moved up after the county reorganization.', { contactTitle: 'Deputy Director', titleLevel: 'Senior' }),
  U('New England', 'Grace Howard', 'Tara Delgado', 'pending', 3, 'She is running a five-part series on the defense supply chain.', { priority: 'High Priority' }),
  U('New England', 'Meredith Cabot', 'Paul Collins', 'rejected', 20, 'He works from the Cambridge studio now.', { city: 'Cambridge' }, 'The station still lists him at the Boston studio. Keep Boston.'),
  D('New England', 'Nicholas Petrillo', 'Farah Foster', 'approved', 13, 'Left the Council; her successor is added as a new record.', 'Approved.'),
  T('New England', 'Patrick Donnelly', 'Alexandra Reyes', 'Omar Haddad', 'pending', 5, 'University contacts consolidate under Omar; Alexandra keeps the county work.'),

  // Mid-Atlantic
  U('Mid-Atlantic', 'Charles Pemberton', 'Tom Reilly', 'pending', 0, 'Named staff director for the new Congress.', { contactTitle: 'Staff Director, Senate Commerce Committee' }),
  U('Mid-Atlantic', 'Danielle Okoro', 'Nathan Grant', 'pending', 2, 'He moved to the standards coordination office.', { department: 'Office of Standards Coordination' }),
  U('Mid-Atlantic', 'Rachel Cooper', 'Carla Delgado', 'approved', 10, 'New direct line after the office move.', { contactInfo: '(410) 555-0171 (direct)' }, 'Approved.'),
  D('Mid-Atlantic', 'Darnell Jenkins', 'Sofia Quintero', 'pending', 6, 'She left journalism for the Port of Baltimore; we’ll add her again if we work with the Port.'),
  T('Mid-Atlantic', 'Sarah Thompson', 'Sarah Thompson', 'Charles Pemberton', 'pending', 4, 'Hill staff relationships move to the federal policy lead.'),

  // Southeast
  U('Southeast', 'Megan Ross', 'Grace Zimmerman', 'pending', 1, 'Now senior correspondent covering the General Assembly.', { contactTitle: 'Senior Correspondent, Statehouse' }),
  U('Southeast', 'Savannah Pruitt', 'Riley Norris', 'rejected', 4, 'Important for the Georgia tax credit push.', { priority: 'High Priority' }, 'Use the target list for the tax credit push instead of changing priority.'),
  D('Southeast', 'Corey Battle', 'Wesley Foster', 'approved', 15, 'Same department as Priya Chen’s record; Wesley left in the spring.', 'Approved.'),
  T('Southeast', 'Denise Washington', 'Eric Hughes', 'Terrell Jackson', 'pending', 2, 'Atlanta contacts move to the Atlanta office now that Terrell is on board.'),

  // Great Lakes
  U('Great Lakes', 'Drew Hoffman', 'Karen Holt', 'pending', 0, 'The generator permit hearing is set for January 14.', { remark: 'Permit hearing for the New Albany backup generators on Jan 14' }),
  U('Great Lakes', 'Kevin O’Neil', 'Dana Patel', 'pending', 2, 'Promoted after the county budget passed.', { contactTitle: 'Director', titleLevel: 'Senior' }),
  U('Great Lakes', 'Jasmine Holloway', 'Dr. Wei Zhang', 'approved', 12, 'Assistant’s line for scheduling.', { contactInfo: '(614) 555-0118 (assistant)' }, 'Approved.'),
  D('Great Lakes', 'Laura Simmons', 'Willa Santos', 'rejected', 8, 'Hasn’t replied to the last three emails.', 'Try the Council’s main line first; she is still listed as executive secretary.'),
  T('Great Lakes', 'Mark Kowalczyk', 'Laura Simmons', 'Kevin O’Neil', 'pending', 3, 'Laura joins the HQ media team in January.'),

  // Central Plains
  U('Central Plains', 'Darius Freeman', 'Rachel Turner', 'pending', 1, 'Moved up when the department head retired.', { contactTitle: 'Department Director', titleLevel: 'Senior' }),
  D('Central Plains', 'Natalie Gray', 'Derek Walsh', 'pending', 3, 'The station cut its business desk; Derek is freelancing.'),
  T('Central Plains', 'Brent Halvorsen', 'Hailey Dawson', 'Darius Freeman', 'approved', 16, 'Hailey moves to event operations.', 'Approved.'),

  // Mountain West
  U('Mountain West', 'Molly Schroeder', 'Ana Morales', 'pending', 0, 'She testifies on the post-2026 Colorado River guidelines in January.', { priority: 'High Priority' }),
  U('Mountain West', 'Kevin Walsh', 'Nora Garcia', 'pending', 2, 'Took over the economic development section.', { contactTitle: 'Director, Economic Development' }),
  D('Mountain West', 'Isaac Trujillo', 'Derek Sullivan', 'rejected', 7, 'He left the Business Council.', 'He moved to the Denver Chamber. Update the organization instead.'),
  T('Mountain West', 'Lisa Montoya', 'Kevin Walsh', 'Isaac Trujillo', 'pending', 5, 'Kevin is on leave until February 15; Isaac covers his contacts.'),

  // Oregon
  U('Oregon', 'Amy Nakashima', 'Wesley Chen', 'pending', 1, 'New title after the county reorganization.', { contactTitle: 'Deputy Director' }),
  D('Oregon', 'Ben Hartley', 'Grace Delgado', 'approved', 9, 'Left the paper for a university communications job.', 'Approved.'),
  T('Oregon', 'Erik Lindgren', 'Gregory Hayes', 'Mason Kline', 'pending', 2, 'Gregory works from Salem for the 2027 long session.'),

  // HQ
  U('HQ', 'Benjamin Ortiz', 'Rep. Laura Chen', 'pending', 1, 'New subcommittee assignment for the next Congress.', { contactTitle: 'Ranking Member, Subcommittee on Innovation, Data & Commerce' }),
  U('HQ', 'Rebecca Lindqvist', 'James Patel', 'pending', 2, 'His office now handles license enforcement too.', { department: 'Office of Export Enforcement & Licensing' }),
  U('HQ', 'Monica Feldman', 'Tom Becker', 'approved', 6, 'Promoted to head of technology equities.', { contactTitle: 'Head of Technology Equities' }, 'Approved.'),
  D('HQ', 'Ashley Nguyen', 'Mark Ellis', 'rejected', 10, 'He left Bloomberg.', 'He moved to another wire service. Update the organization instead.'),
  T('HQ', 'Marcus Hale', 'Marcus Hale', 'Samuel Okafor', 'pending', 4, 'Think tank and law firm contacts move to Samuel.'),

  // ── Direct edits (Approvals → Log) ──
  E('California', 'Priya Raman', 'Ben Avery', 1, 'Updated after the R&D tax credit coalition call.', { priority: 'High Priority', remark: 'Co-signing the R&D tax credit letter; wants a CEO meeting before the January session' }),
  E('California', 'Priya Raman', 'Mayor Matt Ramos', 4, 'Scheduler changed.', { contactInfo: '(408) 555-0161 (scheduler, Office of the Mayor)' }),
  E('California', 'Carlos Mendoza', 'Teresa Nguyen', 2, 'Camp dates confirmed.', { remark: 'STEM summer camp confirmed for July 14–25 at Roosevelt High; 60 students' }),
  E('California', 'Carlos Mendoza', 'Mike Dalton', 9, 'Capacity study timing.', { department: 'Grid Planning & Interconnection', remark: 'Load study for the Vernon site due end of February' }),
  E('California', 'Priya Raman', 'Dr. Sofia Marin', 13, 'Title corrected from the UCSD directory.', { contactTitle: 'Dean, Jacobs School of Engineering' }),
  E('California', 'Carlos Mendoza', 'Laura Ramirez', 21, 'Council restructured its staff.', { contactTitle: 'Executive Director' }),
  X('California', 'Priya Raman', 'Hannah Park', 17, 'The Ledger closed its Los Angeles desk; Hannah left journalism.'),
  E('Texas', 'Daniel Brooks', 'Elena Ruiz', 2, 'Incentive vote moved.', { remark: 'City council vote on the Taylor abatement moved to January 9' }),
  E('Texas', 'Daniel Brooks', 'Julia Lopez', 8, 'Promoted at the Business Council.', { contactTitle: 'Senior Vice President' }),
  E('New York', 'Ryan Mitchell', 'Jonah Jordan', 3, 'Follow-up from the borough tour.', { remark: 'Asked for workforce numbers for the Brooklyn Navy Yard proposal' }),
  E('New York', 'Ryan Mitchell', 'Mark Ellis', 15, 'Moved desks.', { department: 'Technology & Trade Desk' }),
  E('Florida', 'Maria Lopez', 'Alicia Lambert', 2, 'Board role after her term as chair.', { contactTitle: 'Past Chair, Board of Directors' }),
  E('Florida', 'Maria Lopez', 'Grace Bennett', 11, 'Prefers email.', { contactInfo: 'Email via the Ledger newsroom' }),
  E('Illinois', 'Olivia Bennett', 'Hannah Whitlock', 4, 'Promoted in the county reorganization.', { contactTitle: 'Deputy Director', titleLevel: 'Senior' }),
  E('Illinois', 'Olivia Bennett', 'Blake Harper', 19, 'Topic focus.', { remark: 'Covering the Illinois quantum park and data center tax breaks' }),
  E('Pennsylvania', 'Thomas Kearney', 'Nora Jensen', 3, 'New contact route.', { contactInfo: '(215) 555-0146 (chief of staff)' }),
  E('Pennsylvania', 'Thomas Kearney', 'Tara Bennett', 12, 'Series scheduled.', { remark: 'Data center power series runs in February; briefing booked for January 22' }),
  E('New Jersey', 'Anthony Russo', 'Sam Keller', 5, 'Corrected the city.', { city: 'Trenton' }),
  E('New Jersey', 'Anthony Russo', 'Sofia Mitchell', 16, 'Port logistics working group.', { remark: 'Chairs the county port logistics working group from January' }),
  E('Washington', 'Jennifer Takahashi', 'Marcus Park', 1, 'Owner change while Justin’s transfer is pending.', { maintainer: 'Andrew Kim' }),
  E('Washington', 'Jennifer Takahashi', 'Sanjay Mehta', 10, 'Joint roadmap update.', { remark: 'Joint data center roadmap review moved to the Q1 executive summit' }),
  E('New England', 'Patrick Donnelly', 'Rachel Foster', 3, 'New title.', { contactTitle: 'Executive Vice President' }),
  E('New England', 'Patrick Donnelly', 'Hector Moreno', 14, 'Budget hearing.', { remark: 'Presents the county innovation budget on February 3; offered to brief us beforehand' }),
  E('Mid-Atlantic', 'Sarah Thompson', 'Julia Jensen', 2, 'Event follow-up.', { priority: 'High Priority', remark: 'Hosting our CEO at the DC Business Council breakfast in March' }),
  E('Mid-Atlantic', 'Sarah Thompson', 'Tara Garcia', 7, 'Beat change.', { department: 'Congress Desk' }),
  E('Mid-Atlantic', 'Sarah Thompson', 'Karen Foster', 20, 'New direct line.', { contactInfo: '(410) 555-0177 (direct)' }),
  E('Southeast', 'Denise Washington', 'Andre Lin', 3, 'Moved to the business desk.', { contactTitle: 'Business Editor' }),
  E('Southeast', 'Denise Washington', 'Priya Chen', 9, 'Site visit planned.', { remark: 'Touring the Charlotte design center on January 16 with two commissioners' }),
  E('Great Lakes', 'Mark Kowalczyk', 'Laura Turner', 1, 'JobsOhio liaison.', { remark: 'Now the county liaison to JobsOhio for the New Albany expansion' }),
  E('Great Lakes', 'Mark Kowalczyk', 'Felix Flores', 6, 'Promoted.', { contactTitle: 'Senior Vice President, Policy' }),
  X('Great Lakes', 'Mark Kowalczyk', 'Paul Warren', 18, 'Retired from Michigan Public Radio in November.'),
  E('Central Plains', 'Brent Halvorsen', 'Laura Bennett', 4, 'Based in Jefferson City for session.', { city: 'Jefferson City', remark: 'In Jefferson City January to May for the legislative session' }),
  E('Mountain West', 'Lisa Montoya', 'Ana Morales', 3, 'Hearing date confirmed.', { remark: 'Testifies to the Colorado Water Conservation Board on January 21' }),
  X('Mountain West', 'Lisa Montoya', 'Ramon Nash', 25, 'Station consolidated its newsroom; Ramon’s role ended.'),
  E('Oregon', 'Erik Lindgren', 'Priya Foster', 5, 'New title.', { contactTitle: 'Director of Policy' }),
  E('Oregon', 'Erik Lindgren', 'Grace Delgado', 30, 'Contact preference.', { contactInfo: 'Email only' }),
  E('HQ', 'Jason Ward', 'Hon. Diane Wexler', 2, 'Dinner rescheduled.', { remark: 'Advisory dinner moved to February 11 in Washington' }),
  E('HQ', 'Marcus Hale', 'Claire Donovan', 5, 'License strategy update.', { remark: 'Reviewing the revised license application before the January filing' }),
  E('HQ', 'Grace Liu', 'Alicia Romero', 7, 'Promoted at Morgan Stanley.', { contactTitle: 'Head of Semiconductor Research' }),
  E('HQ', 'Marcus Hale', 'Kenji Watanabe', 12, 'Embassy rotation.', { remark: 'Rotates back to Tokyo in July; ask for an introduction to his successor' }),
  E('HQ', 'Jason Ward', 'Dr. Ethan Cole', 20, 'Panel follow-up.', { priority: 'High Priority' }),
];

const ALL_RECORDS = () => [...MOCK_RECORDS, ...HELIX_RECORDS];

function snapshot(record: MockPrmRecord): MockRecord {
  return {
    id: record.id, orgName: record.orgName, contactName: record.contactName, contactTitle: record.contactTitle,
    department: record.department, city: record.city, region: record.region, stakeholderType: record.stakeholderType,
    adminLevel: record.adminLevel, targetCategoryList: record.targetCategoryList, priority: record.priority,
    maintainer: record.maintainer, filler: record.filler, maintainerOrg: record.maintainerOrg, remark: record.remark,
    contactInfo: record.contactInfo, isDeleted: false,
  };
}

const personRef = (name: string) => {
  const p = findMockPerson(name);
  return p ? { id: p.id, displayName: p.displayName, region: p.region || 'HQ', localOffice: p.localOffice } : null;
};

const approverFor = (region: string) => {
  const p = region === 'HQ' ? findMockPerson('Jason Ward') : regionDirectorOf(region);
  return p ? { id: p.id, displayName: p.displayName } : null;
};

let built: ReturnType<typeof buildAll> | null = null;

function buildAll() {
  const records = ALL_RECORDS();
  const byContact = new Map(records.map((r) => [r.contactName, r]));
  const updateRequests: TaskCenterMockUpdateRequest[] = [];
  const deleteRequests: TaskCenterMockDeleteRequest[] = [];
  const transferRequests: Array<TaskCenterMockTransferRequest & { isDemo: true }> = [];

  SCENARIOS.forEach((s, seq) => {
    const requestedBy = personRef(s.by);
    if (!requestedBy) return;
    const status: Status = 'status' in s ? s.status : 'approved';
    const decided = status !== 'pending';
    const base = {
      region: s.region,
      status,
      reason: 'reason' in s ? s.reason : '',
      createdAt: submittedAt(s.age, seq),
      approvedAt: decided ? submittedAt(Math.max(0, s.age - 1 - (seq % 2)), seq + 3) : null,
      decisionComment: ('comment' in s && s.comment) || '',
      requestedBy,
      approvedBy: decided ? approverFor(s.region) : null,
    };
    if (s.kind === 'transfer') {
      const from = findMockPerson(s.from);
      const to = findMockPerson(s.to);
      if (!from || !to) return;
      const owned = records.filter((r) => r.maintainer.split(',').map((x) => x.trim()).includes(from.displayName)).length;
      transferRequests.push({
        ...base,
        id: 9700 + transferRequests.length + 1,
        transferredCount: s.status === 'approved' ? Math.max(owned, 3 + (seq % 6)) : 0,
        fromUser: { id: from.id, displayName: from.displayName, localOffice: from.localOffice || 'HQ', region: from.region || 'HQ' },
        toUser: { id: to.id, displayName: to.displayName, localOffice: to.localOffice || 'HQ', region: to.region || 'HQ' },
        isDemo: true,
      });
      return;
    }
    const record = byContact.get(s.contact);
    if (!record) return;
    if (s.kind === 'direct-edit' || s.kind === 'direct-delete') {
      const at = submittedAt(s.age, seq);
      const editor = { id: requestedBy.id, displayName: requestedBy.displayName };
      const entry = {
        ...base, status: 'approved' as const, createdAt: at, approvedAt: at, approvedBy: editor, decisionComment: s.note,
        reason: s.kind === 'direct-edit' ? 'Admin direct edit' : 'Admin direct delete',
        recordId: record.id, localOffice: record.localOffice || requestedBy.localOffice || 'HQ', record: snapshot(record),
      };
      if (s.kind === 'direct-edit') {
        // Rich entries keep the value before the edit, since the record now holds the new one
        const changes = Object.fromEntries(Object.entries(s.changes).map(([key, value]) => [key, { label: FIELD_LABELS[key] || key, old: String((record as unknown as Record<string, unknown>)[key] ?? ''), new: value }]));
        updateRequests.push({ ...entry, id: 9000 + updateRequests.length + 1, changes });
      } else {
        deleteRequests.push({ ...entry, id: 9400 + deleteRequests.length + 1, record: { ...entry.record, isDeleted: true } });
      }
      return;
    }
    const common = { ...base, recordId: record.id, localOffice: record.localOffice || requestedBy.localOffice || 'HQ', record: snapshot(record) };
    if (s.kind === 'update') updateRequests.push({ ...common, id: 9000 + updateRequests.length + 1, changes: s.changes });
    else deleteRequests.push({ ...common, id: 9400 + deleteRequests.length + 1, record: { ...common.record, isDeleted: s.status === 'approved' } });
  });

  return { updateRequests, deleteRequests, transferRequests };
}

/** Demo approvals for one region, or every region (and HQ) when regionName is empty. */
export function buildTaskCenterMockApprovals(regionName: string) {
  built = built ?? buildAll();
  const inScope = (item: { region: string }) => !regionName || item.region === regionName;
  return {
    updateRequests: built.updateRequests.filter(inScope),
    deleteRequests: built.deleteRequests.filter(inScope),
    transferRequests: built.transferRequests.filter(inScope),
  };
}

/** Newest pending requests (all regions, or one), for the dashboards. */
export function buildMockPendingApprovalSummary(limit = 5, region = '') {
  const all = buildTaskCenterMockApprovals(region);
  const items = [
    ...all.updateRequests.map((r) => ({ id: r.id, type: 'update' as const, title: `Update ${r.record.contactName} (${r.record.orgName})`, submittedBy: r.requestedBy.displayName, region: r.region, createdAt: r.createdAt, status: r.status })),
    ...all.deleteRequests.map((r) => ({ id: r.id, type: 'delete' as const, title: `Delete ${r.record.contactName} (${r.record.orgName})`, submittedBy: r.requestedBy.displayName, region: r.region, createdAt: r.createdAt, status: r.status })),
    ...all.transferRequests.map((r) => ({ id: r.id, type: 'transfer' as const, title: `Transfer ${r.fromUser.displayName}’s relationships to ${r.toUser.displayName}`, submittedBy: r.requestedBy.displayName, region: r.region, createdAt: r.createdAt, status: r.status })),
  ];
  return items
    .filter((i) => i.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
    .map(({ createdAt, status: _status, ...rest }) => ({ ...rest, daysAgo: Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 86_400_000)) }));
}

export function buildTaskCenterMockAnnouncements(regionName: string): TaskCenterMockAnnouncement[] {
  // HQ (or no region) sees the company-wide version of each memo; a region sees its own names and hub.
  const allRegions = !regionName || regionName === 'HQ';
  const region = allRegions ? '' : regionName;
  const director = (region && regionDirectorOf(region)?.displayName) || '';
  const hub = (region && findDemoRegion(region)?.hub) || '';

  return [
    {
      id: 8001,
      title: 'Follow up with overdue key contacts before year-end',
      content: `Team,

As of this morning, 214 key contacts across the company have gone more than 60 days without a logged interaction. That is up from 168 at the start of the quarter, and almost half of them are Trusted or Advocate relationships, the ones we can least afford to let go quiet heading into the January legislative sessions.

What we need from each owner by Friday, December 18:
• Open Relationships, filter to Overdue, and work through every contact you own.
• Log a call, meeting or site visit for each one. A short check-in counts; a holiday card does not.
• Set a next step with a due date so the contact doesn’t fall back onto the list in February.
• If the person has left their role, update the record or submit a transfer request. Please don’t leave it to age.

Region admins: the overdue count for your region is on the dashboard under Key contacts. ${director || 'Regional directors'}, please review the list with your office leads in this week’s staff meeting and flag anything that needs HQ help, such as an executive call or an introduction.

We will re-run the numbers on December 21 and share the results by region in the quarterly review.

Thanks,
Jason Ward
Director of Public Affairs`,
      priority: 'urgent',
      createdAt: daysFromNow(-1),
      expiresAt: daysFromNow(10),
    },
    {
      id: 8005,
      title: region ? `${region} quarterly review: Thursday 10:00–11:30` : 'Q4 regional reviews: Thursday 10:00–11:30 local time',
      content: `${region ? `The ${region} Q4 relationship review is this Thursday from 10:00 to 11:30 local time, in person at the ${hub || 'regional hub'}` : 'Every region holds its Q4 relationship review this Thursday from 10:00 to 11:30 local time, in person at the regional hub'}, with video for the other offices.${region ? '' : ' HQ will join each review by video.'}

Agenda
1. Coverage against the target list: where we gained, where we slipped (10 min, ${director || 'regional director'})
2. Office round: each office lead presents its three biggest target gaps and who will close them (45 min)
3. Approvals backlog and data quality: pending edits, transfers and records missing a Level (15 min)
4. January session prep: who owns which committee chairs and agency heads (20 min)

Before the meeting
• Update relationship strength for every contact you met this quarter, so the coverage numbers are current.
• Clear or comment on anything waiting for you in Approvals.
• Office leads: bring names, not slides. The dashboard is the agenda.

If you can’t attend, send your office’s three gaps to ${director || 'your regional director'} by Wednesday noon.`,
      priority: 'high',
      createdAt: daysFromNow(-2),
      expiresAt: daysFromNow(5),
    },
    {
      id: 8004,
      title: 'Close the gaps on your target list',
      content: `Each region now has a target list for 2027: the regulators, utilities, legislators, media and community partners we must be able to reach on short notice. A target counts as covered once someone on our team holds a Working relationship or stronger.

Where we stand
• Company-wide coverage is 64%, against a year-end goal of 75%.
• The largest gaps are utility commissioners, county economic development directors and statehouse reporters.
• Six regions are below 60%; each regional director has their list.

What to do
• Each office picks its five most important uncovered targets and names an owner for each one.
• Use warm introductions wherever possible: partners, associations and our own executives. Check a contact’s Connections tab to see who already knows them.
• Log the first meeting as soon as it happens so the coverage number moves.

HQ can help with executive outreach for Exec-level targets. Request it through ${director || "your regional director"}, with the target, the reason and the timing.`,
      priority: 'high',
      createdAt: daysFromNow(-3),
      expiresAt: null,
    },
    {
      id: 8002,
      title: 'How to write reviewer comments',
      content: `Region admins and office leads review a lot of edit, deletion and transfer requests. When a request is rejected without a comment, the person who sent it has to guess what was wrong, and the same request usually comes back unchanged.

When you reject a request, please:
• Name the field and the problem. For example: “The title looks outdated; the county site lists her as Deputy Director.”
• Say what would make it approvable: a source, a different owner or a narrower change.
• Keep it short and specific. One or two sentences is enough.

When you approve something unusual, such as a transfer of more than ten relationships or a deletion of a Trusted contact, add a one-line note on why. It helps the next reviewer and keeps the audit trail useful.

The Approvals page now shows your decisions and your direct edits under Log, so you can check your own history at any time.`,
      priority: 'normal',
      createdAt: daysFromNow(-4),
      expiresAt: null,
    },
    {
      id: 8006,
      title: 'New: AI Classify and strength filters',
      content: `Two changes to Relationships went live this week.

AI Classify
Records without a Type or Level can now be classified in bulk. Select the records, choose AI Classify, and review the suggestions before saving. Nothing is changed until you confirm. Suggestions use the organization, title and notes on the record; records with too little information are left for you to fill in.

Strength filters
The Type and Strength filters now allow several values at once. The bar under the filters shows how the current list splits by relationship strength, and clicking a colour filters to it. This is the quickest way to find, say, every Met-level utility contact in your region.

A short walkthrough is on the team drive under Public Affairs › Training. Questions and bug reports go to Arjun Mehta at HQ.`,
      priority: 'normal',
      createdAt: daysFromNow(-6),
      expiresAt: null,
    },
    {
      id: 8003,
      title: 'Quarterly member access review',
      content: `Once a quarter we check who can sign in to Interorbit and what they can see. Accounts belong to people, not seats, and access that outlives a role change is a risk.

Region admins, by December 31:
• Open Members › Accounts and review every account in your region.
• Suspend anyone who has left or changed roles. Their relationships stay in place and can be transferred.
• Accounts with no sign-in for 90 days are listed first. Confirm with the office lead whether they still need access.
• Each office can have up to three local accounts. If an office needs more, raise it with HQ rather than sharing a login.

When someone leaves, submit a transfer request for their relationships on their last day, not after. Three regions still have records owned by people who left in the autumn.

Reply to this announcement if you have questions about a specific account.`,
      priority: 'normal',
      createdAt: daysFromNow(-9),
      expiresAt: null,
    },
    {
      id: 8007,
      title: 'Year-end data check for Trusted and Advocate relationships',
      content: `Before the year closes, every Trusted or Advocate relationship needs a fresh check. These are the records executives read before a meeting, and an outdated title or organization is the error they notice first.

For each Trusted or Advocate contact you own, confirm:
• Title and organization, checked against the organization’s own website or a recent press release.
• City and the best way to reach them: office line, scheduler or assistant.
• Relationship strength and stance, reflecting the last two interactions.
• A next step for Q1 if one makes sense.

Once you have checked a record, use Confirm Update on its detail page. The record then shows as confirmed for this year.

Deadline: Thursday, December 31. Records not confirmed by then appear in the January data-quality report for your region.`,
      priority: 'normal',
      createdAt: daysFromNow(-12),
      expiresAt: daysFromNow(24),
    },
  ];
}

export const taskCenterMockMemberCandidates: TaskCenterMockMemberCandidate[] = MOCK_PEOPLE
  .filter((p) => p.role === 'LOCAL' && p.isActive)
  .map((p) => ({ id: p.id, displayName: p.displayName, localOffice: p.localOffice, region: p.region }));

/** Demo-only HQ extras: one scheduled and one draft announcement, so those tabs have something to show. */
export function buildTaskCenterMockUnpublished(): (TaskCenterMockAnnouncement & { status: 'scheduled' | 'draft'; scheduledAt: string | null })[] {
  return [
    {
      id: 8101,
      title: 'Q1 2027 relationship plans: template and timeline',
      content: `The Q1 planning template is now on the team drive under Public Affairs › Planning › 2027.

Each office submits one plan, and each region rolls them up. The template has four parts:
1. The legislative and regulatory calendar for your states in Q1
2. Your top ten target relationships for the quarter, with owners
3. Events and site visits you plan to host or attend
4. Where you need HQ: executive time, budget or policy positions

Timeline
• January 8: office plans to regional directors
• January 15: regional plans to HQ
• January 22: HQ review with each regional director (30 minutes each)

Keep plans to two pages. The relationship data already lives in Interorbit, so link to records rather than copying them into the document.`,
      priority: 'normal',
      createdAt: daysFromNow(-1),
      expiresAt: daysFromNow(40),
      status: 'scheduled',
      scheduledAt: daysFromNow(3),
    },
    {
      id: 8102,
      title: 'Holiday coverage: who is on call December 24 – January 2',
      content: `Draft: confirm names with each regional director before sending.

Over the holidays, each region needs one person reachable for anything time-sensitive: a reporter on deadline, an agency asking about a filing, or a community issue at one of our sites.

On call by region (to confirm)
• California: Carlos Mendoza
• Texas: Courtney Hollis
• Mid-Atlantic: Charles Pemberton
• All other regions: the regional director, with HQ backup from Jason Ward

Media inquiries still go through Ashley Nguyen at HQ, who will route them. Please put your out-of-office dates in the shared calendar by December 18.`,
      priority: 'normal',
      createdAt: daysFromNow(-1),
      expiresAt: null,
      status: 'draft',
      scheduledAt: null,
    },
  ];
}
