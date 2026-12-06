import type { MockPrmRecord } from './records';
import { findMockPerson } from './people';
import { buildDedupKey, collectRelationIssues, statusFromIssues, type RelationIssue } from '@/lib/relationStatus';
import { parseMdmNames } from './peopleNames';

/** Adds the computed fields the real API returns (status badge, owner names) to a mock record. */
export function decorateMockRecord(
  record: MockPrmRecord,
  all: MockPrmRecord[],
  interactionDates: string[],
) {
  const key = buildDedupKey(record);
  const isDuplicate = all.some((r) => r.id !== record.id && !r.isDeleted && buildDedupKey(r) === key);
  const issues: RelationIssue[] = collectRelationIssues(record, { isDuplicate });
  const inactive = parseMdmNames(record.maintainer).filter((name) => findMockPerson(name)?.isActive === false);
  for (const name of inactive) {
    issues.push({ code: 'PERSON_RESIGNED', detail: `Owner ${name} is no longer active` });
  }
  const baseStatus = inactive.length && issues.length === inactive.length ? 'EMPLOYEE_ANOMALY' : statusFromIssues(issues);

  const now = new Date();
  const inQuarter = (value: string | null | undefined) => {
    if (!value) return false;
    const d = new Date(value);
    return d.getFullYear() === now.getFullYear() && Math.floor(d.getMonth() / 3) === Math.floor(now.getMonth() / 3);
  };
  const updated = inQuarter(record.lastConfirmedAt);
  const visited = interactionDates.some(inQuarter);

  return {
    ...record,
    maintainerNames: parseMdmNames(record.maintainer).join(', '),
    fillerNames: parseMdmNames(record.filler).join(', '),
    ownerOrgName: record.localOffice || '',
    displayStatus: baseStatus === 'INFO_ANOMALY' ? 'Incomplete Info'
      : baseStatus === 'EMPLOYEE_ANOMALY' ? 'Owner Inactive'
      : updated ? 'Updated' : 'Not Updated',
    relationDisplay: {
      baseStatus,
      showDots: baseStatus === 'NORMAL',
      updateDoneThisQuarter: updated,
      visitDoneThisQuarter: visited,
      updateTooltip: updated ? 'Updated this quarter' : 'Stale',
      visitTooltip: visited ? 'Engaged this quarter' : 'No recent activity',
    },
    anomalyIssues: issues,
    anomalyReasons: issues.map((issue) => issue.detail),
  };
}
