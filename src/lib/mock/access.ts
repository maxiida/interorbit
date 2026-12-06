import type { MockRole } from '@/lib/mockRole';
import type { MockUser } from './users';
import { getMockUserByRole } from './users';
import type { MockPrmRecord } from './records';

export { getMockUserByRole };

export function filterRecordsByMockUser(records: MockPrmRecord[], mockUser: MockUser): MockPrmRecord[] {
  if (mockUser.role === 'HQ') return records;
  if (mockUser.role === 'REGION') return records.filter(r => r.region === mockUser.region);
  return records.filter(r => r.region === mockUser.region && r.localOffice === mockUser.localOffice);
}

export function filterTasksByMockUser<T extends { region: string; localOffice?: string }>(
  tasks: T[],
  mockUser: MockUser,
): T[] {
  if (mockUser.role === 'HQ') return tasks;
  if (mockUser.role === 'REGION') return tasks.filter(t => t.region === mockUser.region);
  return tasks.filter(t =>
    t.region === mockUser.region &&
    (!t.localOffice || t.localOffice === mockUser.localOffice),
  );
}

export function filterDashboardByMockUser<T>(data: T, _mockUser: MockUser): T {
  // Dashboard data is pre-scoped per role in API routes before reaching this point.
  return data;
}

export type { MockUser };
export type { MockRole };
