import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, demoSessionForbidden } from '@/lib/db';
import { normalizeChanges } from '@/lib/auditChanges';

// GET /api/audit - HQ-only audit trail (edit / delete / transfer)
export async function GET(request: NextRequest) {
  if (!USE_DB) return NextResponse.json({ updateRequests: [], deleteRequests: [], transferRequests: [] });
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Only HQ can access the audit log' }, { status: 403 });
    }

    const sp      = request.nextUrl.searchParams;
    const region  = sp.get('region')  || '';
    const status  = sp.get('status')  || '';
    const keyword = sp.get('keyword') || '';
    const page    = Math.max(1, parseInt(sp.get('page') || '1'));
    const PAGE    = 20;

    const statusFilter = status === 'approved' || status === 'rejected'
      ? { status }
      : { status: { in: ['approved', 'rejected'] } };

    const zf = region ? { region } : {};

    const kwFilter = keyword ? {
      OR: [
        { requestedBy: { displayName: { contains: keyword } } },
        { record: { orgName: { contains: keyword } } },
        { record: { contactName: { contains: keyword } } },
      ],
    } : {};

    const transferKwFilter = keyword ? {
      OR: [
        { requestedBy: { displayName: { contains: keyword } } },
        { fromUser: { displayName: { contains: keyword } } },
        { toUser:   { displayName: { contains: keyword } } },
      ],
    } : {};

    const [
      updateRequests, updateTotal,
      deleteRequests, deleteTotal,
      transferRequests, transferTotal,
    ] = await Promise.all([
      prisma.updateRequest.findMany({
        where: { ...statusFilter, ...zf, ...kwFilter },
        include: {
          requestedBy: { select: { id: true, displayName: true, localOffice: true, region: true } },
          approvedBy:  { select: { id: true, displayName: true } },
          record: {
            select: {
              id: true, orgName: true, contactName: true,
              contactTitle: true, titleLevel: true, department: true, city: true, region: true,
              stakeholderType: true, adminLevel: true,
              targetCategory: { select: { name: true } },
              priority: true, maintainer: true, filler: true,
              maintainerOrg: true, remark: true, contactInfo: true,
              isDeleted: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE, take: PAGE,
      }),
      prisma.updateRequest.count({ where: { ...statusFilter, ...zf, ...kwFilter } }),

      prisma.deleteRequest.findMany({
        where: { ...statusFilter, ...zf, ...kwFilter },
        include: {
          requestedBy: { select: { id: true, displayName: true, localOffice: true, region: true } },
          approvedBy:  { select: { id: true, displayName: true } },
          record: {
            select: {
              id: true, orgName: true, contactName: true,
              contactTitle: true, department: true, region: true, isDeleted: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE, take: PAGE,
      }),
      prisma.deleteRequest.count({ where: { ...statusFilter, ...zf, ...kwFilter } }),

      prisma.transferRequest.findMany({
        where: { ...statusFilter, ...zf, ...transferKwFilter },
        include: {
          fromUser:    { select: { id: true, displayName: true, localOffice: true, region: true } },
          toUser:      { select: { id: true, displayName: true, localOffice: true, region: true } },
          requestedBy: { select: { id: true, displayName: true, localOffice: true, region: true } },
          approvedBy:  { select: { id: true, displayName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE, take: PAGE,
      }),
      prisma.transferRequest.count({ where: { ...statusFilter, ...zf, ...transferKwFilter } }),
    ]);

    return NextResponse.json({
      updateRequests: updateRequests.map((r) => ({
        ...r,
        changes: (() => { try { return normalizeChanges(JSON.parse(r.changes)); } catch { return {}; } })(),
      })),
      updateTotal,
      deleteRequests,
      deleteTotal,
      transferRequests,
      transferTotal,
      page,
      pageSize: PAGE,
    });
  } catch (error) {
    console.error('Failed to load audit trail:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t load audit log', error) }, { status: 500 });
  }
}
