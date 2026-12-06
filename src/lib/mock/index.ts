// Unified entry point for all demo-mode mock data.
// Import from here rather than individual files when possible.

export { REGION_LIST, TARGET_LIST, REGION_LOCAL_OFFICES } from './constants';
export type { Region, TargetItem } from './constants';

export { MOCK_HQ_USER, MOCK_REGION_USER, MOCK_LOCAL, getMockUserByRole } from './users';
export type { MockUser } from './users';

export { MOCK_RECORDS } from './records';
export type { MockPrmRecord } from './records';

export {
  filterRecordsByMockUser,
  filterTasksByMockUser,
  filterDashboardByMockUser,
} from './access';

export {
  MOCK_HQ_DATA,
  getMockRegionData,
  MOCK_MA_DATA,
} from './dashboardData';

export {
  buildTaskCenterMockApprovals,
  buildTaskCenterMockAnnouncements,
  taskCenterMockMemberCandidates,
} from './taskCenter';

