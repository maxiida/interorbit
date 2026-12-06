import { findMockPerson } from './people';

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
  };
}

/** Office change requests shown on the HQ and region Approvals page in demo mode. */
export function buildMockOrgDictRequests() {
  return [
    request(9301, 'create', 'pending', 'Priya Raman', 'Sacramento Office', 'State agency work has grown enough to need a local team.', 1),
    request(9302, 'update', 'pending', 'Daniel Brooks', 'Dallas Office', 'The office now covers Fort Worth as well.', 3, '', 'Dallas-Fort Worth Office'),
    request(9303, 'create', 'approved', 'Ryan Mitchell', 'Albany Office', 'Closer coverage of state government contacts.', 8, 'Approved for next quarter.'),
    request(9304, 'delete', 'rejected', 'Olivia Bennett', 'Naperville Office', 'Consolidate into Chicago.', 12, 'Keep it until open relationships are handed over.'),
  ];
}
