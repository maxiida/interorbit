import type { MockRole } from '@/lib/mockRole';

// Hardcoded demo accounts: always available regardless of DB state, serve mock data.
// One per permission level; the people and titles come from src/lib/mock/people.ts.
export const DEMO_USERS: Record<string, {
  password: string;
  displayName: string;
  role: string;
  roleLabel: string;
  region: string;
  localOffice: string;
  mockRole: MockRole;
}> = {
  demo: { password: 'demo', displayName: 'Jason Ward', role: 'HQ', roleLabel: 'HQ admin', region: '', localOffice: '', mockRole: 'HQ' },
  'demo-region': { password: 'demo', displayName: 'Priya Raman', role: 'REGION', roleLabel: 'Regional director', region: 'California', localOffice: '', mockRole: 'REGION' },
  'demo-local': { password: 'demo', displayName: 'James Carter', role: 'LOCAL', roleLabel: 'Local manager', region: 'California', localOffice: 'Los Angeles Office', mockRole: 'LOCAL' },
};

export const DEMO_USERNAME = 'demo';
// Login order on the sign-in card.
export const DEMO_USERNAMES = ['demo', 'demo-region', 'demo-local'];
