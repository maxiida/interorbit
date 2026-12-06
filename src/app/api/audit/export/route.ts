import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { FIELD_LABELS } from '@/lib/constants';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { formatLocalDateForFilename, formatLocalDateTime } from '@/lib/appTime';
import { normalizeChanges, type AuditChangeEntry } from '@/lib/auditChanges';

// Relationship fields (used to show the full record on export)
const RECORD_COLUMNS = [
  'stakeholderType', 'adminLevel', 'targetCategoryList', 'city', 'orgName',
  'department', 'contactTitle', 'titleLevel', 'contactName', 'contactInfo',
  'priority', 'maintainer', 'filler', 'maintainerOrg', 'region',
  'latestInteractionDate', 'latestInteractionRecord',
  'latestInteractionFeedback', 'remark',
] as const;

function esc(val: unknown) {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

// GET /api/audit/export?type=update|delete&region=...&status=...&keyword=...
// HQ only: export the audit trail as CSV
//
// type=update → export the change log (including a snapshot of changed fields)
//   - one row per UpdateRequest
//   - columns: region, local office, requester, requested at, approver, approved at, result, comment,
//          organization, name, title, department, [one requested-value column per changed field]
//
// type=delete → export deleted relationship data (original data of soft-deleted records)
//   - each approved DeleteRequest exports the full data of its linked PrmRecord
export async function GET(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Only HQ can export audit data' }, { status: 403 });
    }

    const sp      = request.nextUrl.searchParams;
    const type    = sp.get('type') === 'delete' ? 'delete' : 'update';
    const region  = sp.get('region')  || '';
    const status  = sp.get('status')  || '';
    const keyword = sp.get('keyword') || '';

    const statusFilter =
      status === 'approved' || status === 'rejected'
        ? { status }
        : { status: { in: ['approved', 'rejected'] } };

    const regionFilter = region ? { region } : {};

    const keywordFilter = keyword
      ? {
          OR: [
            { requestedBy: { displayName: { contains: keyword } } },
            { record: { orgName: { contains: keyword } } },
            { record: { contactName: { contains: keyword } } },
          ],
        }
      : {};

    const where = { ...statusFilter, ...regionFilter, ...keywordFilter };

    const BOM = '\uFEFF';

    // ── Export the change log ─────────────────────────────────────────────────────
    if (type === 'update') {
      const requests = await prisma.updateRequest.findMany({
        where,
        include: {
          requestedBy: { select: { displayName: true, localOffice: true } },
          approvedBy:  { select: { displayName: true } },
          record: {
            select: {
              orgName: true, contactName: true, contactTitle: true,
              department: true, region: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      });

      // Collect every changed field that appears (determines the dynamic columns)
      const fieldSet = new Set<string>();
      const parsedChanges: Record<string, Record<string, AuditChangeEntry>> = {};
      for (const r of requests) {
        let normalized: Record<string, AuditChangeEntry> = {};
        try { normalized = normalizeChanges(JSON.parse(r.changes)); } catch { /* skip */ }
        parsedChanges[r.id] = normalized;
        Object.keys(normalized).forEach((k) => fieldSet.add(k));
      }
      // Order the dynamic columns by RECORD_COLUMNS (only fields that actually appear)
      const dynamicFields = [...RECORD_COLUMNS.filter((c) => fieldSet.has(c)),
        ...Array.from(fieldSet).filter((k) => !(RECORD_COLUMNS as readonly string[]).includes(k))];

      const fixedHeaders = [
        'Region', 'Office', 'Requester', 'Requested At',
        'Approver', 'Approved At', 'Result', 'Comment',
        'Organization', 'Name', 'Title', 'Department',
      ];
      const dynamicHeaders = dynamicFields.flatMap((f) => {
        const label = parsedChanges[Object.keys(parsedChanges).find((id) => f in parsedChanges[id]) || '']?.[f]?.label || FIELD_LABELS[f] || f;
        return [`Old→${label}`, `New→${label}`];
      });
      const headers = [...fixedHeaders, ...dynamicHeaders];

      const rows = requests.map((r) => {
        const changes = parsedChanges[r.id];
        const fixed = [
          esc(r.region),
          esc(r.localOffice),
          esc(r.requestedBy?.displayName),
          esc(formatLocalDateTime(r.createdAt)),
          esc(r.approvedBy?.displayName ?? ''),
          esc(formatLocalDateTime(r.approvedAt)),
          esc(r.status === 'approved' ? 'Approved' : 'Rejected'),
          esc(r.decisionComment ?? ''),
          esc(r.record?.orgName ?? ''),
          esc(r.record?.contactName ?? ''),
          esc(r.record?.contactTitle ?? ''),
          esc(r.record?.department ?? ''),
        ];
        const dynamic = dynamicFields.flatMap((f) => {
          if (!(f in changes)) return [esc(''), esc('')];
          const entry = changes[f];
          return [
            esc(entry.oldDisplay ?? entry.old ?? ''),
            esc(entry.newDisplay ?? entry.new ?? ''),
          ];
        });
        return [...fixed, ...dynamic];
      });

      const csv = BOM + [headers.map(esc).join(','), ...rows.map((r) => r.join(','))].join('\n');
      const dateStr = formatLocalDateForFilename();
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="interorbit-change-log-${dateStr}.csv"`,
        },
      });
    }

    // ── Export the deletion log (full data of deleted relationships)──────────────────────────────────
    // Only approved delete requests (rejected ones were never deleted, so there is nothing to export)
    const deleteWhere = {
      ...{ status: 'approved' },
      ...regionFilter,
      ...keywordFilter,
    };

    const deleteRequests = await prisma.deleteRequest.findMany({
      where: deleteWhere,
      include: {
        requestedBy: { select: { displayName: true, localOffice: true } },
        approvedBy:  { select: { displayName: true } },
        record: {
          include: {
            relationTags: { include: { tag: { select: { name: true } } } },
            targetCategory: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    // Meta columns + full record columns
    const metaHeaders  = ['Region', 'Office', 'Requester', 'Requested At', 'Approver', 'Approved At', 'Comment'];
    const recordHeaders = [...RECORD_COLUMNS.map((c) => FIELD_LABELS[c] || c), 'Tags', 'Total Activities'];
    const headers = [...metaHeaders, ...recordHeaders];

    const rows = deleteRequests.map((r) => {
      const rec = r.record;
      const meta = [
        esc(r.region),
        esc(r.localOffice),
        esc(r.requestedBy?.displayName),
        esc(formatLocalDateTime(r.createdAt)),
        esc(r.approvedBy?.displayName ?? ''),
        esc(formatLocalDateTime(r.approvedAt)),
        esc(r.decisionComment ?? ''),
      ];
      const targetName = (rec as any)?.targetCategory?.name;
      const normalizedRec = rec ? { ...rec, targetCategoryList: targetName === INSUFFICIENT_INFO_LABEL ? '' : (targetName || '') } : null;
      const recordCols = normalizedRec
        ? [
            ...RECORD_COLUMNS.map((col) => esc((normalizedRec as any)[col])),
            esc(rec.relationTags.map((rt) => rt.tag.name).join(', ')),
            esc(rec.totalInteractions),
          ]
        : [...RECORD_COLUMNS.map(() => esc('')), esc(''), esc('')];
      return [...meta, ...recordCols];
    });

    const csv = BOM + [headers.map(esc).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const dateStr = formatLocalDateForFilename();
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="interorbit-deletion-log-${dateStr}.csv"`,
      },
    });
  } catch (error) {
    console.error('Audit export failed:', error);
    return NextResponse.json({ error: 'Couldn’t export: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
