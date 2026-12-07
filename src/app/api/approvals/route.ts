import { buildMockOrgDictRequests } from '@/lib/mock/orgRequests';
import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB } from '@/lib/db';
import { buildTaskCenterMockApprovals } from '@/lib/mock/taskCenter';
import { MOCK_ROLE_COOKIE, MOCK_SIM_REGION, parseMockRole } from '@/lib/mockRole';
import { listMockApprovals } from '@/lib/mock/runtimeStore';
import { INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { normalizeChanges } from '@/lib/auditChanges';
import { isRegionRole } from '@/lib/userRole';
import { getRegionNameVariants } from '@/lib/constants';

const userMeta = { select: { id: true, displayName: true, region: true, localOffice: true } };

function buildOrgDictRequestWhere(user: { role: string; effectiveRegion?: string | null }) {
  if (user.role === 'HQ') return {};
  if (!isRegionRole(user.role)) return { id: '__forbidden__' };

  const regionValues = getRegionNameVariants(user.effectiveRegion);
  return regionValues.length > 0
    ? { region: { in: regionValues } }
    : { id: '__no_visible_org_dict_requests__' };
}

// GET /api/approvals - edit / delete / transfer requests
// REGION: own region only; HQ: all (read-only);LOCAL: 403
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    if (mockRole === 'LOCAL') {
      return NextResponse.json({ updateRequests: [], deleteRequests: [], transferRequests: [] });
    }
    // HQ sees all, REGION sees the sim region
    const regionName = mockRole === 'REGION' ? MOCK_SIM_REGION : '';
    const approvals = {
      ...listMockApprovals(regionName),
      orgDictRequests: buildMockOrgDictRequests().filter((item) => !regionName || item.region === regionName),
    };
    return NextResponse.json(approvals);
  }
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role === 'LOCAL') {
      return NextResponse.json({ error: 'You do not have permission to view the approval list' }, { status: 403 });
    }

    const summaryOnly = request.nextUrl.searchParams.get('summary') === '1';
    const zf = isRegionRole(user.role) ? { region: { in: getRegionNameVariants(user.effectiveRegion) } } : {};

    // Level-2 org change requests: HQ sees all; REGION sees only its own region.
    const orgDictZf = buildOrgDictRequestWhere(user);

    if (summaryOnly) {
      const [updatePendingCount, deletePendingCount, transferPendingCount, orgDictPendingCount] = await Promise.all([
        prisma.updateRequest.count({ where: { ...zf, status: 'pending' } }),
        prisma.deleteRequest.count({ where: { ...zf, status: 'pending' } }),
        prisma.transferRequest.count({ where: { ...zf, status: 'pending' } }),
        prisma.orgDictRequest.count({ where: { ...orgDictZf, status: 'pending' } }),
      ]);

      return NextResponse.json({
        pendingCount: updatePendingCount + deletePendingCount + transferPendingCount + orgDictPendingCount,
      });
    }

    const recordSelect = {
      select: {
        id: true, orgName: true, contactName: true, contactTitle: true,
        department: true, city: true, region: true,
        stakeholderType: true, adminLevel: true,
        targetCategory: { select: { name: true } },
        priority: true, maintainer: true, filler: true,
        maintainerOrg: true, remark: true, contactInfo: true,
        isDeleted: true,
      },
    };

    const [updateRequests, deleteRequests, transferRequests, orgDictRequests] = await Promise.all([
      prisma.updateRequest.findMany({
        where: zf,
        include: { requestedBy: userMeta, approvedBy: { select: { id: true, displayName: true } }, record: recordSelect },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.deleteRequest.findMany({
        where: zf,
        include: { requestedBy: userMeta, approvedBy: { select: { id: true, displayName: true } }, record: recordSelect },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.transferRequest.findMany({
        where: zf,
        include: {
          fromUser:    { select: { id: true, displayName: true, localOffice: true, region: true } },
          toUser:      { select: { id: true, displayName: true, localOffice: true, region: true } },
          requestedBy: userMeta,
          approvedBy:  { select: { id: true, displayName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.orgDictRequest.findMany({
        where: orgDictZf,
        include: {
          orgDict: { select: { id: true, orgName: true, region: true, isActive: true } },
          requestedBy: userMeta,
          approvedBy: { select: { id: true, displayName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const normalizeRecord = (rec: any) =>
      rec ? { ...rec, targetCategoryList: rec.targetCategory?.name === INSUFFICIENT_INFO_LABEL ? '' : (rec.targetCategory?.name || '') } : rec;

    return NextResponse.json({
      updateRequests: updateRequests.map((r) => ({
        ...r,
        record: normalizeRecord(r.record),
        changes: (() => { try { return normalizeChanges(JSON.parse(r.changes)); } catch { return {}; } })(),
      })),
      deleteRequests: deleteRequests.map((r) => ({ ...r, record: normalizeRecord(r.record) })),
      transferRequests,
      orgDictRequests,
    });
  } catch (error) {
    console.error('Failed to load approval list:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t load approval list', error) }, { status: 500 });
  }
}
