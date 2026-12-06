import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession, buildPermissionFilter, buildHqPersonalFilter } from '@/lib/auth';
import { USE_DB } from '@/lib/db';
import { orgFilterGroupName } from '@/lib/orgDerivation';
import { MOCK_ROLE_COOKIE, filterByMockRole, parseMockRole } from '@/lib/mockRole';
import { listMockRecords } from '@/lib/mock/runtimeStore';

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  // Demo mode: build the options from the same mock records the list shows.
  if (!USE_DB || session.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    const region = request.nextUrl.searchParams.get('region') || '';
    const rows = filterByMockRole(listMockRecords().filter(r => !r.isDeleted), mockRole);
    const uniq = (values: Array<string | null | undefined>) =>
      Array.from(new Set(values.filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b));
    return NextResponse.json({
      cities: uniq(rows.map(r => r.city)),
      ownerOrgNames: uniq(rows.filter(r => !region || r.region === region).map(r => r.localOffice)),
    });
  }

  const region = request.nextUrl.searchParams.get('region') || '';

  // scope=hq: options must come from the "HQ relationships" view itself, using the same scope as /api/records?scope=hq.
  // Otherwise the filter menu would list cities / orgs from the user's usual permission scope that never appear in the list.
  const isHqScope = request.nextUrl.searchParams.get('scope') === 'hq';
  const permFilter = isHqScope
    ? buildHqPersonalFilter(session)
    : await buildPermissionFilter(session);
  const baseWhere = { ...permFilter, isDeleted: false };

  const [cityRows, ownerOrgRows] = await Promise.all([
    prisma.prmRecord.findMany({
      select: { city: true },
      where: { ...baseWhere, city: { not: '' } },
      distinct: ['city'],
    }),
    prisma.prmRecord.findMany({
      select: { ownerOrgId: true, ownerOrg: { select: { orgName: true } } },
      // With a region selected, only that region's level-2 orgs; otherwise all of them
      where: { ...baseWhere, ownerOrgId: { not: null }, ...(region && !isHqScope ? { region } : {}) },
      distinct: ['ownerOrgId'],
    }),
  ]);

  const cities = cityRows.map(r => r.city).filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh'));

  const ownerOrgNames = Array.from(
    new Set(
      ownerOrgRows
        .map(r => r.ownerOrg?.orgName)
        .filter((n): n is string => !!n)
        // With a region selected, list the raw level-2 org names one by one (not merged);
        // only "All regions" merges same-named orgs across regions
        .map(name => (region ? name : orgFilterGroupName(name))),
    ),
  ).sort((a, b) => a.localeCompare(b, 'zh'));

  return NextResponse.json({ cities, ownerOrgNames });
}
