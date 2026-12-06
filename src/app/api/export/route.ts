import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { FIELD_LABELS } from '@/lib/constants';
import { getSession, buildPermissionFilter } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { formatLocalDate, formatLocalDateForFilename, formatLocalDateTime } from '@/lib/appTime';

// Export column definitions (shared by active & deleted relationships)
const RECORD_COLUMNS = [
  'stakeholderType', 'adminLevel', 'targetCategoryList', 'city', 'orgName',
  'department', 'contactTitle', 'titleLevel', 'contactName', 'contactInfo',
  'priority', 'maintainer', 'filler', 'maintainerOrg',
  'maintainerDerivedRegionName', 'maintainerMilitaryBranchName', 'maintainerSecondaryOrgName',
  'region',
  'latestInteractionDate', 'latestInteractionRecord',
  'latestInteractionFeedback', 'remark',
] as const;

function escapeCell(val: unknown) {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

function normalizeExportRecord(record: any) {
  return {
    ...record,
    targetCategoryList: record.targetCategory?.name === INSUFFICIENT_INFO_LABEL ? '' : (record.targetCategory?.name || ''),
    latestInteractionDate: record.interactionDateDt
      ? formatLocalDate(record.interactionDateDt)
      : record.latestInteractionDate || '',
  };
}

function buildCsv(headers: string[], rows: string[][]): string {
  const BOM = '\uFEFF';
  return BOM + [headers.map(escapeCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
}

// GET /api/export
// Regular export: ?ids=1,2,3 (by permission)
// Deleted export: ?deleted=1 (HQ only)
export async function GET(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const sp = request.nextUrl.searchParams;
    const idsParam     = sp.get('ids') || '';
    const deletedMode  = sp.get('deleted') === '1';

    // ── Mode A: export soft-deleted records (HQ only)────────────────────────────────────
    if (deletedMode) {
      if (user.role !== 'HQ') {
        return NextResponse.json({ error: 'Only HQ can export deleted records' }, { status: 403 });
      }

      const idFilter = idsParam
        ? { id: { in: idsParam.split(',').map(Number).filter(Boolean) } }
        : {};

      const records = await prisma.prmRecord.findMany({
        where: { isDeleted: true, ...idFilter },
        orderBy: { deletedAt: 'desc' },
        include: {
          relationTags: { include: { tag: { select: { name: true } } } },
          targetCategory: { select: { name: true } },
        },
      });

      const extraCols = ['deletedAt'] as const;
      const headers = [
        ...RECORD_COLUMNS.map((c) => FIELD_LABELS[c] || c),
        'Tags', 'Total Activities', 'Deleted At',
      ];

      const rows = records.map((record) => {
        const normalized = normalizeExportRecord(record);
        const base = RECORD_COLUMNS.map((col) => escapeCell(normalized[col]));
        const tags = escapeCell(record.relationTags.map((rt) => rt.tag.name).join(', '));
        const total = escapeCell(record.totalInteractions);
        const deletedAt = escapeCell(
          formatLocalDateTime(record.deletedAt),
        );
        return [...base, tags, total, deletedAt];
      });

      return new NextResponse(buildCsv(headers, rows), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="interorbit-deleted-${formatLocalDateForFilename()}.csv"`,
        },
      });
    }

    // ── Mode B: regular export (filtered by role permissions)───────────────────────────────────
    const permFilter = await buildPermissionFilter(user);
    const idFilter   = idsParam
      ? { id: { in: idsParam.split(',').map(Number).filter(Boolean) } }
      : {};

    const records = await prisma.prmRecord.findMany({
      where: { ...permFilter, isDeleted: false, ...idFilter },
      orderBy: { updatedAt: 'desc' },
      include: {
        relationTags: { include: { tag: { select: { name: true } } } },
        targetCategory: { select: { name: true } },
      },
    });

    const headers = [...RECORD_COLUMNS.map((c) => FIELD_LABELS[c] || c), 'Tags', 'Total Activities'];

    const rows = records.map((record) => {
      const normalized = normalizeExportRecord(record);
      const base = RECORD_COLUMNS.map((col) => escapeCell(normalized[col]));
      const tags = escapeCell(record.relationTags.map((rt) => rt.tag.name).join(', '));
      const total = escapeCell(record.totalInteractions);
      return [...base, tags, total];
    });

    return new NextResponse(buildCsv(headers, rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="interorbit-export-${formatLocalDateForFilename()}.csv"`,
      },
    });
  } catch (error) {
    console.error('Export failed:', error);
    return NextResponse.json({ error: 'Couldn’t export: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
