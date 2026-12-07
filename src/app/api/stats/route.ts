import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession, buildPermissionFilter } from '@/lib/auth';
import { USE_DB } from '@/lib/db';
import { MOCK_RECORDS } from '@/lib/mock/records';
import { MOCK_ROLE_COOKIE, filterByMockRole, parseMockRole } from '@/lib/mockRole';
import { INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { addLocalDays, nowLocal, parseLocalDate } from '@/lib/appTime';

// GET /api/stats - get stats (filtered by permission)
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    const data = filterByMockRole(MOCK_RECORDS.filter(r => !r.isDeleted), mockRole);

    const countBy = (field: keyof typeof data[0]) => {
      const map: Record<string, number> = {};
      for (const r of data) {
        const val = String(r[field]) || 'Not set';
        map[val] = (map[val] || 0) + 1;
      }
      return Object.entries(map).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    };

    const d90 = addLocalDays(nowLocal(), -90);
    const outdatedCount = data.filter(r => !r.lastConfirmedAt || !parseLocalDate(r.lastConfirmedAt) || parseLocalDate(r.lastConfirmedAt)! < d90).length;

    return NextResponse.json({
      total: data.length,
      outdatedCount,
      byRegion:      countBy('region'),
      byStakeholderType:  countBy('stakeholderType'),
      byAdminLevel:  countBy('adminLevel'),
      byTargetCategoryList: countBy('targetCategoryList'),
      byPriority:    countBy('priority'),
    });
  }
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const permFilter = await buildPermissionFilter(user);
    const where: any = { ...permFilter, relationStatus: { in: ['NORMAL', 'Normal'] } };

    const records = await prisma.prmRecord.findMany({
      where,
      select: {
        region: true,
        stakeholderType: true,
        adminLevel: true,
        targetCategory: { select: { name: true } },
        priority: true,
        lastConfirmedAt: true,
      },
    });

    const total = records.length;

    const countBy = (field: string) => {
      const map: Record<string, number> = {};
      for (const r of records) {
        const val = (r as any)[field] || 'Not set';
        map[val] = (map[val] || 0) + 1;
      }
      return Object.entries(map)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);
    };

    // byTargetCategoryList prefers the dictionary name, falling back to the text field when there is no FK
    const byTargetCategoryListMap: Record<string, number> = {};
    for (const r of records) {
      const val = r.targetCategory?.name && r.targetCategory.name !== INSUFFICIENT_INFO_LABEL
        ? r.targetCategory.name
        : 'Not set';
      byTargetCategoryListMap[val] = (byTargetCategoryListMap[val] || 0) + 1;
    }
    const byTargetCategoryList = Object.entries(byTargetCategoryListMap)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    // Number pending update (not confirmed for more than 90 days)
    const d90 = addLocalDays(nowLocal(), -90);
    const outdatedCount = records.filter(
      (r) => !r.lastConfirmedAt || r.lastConfirmedAt < d90,
    ).length;

    return NextResponse.json({
      total,
      outdatedCount,
      byRegion: countBy('region'),
      byStakeholderType: countBy('stakeholderType'),
      byAdminLevel: countBy('adminLevel'),
      byTargetCategoryList,
      byPriority: countBy('priority'),
    });
  } catch (error) {
    console.error('Failed to load stats:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t load stats', error) }, { status: 500 });
  }
}
