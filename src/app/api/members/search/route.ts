import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import { getSession } from '@/lib/auth';
import { USE_DB, demoSessionForbidden } from '@/lib/db';
import prisma from '@/lib/prisma';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import { searchMdmEmployee, isMdmConfigured } from '@/lib/mdm';
import { isResigned } from '@/lib/employeeStatus';
import { sortEmployeeSearchResults } from '@/lib/employeeSearch';
import { isRegionRole } from '@/lib/userRole';
import { getRegionNameVariants } from '@/lib/constants';

function userToMdmShape(u: {
  id: string;
  displayName: string;
  email: string | null;
  organization: string;
  company: string;
  localOffice: string;
  sapEmployeeNumber: string | null;
  adDomainAccount: string | null;
  positionName: string | null;
  dutyName: string | null;
  avatar: string | null;
  employeeStatusName: string | null;
  leaderName: string | null;
  mobilePhone: string | null;
  imUserId: string | null;
  isOrganLeader: boolean;
}): MdmMemberResult {
  return {
    id: u.id,
    code: u.id,
    sapEmployeeNumber: u.sapEmployeeNumber ?? '',
    adDomainAccount: u.adDomainAccount ?? '',
    name: u.displayName,
    companyEmail: u.email ?? '',
    organization: u.organization,
    organizationName: u.localOffice || u.organization,
    company: u.company,
    companyName: u.company,
    positionName: u.positionName ?? '',
    dutyName: u.dutyName ?? '',
    avatar: u.avatar ?? '',
    employeeStatusName: u.employeeStatusName ?? '',
    leaderName: u.leaderName ?? '',
    mobilePhone: u.mobilePhone ?? '',
    imUserId: u.imUserId ?? '',
    isOrganLeader: u.isOrganLeader,
  };
}

// GET /api/members/search?q=<keyword>
// The client calls this twice in parallel:
//   1) ?q=X           → local users table (fast, tens of ms)
//   2) ?q=X&fallbackMdm=true → MDM external API (slow, up to 8s)
// The client shows local results right away and merges MDM results in when they arrive.
export async function GET(request: NextRequest) {
  const user = await getSession();
  if (USE_DB && user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const q = (request.nextUrl.searchParams.get('q') ?? '').trim();
  if (!q) return NextResponse.json({ success: true, data: [] });

  const fallbackMdm = request.nextUrl.searchParams.get('fallbackMdm') === 'true';

  // ── MDM-only path (slow; client calls this in parallel) ──
  if (fallbackMdm) {
    if (!isMdmConfigured()) {
      console.log('[search] MDM not configured, skipping');
      return NextResponse.json({ success: true, data: [] });
    }
    try {
      const mdmResults = await searchMdmEmployee(q);
      const active = mdmResults.filter((r) => !isResigned(r));
      // Prefer active; if none, fall back to all (resigned sorted last by sortEmployeeSearchResults)
      const data = active.length > 0 ? active.slice(0, 20) : mdmResults.slice(0, 20);
      console.log(`[search] MDM q="${q}": ${mdmResults.length} raw, ${active.length} active → returning ${data.length}`);
      return NextResponse.json({ success: true, data });
    } catch (err) {
      console.error('[search] MDM failed:', err instanceof Error ? err.message : err);
      return NextResponse.json({ success: true, data: [] });
    }
  }

  // ── Local DB path (fast) ──
  if (!USE_DB) return NextResponse.json({ success: true, data: [] });

  try {
    const where: Record<string, unknown> = {
      OR: [
        { displayName: { contains: q } },
        { id: { contains: q } },
        { email: { contains: q } },
        { adDomainAccount: { contains: q } },
      ],
    };

    // REGION sees only members of its own region
    if (isRegionRole(user.role)) {
      where.region = { in: getRegionNameVariants(user.effectiveRegion) };
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        displayName: true,
        email: true,
        organization: true,
        company: true,
        localOffice: true,
        sapEmployeeNumber: true,
        adDomainAccount: true,
        positionName: true,
        dutyName: true,
        avatar: true,
        employeeStatusName: true,
        leaderName: true,
        mobilePhone: true,
        imUserId: true,
        isOrganLeader: true,
      },
      take: 30,
      orderBy: { displayName: 'asc' },
    });

    const localResults = sortEmployeeSearchResults(
      users.map(userToMdmShape).filter((r) => !isResigned(r)),
      q,
    );
    return NextResponse.json({ success: true, data: localResults.slice(0, 20) });
  } catch (error) {
    console.error('Local member search failed:', error);
    return NextResponse.json({ success: false, error: publicErrorMessage('Search failed', error) }, { status: 500 });
  }
}
