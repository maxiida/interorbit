import type { MockRole } from '@/lib/mockRole';

export interface MockUser {
  id: number;
  username: string;
  displayName: string;
  role: 'HQ' | 'REGION' | 'LOCAL';
  region: string;
  localOffice: string;
  isMock: true;
}

// HQ view: sees all data
export const MOCK_HQ_USER: MockUser = {
  id: 0,
  username: 'demo',
  displayName: 'Jason Ward',
  role: 'HQ',
  region: '',
  localOffice: '',
  isMock: true,
};

// Region view: California data only
export const MOCK_REGION_USER: MockUser = {
  id: 1,
  username: 'demo',
  displayName: 'Priya Raman',
  role: 'REGION',
  region: 'California',
  localOffice: '',
  isMock: true,
};

// Local view: Los Angeles Office and own records only
export const MOCK_LOCAL: MockUser = {
  id: 2,
  username: 'demo',
  displayName: 'James Carter',
  role: 'LOCAL',
  region: 'California',
  localOffice: 'Los Angeles Office',
  isMock: true,
};

export function getMockUserByRole(mockRole: MockRole): MockUser {
  if (mockRole === 'REGION') return MOCK_REGION_USER;
  if (mockRole === 'LOCAL') return MOCK_LOCAL;
  return MOCK_HQ_USER;
}
