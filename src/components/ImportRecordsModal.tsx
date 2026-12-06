'use client';

import { useRef, useState } from 'react';
import { X, UploadSimple, FileXls, Warning, CircleNotch, DownloadSimple, CheckCircle, MagnifyingGlass } from '@phosphor-icons/react';
import * as XLSX from 'xlsx';
import { REGION_OPTIONS } from '@/lib/constants';
import { usePresence } from '@/hooks/usePresence';
import DropdownSelect from '@/components/DropdownSelect';

// Estimate remaining time from items processed and elapsed time; returns readable text (such as "about 2 min 30 s").
function formatEta(processed: number, total: number, elapsedMs: number): string {
  if (processed <= 0 || processed >= total || elapsedMs <= 0) return '';
  const msPerItem = elapsedMs / processed;
  const remainingSec = Math.round((msPerItem * (total - processed)) / 1000);
  if (remainingSec < 60) return `about ${remainingSec} s`;
  const min = Math.floor(remainingSec / 60);
  const sec = remainingSec % 60;
  return sec > 0 ? `about ${min} min ${sec} s` : `about ${min} min`;
}

const TEMPLATE_HEADERS = [
  'Region', 'City', 'Organization', 'Department', 'Contact', 'Contact Title',
  'Contact Info', 'Owner Employee ID', 'Filler Employee ID', 'Office', 'Notes',
];

const REQUIRED_HEADER_GROUPS: Array<{ label: string; alts: string[] }> = [
  { label: 'Organization', alts: ['Organization'] },
  { label: 'Contact/Name', alts: ['Contact', 'Name'] },
  { label: 'Owner Employee ID', alts: ['Owner Employee ID', 'Owner ID'] },
];

// Excel row 1 is the header; data starts on row 2
const START_ROW_NUMBER = 2;

// Show at most this many rows in the report table; for the rest, point users to the download
const MAX_ISSUE_ROWS_SHOWN = 200;

interface ImportFailure {
  rowNumber: number;
  reason: string;
}

interface PrecheckIssue {
  rowNumber: number;
  level: 'block' | 'warn';
  code: string;
  message: string;
  orgName: string;
  contactName: string;
}

interface OrgPlanItem {
  key: string;
  region: string;
  orgName: string;
  rowCount: number;
  source: 'excel' | 'derived' | 'mixed';
  status: 'existing' | 'new';
  orgDictId: number | null;
}

interface OrgPlan {
  items: OrgPlanItem[];
  unknownRows: number;
  optionsByRegion: Record<string, string[]>;
}

// Orgs missing from the dictionary default to create; the user can merge into an existing org or leave unlinked this time
type OrgChoice = string; // 'create' | 'skip' | `map:${orgName}`

interface PrecheckSummary {
  totalRows: number;
  emptyRows: number;
  importableRows: number;
  blockedRows: number;
  warnedRows: number;
  hqRows: number;
  nonHqRows: number;
  uniqueMaintainers: number;
  newUsers: number;
  coMaintainedRows: number;
  unverifiedPeople: number;
  newOrgs: number;
  existingOrgs: number;
}

interface PrecheckReport {
  importBatchId: string;
  summary: PrecheckSummary;
  orgPlan?: OrgPlan;
  blocked: PrecheckIssue[];
  warned: PrecheckIssue[];
  blockedTruncated: number;
  warnedTruncated: number;
}

interface ImportRecordsModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
  onToast: (toast: { message: string; type: 'success' | 'error' }) => void;
}

type Phase = 'select' | 'preview' | 'checking' | 'report' | 'uploading' | 'done';

