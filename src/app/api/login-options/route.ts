import { NextResponse } from 'next/server';
import { refreshDbAvailability } from '@/lib/db';
import { isAzureAdConfigured } from '@/server/integrations/status';
import { DEMO_USERNAMES, DEMO_USERS } from '@/lib/demoUsers';
import { findMockPerson } from '@/lib/mock/people';

export const dynamic = 'force-dynamic';

// GET /api/login-options
// Public: tells the login page which sign-in methods to show.
export async function GET() {
  const useDb = await refreshDbAvailability();
  // Each demo account's job title and avatar come from the same record the rest of the demo shows.
  const demoUsers = useDb ? [] : DEMO_USERNAMES.map((username) => {
    const u = DEMO_USERS[username];
    const person = findMockPerson(u.displayName);
    return {
      username,
      displayName: u.displayName,
      title: person?.positionName ?? u.roleLabel,
      // Appended to the title only where the title alone is ambiguous (a regional director) and the line stays short.
      scope: u.role === 'REGION' ? u.region : '',
      role: u.role,
      avatar: person?.avatar ?? '',
    };
  });
  return NextResponse.json({
    azureAd: isAzureAdConfigured(),
    // Demo mode (no database): show the built-in demo accounts.
    demo: !useDb,
    demoUsers,
  });
}
