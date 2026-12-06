import { findMockPerson, regionDirectorOf } from './people';
import { findDemoOffice } from './offices';

const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

const requester = (name: string) => {
  const person = findMockPerson(name)!;
  return { id: person.id, displayName: person.displayName, region: person.region };
};

type Status = 'pending' | 'approved' | 'rejected';

function request(
  id: number, type: 'create' | 'update' | 'delete', status: Status, name: string,
  orgName: string, reason: string, age: number, comment = '', newOrgName = '',
) {
  const requestedBy = requester(name);
  return {
    id: String(id),
    type,
    region: requestedBy.region,
    orgDictId: type === 'create' ? null : id,
    orgName,
    changes: newOrgName ? JSON.stringify({ orgName: newOrgName }) : '',
    reason,
    status,
    createdAt: daysFromNow(-age),
    approvedAt: status === 'pending' ? null : daysFromNow(1 - age),
    decisionComment: comment,
    requestedBy,
    approvedBy: status === 'pending' ? null : requester('Jason Ward'),
    orgDict: type === 'create' ? null : { id, orgName, region: requestedBy.region, isActive: true },
    isDemo: true as const,
  };
}

/** Office change requests shown on the HQ and region Approvals page in demo mode. Raised by each region's director. */
export function buildMockOrgDictRequests() {
  const by = (region: string) => regionDirectorOf(region)?.displayName || 'Jason Ward';
  const list = [
    request(9301, 'create', 'pending', by('California'), 'Fresno Office', 'Central Valley work has grown: the Fresno data center site, the ag-tech partners and four county boards. One manager and one analyst to start.', 1),
    request(9302, 'update', 'pending', by('Texas'), 'Dallas Office', 'The office now covers Fort Worth and Arlington as well; the name should say so.', 3, '', 'Dallas-Fort Worth Office'),
    request(9305, 'create', 'pending', by('Great Lakes'), 'Cleveland Office', 'Northeast Ohio is two hours from Columbus and has the Lorain supplier cluster and the Cleveland Clinic partnership.', 2),
    request(9306, 'create', 'pending', by('Mountain West'), 'Albuquerque Office', 'New Mexico is covered from Denver today; the Sandia and Los Alamos research partnerships need someone local.', 4),
    request(9307, 'update', 'pending', by('Washington'), 'Spokane Office', 'The office covers all of Eastern Washington, including Quincy and Wenatchee.', 5, '', 'Eastern Washington Office'),
    request(9308, 'delete', 'pending', by('Central Plains'), 'Oklahoma City Office', 'Down to one person after the November reorganization; fold it into Kansas City and keep Cole remote.', 6),
    request(9303, 'create', 'approved', by('New York'), 'Albany Office', 'Closer coverage of state government contacts.', 420, 'Approved for next quarter.'),
    request(9309, 'create', 'approved', by('Oregon'), 'Eugene Office', 'University of Oregon and Oregon State partnerships, plus Lane County.', 610, 'Approved. Start with one person.'),
    request(9304, 'delete', 'rejected', by('Illinois'), 'Naperville Office', 'Consolidate into Chicago.', 12, 'Keep it until open relationships are handed over.'),
    request(9310, 'create', 'rejected', by('Southeast'), 'Birmingham Office', 'Alabama has three supplier sites and no local coverage.', 18, 'Covered from Atlanta and Nashville for now; revisit in Q3 with a budget.'),
    request(9311, 'update', 'rejected', by('New England'), 'Manchester Office', 'Rename to reflect the three northern states it covers.', 26, 'Keep city names for offices; put the coverage in the office description.', 'Northern New England Office'),
  ];
  // Every renamed or removed office must exist in the directory; new ones must not (unless approved).
  return list.filter((r) => r.type === 'create' ? r.status === 'approved' || !findDemoOffice(r.orgName) : Boolean(findDemoOffice(r.orgName)));
}