export default function ImportRecordsModal({ open, onClose, onImported, onToast }: ImportRecordsModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('select');
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [parseError, setParseError] = useState('');

  const [report, setReport] = useState<PrecheckReport | null>(null);
  const [progress, setProgress] = useState({ total: 0, processed: 0, success: 0, failed: 0 });
  const [eta, setEta] = useState('');
  const [failures, setFailures] = useState<ImportFailure[]>([]);
  const [skipped, setSkipped] = useState<ImportFailure[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [skippedCount, setSkippedCount] = useState(0);
  const [orgChoices, setOrgChoices] = useState<Record<string, OrgChoice>>({});
  const [createdOrgs, setCreatedOrgs] = useState<string[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const { isPresent, isExiting } = usePresence(open);

  if (!isPresent) return null;

  const busy = phase === 'checking' || phase === 'uploading';

  const reset = () => {
    setPhase('select');
    setFileName('');
    setRows([]);
    setParseError('');
    setReport(null);
    setProgress({ total: 0, processed: 0, success: 0, failed: 0 });
    setEta('');
    setFailures([]);
    setSkipped([]);
    setWarnings([]);
    setSkippedCount(0);
    setOrgChoices({});
    setCreatedOrgs([]);
    setDragActive(false);
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setParseError('');
    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });

        if (json.length === 0) {
          setParseError('Excel file has no data rows');
          return;
        }

        const headers = new Set(Object.keys(json[0]));
        const missing = REQUIRED_HEADER_GROUPS.filter(g => !g.alts.some(h => headers.has(h)));
        if (missing.length > 0) {
          setParseError(`Missing required columns: ${missing.map(g => g.label).join(', ')}. Please use the standard template.`);
          return;
        }

        setRows(json);
        setPhase('preview');
      } catch {
        setParseError('Could not parse the file. Make sure it is a valid .xlsx file');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Stream NDJSON and pass each event to onEvent
  const streamImport = async (
    payload: Record<string, unknown>,
    onEvent: (event: Record<string, unknown>) => void,
  ): Promise<boolean> => {
    const res = await fetch('/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => null);
      onToast({ message: err?.error || 'Request failed', type: 'error' });
      return false;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          onEvent(JSON.parse(line));
        } catch {
          /* ignore partial line */
        }
      }
    }
    return true;
  };

  // Step 1: check only, no writes
  const handleCheck = async () => {
    setPhase('checking');
    setReport(null);

    let got: PrecheckReport | null = null;
    try {
      const ok = await streamImport({ rows, startRowNumber: START_ROW_NUMBER, dryRun: true }, (event) => {
        if (event.type === 'report') {
          got = event as unknown as PrecheckReport;
        } else if (event.type === 'error') {
          onToast({ message: String(event.message || 'Check failed'), type: 'error' });
        }
      });
      if (!ok) {
        setPhase('preview');
        return;
      }
    } catch {
      onToast({ message: 'Check request failed', type: 'error' });
      setPhase('preview');
      return;
    }

    if (!got) {
      onToast({ message: 'Something went wrong. Try again.', type: 'error' });
      setPhase('preview');
      return;
    }
    const newOrgItems = ((got as PrecheckReport).orgPlan?.items || []).filter((item) => item.status === 'new');
    setOrgChoices(Object.fromEntries(newOrgItems.map((item) => [item.key, 'create'])));
    setReport(got);
    setPhase('report');
  };

  // Step 2: write after confirmation. The backend re-runs the same check and writes only rows that pass.
  const handleImport = async () => {
    if (!report) return;
    const importableTotal = report.summary.importableRows;

    setPhase('uploading');
    setProgress({ total: importableTotal, processed: 0, success: 0, failed: 0 });
    setEta('');
    setFailures([]);
    setSkipped([]);
    setWarnings([]);
    setSkippedCount(0);
    setCreatedOrgs([]);

    const orgDecisions = (report.orgPlan?.items || [])
      .filter((item) => item.status === 'new')
      .map((item) => {
        const choice = orgChoices[item.key] || 'create';
        return {
          region: item.region,
          orgName: item.orgName,
          action: choice.startsWith('map:') ? 'map' : choice,
          mapTo: choice.startsWith('map:') ? choice.slice(4) : undefined,
        };
      });

    const startTime = Date.now();
    let hadSuccess = false;
    let total = importableTotal;

    try {
      await streamImport(
        { rows, startRowNumber: START_ROW_NUMBER, dryRun: false, importBatchId: report.importBatchId, orgDecisions },
        (event) => {
          if (event.type === 'orgs') {
            setCreatedOrgs((event.created as string[]) || []);
            for (const message of ((event.errors as string[]) || [])) {
              onToast({ message, type: 'error' });
            }
          } else if (event.type === 'importing') {
            total = Number(event.total) || importableTotal;
            setProgress(p => ({ ...p, total }));
          } else if (event.type === 'progress') {
            const processed = Number(event.processed) || 0;
            setProgress({ total, processed, success: Number(event.success) || 0, failed: Number(event.failed) || 0 });
            setEta(formatEta(processed, total, Date.now() - startTime));
          } else if (event.type === 'done') {
            hadSuccess = (Number(event.successCount) || 0) > 0;
            setProgress({
              total,
              processed: Number(event.processedRows) || total,
              success: Number(event.successCount) || 0,
              failed: Number(event.failedCount) || 0,
            });
            setFailures((event.failures as ImportFailure[]) || []);
            setSkipped((event.skipped as ImportFailure[]) || []);
            setWarnings((event.warnings as string[]) || []);
            setSkippedCount(Number(event.skippedCount) || 0);
            setCreatedOrgs((event.createdOrgs as string[]) || []);
          } else if (event.type === 'error') {
            onToast({ message: String(event.message || 'Import failed'), type: 'error' });
          }
        },
      );
    } catch {
      onToast({ message: 'Import request failed', type: 'error' });
    }

    setEta('');
    setPhase('done');
    if (hadSuccess) onImported();
  };

  const handleDownloadIssues = () => {
    if (!report) return;
    downloadIssueWorkbook(rows, report, fileName);
  };

  const phaseTitle = {
    select: 'Import relationships',
    preview: 'Confirm file contents',
    checking: 'Checking…',
    report: 'Check report',
    uploading: 'Importing…',
    done: 'Import complete',
  }[phase];

  const phaseDesc = {
    select: 'Needs Organization, Contact and Owner Employee ID columns.',
    preview: 'Run a check first (no data is written), then import once everything looks right.',
    checking: 'Checking regions, employee IDs and duplicates. No data is written at this stage.',
    report: 'Rows with problems will not be imported; fix them and upload again.',
    uploading: 'Writing relationship records. Please keep this page open.',
    done: 'This import has finished.',
  }[phase];

  const notImported = [...skipped, ...failures].sort((a, b) => a.rowNumber - b.rowNumber);
  const orgPlan = report?.orgPlan;
  const newOrgItems = (orgPlan?.items || []).filter((item) => item.status === 'new');
  const existingOrgItems = (orgPlan?.items || []).filter((item) => item.status === 'existing');
  const pendingNewOrgCount = newOrgItems.filter((item) => (orgChoices[item.key] || 'create') === 'create').length;
  // The report and result screens are tables; a narrow modal would cram them
  const wideModal = phase === 'report' || phase === 'done';
  // MDM When MDM is unreachable, "not found" is downgraded to a warning instead of blocking, and the colors and text change with it
  const unverifiedBlocking = (report?.blocked || []).some((issue) => issue.code === 'UNVERIFIED_MAINTAINER');
  const issueRows = report ? [...report.blocked, ...report.warned] : [];
  const shownIssueRows = issueRows.slice(0, MAX_ISSUE_ROWS_SHOWN);
  const hiddenIssueCount = issueRows.length - shownIssueRows.length
    + (report?.blockedTruncated || 0) + (report?.warnedTruncated || 0);

  return (
    <div
      className={`modal-overlay modal-overlay--soft${isExiting ? ' is-exiting' : ''}`}
      onClick={busy ? undefined : handleClose}
    >
      <div
        className={`modal-content io-task-modal${wideModal ? ' io-task-modal--wide' : ''}${isExiting ? ' is-exiting' : ''}`}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Bulk import relationships"
      >
        <div className="io-task-modal__header">
          <div>
            <h2 className="io-task-modal__title">{phaseTitle}</h2>
            <p className="io-task-modal__desc">{phaseDesc}</p>
          </div>
          {!busy && (
            <button type="button" className="io-task-modal__close" onClick={handleClose} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="io-task-modal__body">
          {phase === 'select' && (
            <>
              <div
                className={`io-task-modal__dropzone${dragActive ? ' io-task-modal__dropzone--active' : ''}`}
                onClick={() => fileRef.current?.click()}
                onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDragActive(true); }}
                onDragLeave={() => setDragActive(false)}
                onDrop={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragActive(false);
                  const file = e.dataTransfer.files[0];
                  if (file && fileRef.current) {
                    const dt = new DataTransfer();
                    dt.items.add(file);
                    fileRef.current.files = dt.files;
                    fileRef.current.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                }}
              >
                <span className="io-task-modal__dropzone-icon">
                  <UploadSimple size={22} />
                </span>
                <p className="io-task-modal__dropzone-title">Click to choose, or drop a file here</p>
                <p className="io-task-modal__dropzone-hint">Excel files only (.xlsx / .xls)</p>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
              {parseError && (
                <div className="io-task-modal__alert">
                  <Warning size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{parseError}</span>
                </div>
              )}
              <p className="io-task-modal__hint">
                <strong>Region</strong> is required (“HQ” for HQ relationships). <strong>Office</strong> is recommended.
              </p>
            </>
          )}

          {phase === 'preview' && (
            <>
              <div className="io-task-modal__file-chip">
                <FileXls size={20} style={{ color: 'var(--brand-400)', flexShrink: 0 }} />
                <span className="io-task-modal__file-name">{fileName}</span>
                <span className="io-task-modal__file-count">{rows.length} rows</span>
              </div>
              <div className="io-task-modal__note">
                The next step runs a <strong>check</strong>: it verifies regions, whether owner employee IDs exist, and whether rows duplicate existing relationships.
                This step <strong>writes no data</strong>; review the report, then decide whether to import.
              </div>
            </>
          )}

          {phase === 'checking' && (
            <div>
              <div className="io-task-modal__progress-meta">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <CircleNotch size={14} style={{ animation: 'spin 1s linear infinite', color: 'var(--brand-400)' }} />
                  Checking {rows.length} rows…
                </span>
              </div>
              <div className="io-task-modal__progress-track progress-track-indeterminate" />
            </div>
          )}

          {phase === 'report' && report && (
            <>
              <div className="io-task-modal__stat-grid io-task-modal__stat-grid--3">
                <div className="io-task-modal__stat">
                  <div className="io-task-modal__stat-value" style={{ color: 'var(--success)' }}>{report.summary.importableRows}</div>
                  <div className="io-task-modal__stat-label">Importable</div>
                </div>
                <div className="io-task-modal__stat">
                  <div className="io-task-modal__stat-value" style={{ color: report.summary.blockedRows > 0 ? 'var(--error)' : 'var(--text-secondary)' }}>{report.summary.blockedRows}</div>
                  <div className="io-task-modal__stat-label">Need fixes</div>
                </div>
                <div className="io-task-modal__stat">
                  <div className="io-task-modal__stat-value" style={{ color: report.summary.warnedRows > 0 ? 'var(--warning)' : 'var(--text-secondary)' }}>{report.summary.warnedRows}</div>
                  <div className="io-task-modal__stat-label">Warnings</div>
                </div>
              </div>

              <div className="io-task-modal__note">
                Total <strong>{report.summary.totalRows}</strong> rows
                {report.summary.emptyRows > 0 && <> ({report.summary.emptyRows} empty rows skipped)</>}
                , HQ relationships <strong>{report.summary.hqRows}</strong> 
                {report.summary.nonHqRows > 0 && <>, region relationships <strong>{report.summary.nonHqRows}</strong> </>}
                . Involves <strong>{report.summary.uniqueMaintainers}</strong> owners
                {report.summary.newUsers > 0 && <>, of which {report.summary.newUsers} have no account yet and will get one created automatically on import (inactive)</>}
                .
                {report.summary.coMaintainedRows > 0 && (
                  <>
                    <br />
                    Also,  <strong>{report.summary.coMaintainedRows}</strong>  rows are the same contact maintained separately by different regions, which is normal and allowed.
                  </>
                )}
              </div>

              {report.summary.blockedRows > 0 && (
                <div className="io-task-modal__note io-task-modal__note--danger">
                  <div className="io-task-modal__note-title">
                    <Warning size={16} weight="fill" />
                    {report.summary.blockedRows} rows have problems and will not be imported
                  </div>
                  Fix and re-upload just these rows; the other  {report.summary.importableRows}  rows are unaffected.
                </div>
              )}

              {report.summary.unverifiedPeople > 0 && (
                <div className={`io-task-modal__note io-task-modal__note--${unverifiedBlocking ? 'danger' : 'warn'}`}>
                  <div className="io-task-modal__note-title">
                    <Warning size={16} weight="fill" />
                    {report.summary.unverifiedPeople} employee IDs not found in MDM
                  </div>
                  The system only has empty accounts auto-created by earlier imports for these IDs; they are probably typos.
                  {unverifiedBlocking
                    ? <>Rows where they are the <strong>owner</strong> will not be imported; see the issue list below for the rows.</>
                    : <>MDM was unreachable this time, so these are warnings only, not blocks. Please confirm the employee IDs yourself.</>}
                </div>
              )}

              {report.summary.warnedRows > 0 && (
                <div className="io-task-modal__note io-task-modal__note--warn">
                  <div className="io-task-modal__note-title">
                    <Warning size={16} weight="fill" />
                    {report.summary.warnedRows} rows have warnings
                  </div>
                  These rows <strong>will be imported as usual</strong>, but involve departed employees, missing fields, and so on. Review the issue list below first.
                </div>
              )}

              {orgPlan && (orgPlan.items.length > 0 || orgPlan.unknownRows > 0) && (
                <div className="io-task-modal__section">
                  <div className="io-task-modal__section-title">
                    <span>Office</span>
                    <span className="io-task-modal__section-meta">
                      {existingOrgItems.length} in the dictionary · {newOrgItems.length} not in the dictionary
                    </span>
                  </div>

                  {newOrgItems.length > 0 ? (
                    <>
                      <div className="io-task-modal__note io-task-modal__note--warn">
                        <div className="io-task-modal__note-title">
                          <Warning size={16} weight="fill" />
                          {newOrgItems.length} orgs are not in the dictionary and need your confirmation
                        </div>
                        When creating a relationship, Office is chosen from the region org dictionary; the names below are not in it yet.
                        First compare them with the <strong>existing orgs</strong> in the dropdown on the right: if it is only spelled differently (for example "LA Office" vs "Los Angeles Office"),
                        choose "Merge into existing" instead of creating a duplicate. Once confirmed, these orgs are created automatically on import.
                      </div>
                      <div className="io-task-modal__table-wrap">
                        <table className="io-task-modal__table">
                          <thead>
                            <tr>
                              <th style={{ width: 110 }}>Region</th>
                              <th>Org Name</th>
                              <th style={{ width: 72 }}>Records</th>
                              <th style={{ width: 88 }}>Source</th>
                              <th style={{ width: 200 }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {newOrgItems.map((item) => (
                              <tr key={item.key}>
                                <td style={{ whiteSpace: 'nowrap' }}>{item.region}</td>
                                <td>{item.orgName}</td>
                                <td style={{ whiteSpace: 'nowrap' }}>{item.rowCount}</td>
                                <td style={{ whiteSpace: 'nowrap', color: 'var(--text-tertiary)' }}>
                                  {item.source === 'excel' ? 'Excel  entry' : item.source === 'derived' ? 'Derived from ID' : 'Both'}
                                </td>
                                <td>
                                  <DropdownSelect
                                    value={orgChoices[item.key] || 'create'}
                                    onChange={(v) => setOrgChoices(prev => ({ ...prev, [item.key]: v }))}
                                    options={[
                                      { value: 'create', label: 'Create this org' },
                                      ...(orgPlan.optionsByRegion[item.region] || []).map((name) => ({ value: `map:${name}`, label: `Merge into existing: ${name}` })),
                                      { value: 'skip', label: 'Leave unlinked' },
                                    ]}
                                    ariaLabel={`Action for ${item.orgName}`}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : (
                    <div className="io-task-modal__note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <CheckCircle size={18} style={{ color: 'var(--success)', flexShrink: 0 }} />
                      <span>All orgs involved are already in the dictionary and will be linked on import.</span>
                    </div>
                  )}

                  {existingOrgItems.length > 0 && (
                    <details style={{ fontSize: 12 }}>
                      <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)', marginBottom: 6 }}>
                        Already in the dictionary: {existingOrgItems.length} orgs
                      </summary>
                      <div className="io-task-modal__note" style={{ fontSize: 12 }}>
                        {existingOrgItems.map((item) => (
                          <div key={item.key}>{item.region} / {item.orgName} — {item.rowCount}</div>
                        ))}
                      </div>
                    </details>
                  )}

                  {orgPlan.unknownRows > 0 && (
                    <div className="io-task-modal__note io-task-modal__note--warn" style={{ fontSize: 12 }}>
                      Also,  <strong>{orgPlan.unknownRows}</strong>  rows have no determinable owner org (empty in Excel and not derivable from the owner employee ID); they will not be linked to any org after import.
                    </div>
                  )}
                </div>
              )}

              {issueRows.length === 0 ? (
                <div className="io-task-modal__note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle size={18} style={{ color: 'var(--success)', flexShrink: 0 }} />
                  <span>All checks passed; no issues found.</span>
                </div>
              ) : (
                <>
                  <div className="io-task-modal__table-wrap">
                    <table className="io-task-modal__table">
                      <thead>
                        <tr>
                          <th style={{ width: 64 }}>Row</th>
                          <th style={{ width: 76 }}>Result</th>
                          <th>Organization</th>
                          <th>Issue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shownIssueRows.map((issue, i) => (
                          <tr key={`${issue.rowNumber}-${issue.code}-${i}`} className={issue.level === 'block' ? 'is-block' : 'is-warn'}>
                            <td style={{ whiteSpace: 'nowrap' }}>{issue.rowNumber}</td>
                            <td>
                              <span className={`io-task-modal__level io-task-modal__level--${issue.level}`}>
                                {issue.level === 'block' ? 'Skipped' : 'Warning'}
                              </span>
                            </td>
                            <td>{issue.orgName || '—'}</td>
                            <td style={{ color: issue.level === 'block' ? 'var(--error)' : 'var(--warning)' }}>
                              {issue.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {hiddenIssueCount > 0 && (
                    <div className="io-task-modal__note io-task-modal__note--warn" style={{ fontSize: 12 }}>
                       {hiddenIssueCount}  more not shown. Download the issue list for the full details.
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {phase === 'uploading' && (
            <>
              <div>
                <div className="io-task-modal__progress-meta">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <CircleNotch size={14} style={{ animation: 'spin 1s linear infinite', color: 'var(--brand-400)' }} />
                    {progress.processed > 0
                      ? `${progress.processed} / ${progress.total}${eta ? ` · about ${eta}` : ''}`
                      : 'Preparing to write…'}
                  </span>
                  {progress.processed > 0 && progress.total > 0 && (
                    <span className="io-task-modal__progress-pct">
                      {Math.min(100, Math.round((progress.processed / progress.total) * 100))}%
                    </span>
                  )}
                </div>
                <div
                  className={`io-task-modal__progress-track${progress.processed <= 0 ? ' progress-track-indeterminate' : ''}`}
                >
                  {progress.processed > 0 && progress.total > 0 && (
                    <div
                      className="io-task-modal__progress-fill progress-bar-active"
                      style={{ width: `${Math.min(100, Math.round((progress.processed / progress.total) * 100))}%` }}
                    />
                  )}
                </div>
              </div>
              {progress.processed > 0 && (
                <div className="io-task-modal__stat-grid">
                  <div className="io-task-modal__stat">
                    <div className="io-task-modal__stat-value" style={{ color: 'var(--success)' }}>{progress.success}</div>
                    <div className="io-task-modal__stat-label">Succeeded</div>
                  </div>
                  <div className="io-task-modal__stat">
                    <div className="io-task-modal__stat-value" style={{ color: progress.failed > 0 ? 'var(--error)' : 'var(--text-secondary)' }}>{progress.failed}</div>
                    <div className="io-task-modal__stat-label">Failed</div>
                  </div>
                </div>
              )}
            </>
          )}

          {phase === 'done' && (
            <>
              <div className="io-task-modal__stat-grid io-task-modal__stat-grid--3">
                <div className="io-task-modal__stat">
                  <div className="io-task-modal__stat-value" style={{ color: 'var(--success)' }}>{progress.success}</div>
                  <div className="io-task-modal__stat-label">Imported</div>
                </div>
                <div className="io-task-modal__stat">
                  <div className="io-task-modal__stat-value" style={{ color: 'var(--text-secondary)' }}>{skippedCount}</div>
                  <div className="io-task-modal__stat-label">Skipped</div>
                </div>
                <div className="io-task-modal__stat">
                  <div className="io-task-modal__stat-value" style={{ color: progress.failed > 0 ? 'var(--error)' : 'var(--text-secondary)' }}>{progress.failed}</div>
                  <div className="io-task-modal__stat-label">Failed</div>
                </div>
              </div>

              {notImported.length > 0 && (
                <div className="io-task-modal__note io-task-modal__note--danger">
                  <div className="io-task-modal__note-title">
                    <Warning size={16} weight="fill" />
                    {notImported.length} rows were not imported
                  </div>
                  See the reasons below; after fixing, you can re-upload just these rows.
                </div>
              )}

              {notImported.length > 0 && (
                <div className="io-task-modal__table-wrap">
                  <table className="io-task-modal__table">
                    <thead>
                      <tr>
                        <th style={{ width: 72 }}>Row</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {notImported.map((f, i) => (
                        <tr key={`${f.rowNumber}-${i}`} className="is-block">
                          <td style={{ whiteSpace: 'nowrap' }}>{f.rowNumber}</td>
                          <td style={{ color: 'var(--error)' }}>{f.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {createdOrgs.length > 0 && (
                <div className="io-task-modal__note" style={{ fontSize: 12 }}>
                  Created  <strong>{createdOrgs.length}</strong>  offices: {createdOrgs.join(', ')}
                </div>
              )}

              {warnings.length > 0 && (
                <details style={{ fontSize: 12 }}>
                  <summary style={{ cursor: 'pointer', color: 'var(--warning)', fontWeight: 600, marginBottom: 6 }}>
                    {warnings.length} warnings (imported, but worth a look)
                  </summary>
                  <div className="io-task-modal__note io-task-modal__note--warn" style={{ fontSize: 12 }}>
                    {warnings.map((w, i) => <div key={i}>{w}</div>)}
                  </div>
                </details>
              )}
            </>
          )}
        </div>

        <div className="io-task-modal__footer">
          {phase === 'select' && (
            <>
              <button className="btn btn-secondary io-task-modal__footer-spacer" onClick={downloadImportTemplate}>
                <DownloadSimple className="h-4 w-4" />
                Download template
              </button>
              <button className="btn btn-secondary" onClick={handleClose}>Cancel</button>
            </>
          )}
          {phase === 'preview' && (
            <>
              <button className="btn btn-secondary io-task-modal__footer-spacer" onClick={downloadImportTemplate}>
                <DownloadSimple className="h-4 w-4" />
                Download template
              </button>
              <button className="btn btn-secondary" onClick={reset}>Choose another file</button>
              <button className="btn btn-primary" onClick={handleCheck}>
                <MagnifyingGlass className="h-4 w-4" />
                Run check
              </button>
            </>
          )}
          {phase === 'checking' && (
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>No data is written during the check; please wait</span>
          )}
          {phase === 'report' && report && (
            <>
              {issueRows.length > 0 && (
                <button className="btn btn-secondary io-task-modal__footer-spacer" onClick={handleDownloadIssues}>
                  <DownloadSimple className="h-4 w-4" />
                  Download issue list
                </button>
              )}
              <button className="btn btn-secondary" onClick={reset}>Choose another file</button>
              <button
                className="btn btn-primary"
                onClick={handleImport}
                disabled={report.summary.importableRows === 0}
                title={report.summary.importableRows === 0 ? 'No importable rows; fix and upload again' : undefined}
              >
                <UploadSimple className="h-4 w-4" />
                {report.summary.importableRows === 0
                  ? 'No importable rows'
                  : [
                    `Import ${report.summary.importableRows} rows`,
                    report.summary.blockedRows > 0 ? `Skip ${report.summary.blockedRows} rows` : '',
                    pendingNewOrgCount > 0 ? `Create ${pendingNewOrgCount} orgs` : '',
                  ].filter(Boolean).join(' · ')}
              </button>
            </>
          )}
          {phase === 'uploading' && (
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>Keep this window open while importing</span>
          )}
          {phase === 'done' && (
            <button className="btn btn-primary" onClick={handleClose}>Close</button>
          )}
        </div>
      </div>
    </div>
  );
}

// Issue list: all columns of the original rows, prefixed with "Result / Issue"; fix and re-upload directly
function downloadIssueWorkbook(
  rows: Record<string, unknown>[],
  report: PrecheckReport,
  sourceFileName: string,
) {
  const byRow = new Map<number, { level: 'block' | 'warn'; messages: string[] }>();
  for (const issue of [...report.blocked, ...report.warned]) {
    const current = byRow.get(issue.rowNumber);
    if (current) {
      current.messages.push(issue.message);
      if (issue.level === 'block') current.level = 'block';
    } else {
      byRow.set(issue.rowNumber, { level: issue.level, messages: [issue.message] });
    }
  }

  const data = Array.from(byRow.entries())
    .sort((a, b) => (a[1].level === b[1].level ? a[0] - b[0] : a[1].level === 'block' ? -1 : 1))
    .map(([rowNumber, item]) => ({
      'Excel row': rowNumber,
      'Result': item.level === 'block' ? 'Not imported, needs fixing' : 'Imported, warning only',
      'Issue': item.messages.join('; '),
      ...(rows[rowNumber - START_ROW_NUMBER] || {}),
    }));

  if (data.length === 0) return;

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = Object.keys(data[0]).map((key) => ({
    wch: key === 'Issue' ? 48 : Math.max(key.length * 1.2, 14),
  }));
  XLSX.utils.book_append_sheet(wb, ws, 'Issues');

  const base = sourceFileName.replace(/\.(xlsx|xls)$/i, '') || 'bulk-import';
  XLSX.writeFile(wb, `${base}-issues.xlsx`);
}

export function downloadImportTemplate() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS]);

  const colWidths = TEMPLATE_HEADERS.map(h => ({ wch: Math.max(h.length * 2.5, 14) }));
  ws['!cols'] = colWidths;

  const addComment = (cell: string, text: string) => {
    if (!ws[cell]) ws[cell] = { v: '', t: 's' };
    ws[cell].c = [{ a: 'Interorbit', t: text }];
    ws[cell].c.hidden = true;
  };
  const zqIdx = TEMPLATE_HEADERS.indexOf('Region');
  if (zqIdx >= 0) {
    const col = String.fromCharCode(65 + zqIdx);
    addComment(`${col}1`, `Required. Valid values: ${REGION_OPTIONS.join(', ')}`);
  }

  XLSX.utils.book_append_sheet(wb, ws, 'Relationship Import');
  XLSX.writeFile(wb, 'relationship-import-template.xlsx');
}
