'use client';

import { Check, ClockCounterClockwise, Info } from '@phosphor-icons/react';

type Cell = 'yes' | 'no' | string;
type Row = [string, string, Cell, Cell, Cell];

// What each level can do. Read-only: it documents how the system behaves today.
const PERMISSIONS: Array<[string, Row[]]> = [
  ['Relationships', [
    ['See relationships', 'Read the list, detail and activity', 'All regions', 'Own region', 'Own office'],
    ['Add relationships', 'Create new ones, one by one or by import', 'yes', 'yes', 'yes'],
    ['Edit relationships', 'Change fields and log interactions', 'Anywhere', 'In own region', 'Own office'],
    ['Delete relationships', 'Remove a relationship for good', 'yes', 'Request → HQ', 'Request → Region'],
    ['Transfer ownership', 'Give a relationship to another owner', 'Anywhere', 'Within region', 'Request → Region'],
  ]],
  ['Approvals', [
    ['Approve edits', 'Edit requests on others’ relationships', 'Everywhere', 'In own region', 'no'],
    ['Approve deletions', 'Deletion requests', 'Everywhere', 'In own region', 'no'],
    ['Approve transfers', 'Ownership changes', 'Everywhere', 'In own region', 'no'],
    ['See audit log', 'Who changed what, and when', 'Everything', 'Own region', 'no'],
  ]],
  ['Organization', [
    ['Add regions', 'Create a new region', 'yes', 'no', 'no'],
    ['Add or rename offices', 'Inside a region', 'yes', 'Request → HQ', 'no'],
    ['Assign region admins', 'Who runs each region', 'yes', 'no', 'no'],
  ]],
  ['Accounts', [
    ['Create accounts', 'Give someone from the directory access', 'Any level', 'Local, own region', 'no'],
    ['Change level or scope', 'Always needs a confirm step', 'Any account', 'Local accounts in region', 'no'],
    ['Disable sign-in', 'Relationships are kept', 'Any account', 'Local accounts in region', 'no'],
  ]],
  ['Data and settings', [
    ['Targets', 'Coverage targets per region and office', 'yes', 'See only', 'See only'],
    ['AI settings', 'Model, classification and AI Advisor', 'yes', 'no', 'no'],
    ['Integrations and sync', 'Directory (MDM) and org sync', 'yes', 'no', 'no'],
    ['Announcements', 'Post a notice to everyone', 'yes', 'Own region', 'no'],
  ]],
];

const LEVELS = [
  { key: 'hq', label: 'HQ', desc: 'Runs the whole system' },
  { key: 'region', label: 'Region', desc: 'Runs one region and its offices' },
  { key: 'local', label: 'Local', desc: 'Works in one office' },
];

function renderCell(value: Cell) {
  if (value === 'yes') return <span className="perm-yes"><Check size={13} weight="bold" /></span>;
  if (value === 'no') return <span className="perm-no">—</span>;
  if (value.startsWith('Request')) return <span className="perm-req"><ClockCounterClockwise size={11} />{value}</span>;
  return <span className="perm-val">{value}</span>;
}

export default function PermissionsView() {
  return (
    <div className="card perm-card">
      <table className="data-table perm-table">
        <thead>
          <tr>
            <th />
            {LEVELS.map(level => (
              <th key={level.key} className={`perm-col perm-col--${level.key}`}>
                <span className="perm-level"><i />{level.label}</span>
                <span className="perm-level__desc">{level.desc}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERMISSIONS.map(([group, rows]) => (
            <PermissionGroup key={group} group={group} rows={rows} />
          ))}
        </tbody>
      </table>
      <p className="perm-foot"><Info size={13} /> Level decides everything here. Relationship data can’t be exported by anyone because it is sensitive.</p>
    </div>
  );
}

function PermissionGroup({ group, rows }: { group: string; rows: Row[] }) {
  return (
    <>
      <tr className="perm-group"><td colSpan={4}>{group}</td></tr>
      {rows.map(([what, desc, hq, region, local]) => (
        <tr key={what}>
          <td><b>{what}</b><span>{desc}</span></td>
          <td className="perm-col perm-col--hq">{renderCell(hq)}</td>
          <td className="perm-col perm-col--region">{renderCell(region)}</td>
          <td className="perm-col perm-col--local">{renderCell(local)}</td>
        </tr>
      ))}
    </>
  );
}
