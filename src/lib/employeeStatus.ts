// MDM employee status in three states:active / resigned / unknown
// Decided only from the EmployeeStatusName field returned by MDM.
// - active   : clearly still with the company and assignable
// - resigned : clearly left the company and no longer assignable
// - unknown  : not in the dictionary or missing; to be safe the API does not filter and the UI shows no departure tag

const ACTIVE_STATUS_NAMES = new Set([
  'Active', 'Regular', 'Probation', 'Probationary', 'Intern', 'Internship', 'Contractor', 'Temp',
]);

const RESIGNED_STATUS_NAMES = new Set([
  'Resigned', 'Left Company', 'Retired', 'Terminated', 'Disabled', 'Deactivated', 'Void',
]);

export type EmployeeStatus = 'active' | 'resigned' | 'unknown';

export function getEmployeeStatus(emp: { employeeStatusName?: string | null }): EmployeeStatus {
  const raw = (emp.employeeStatusName ?? '').trim();
  if (!raw) return 'unknown';
  if (ACTIVE_STATUS_NAMES.has(raw)) return 'active';
  if (RESIGNED_STATUS_NAMES.has(raw)) return 'resigned';
  return 'unknown';
}

export function isResigned(emp: { employeeStatusName?: string | null }): boolean {
  return getEmployeeStatus(emp) === 'resigned';
}

export function isActiveEmployee(emp: { employeeStatusName?: string | null }): boolean {
  return getEmployeeStatus(emp) === 'active';
}
