'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { useMockRole } from '@/components/MockRoleContext';
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags';
import AnnouncementsCenter from '@/components/announcements/AnnouncementsCenter';

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { effectiveRole } = useMockRole();
  const role = user?.isMock ? effectiveRole : user?.role;
  const allowed = ANNOUNCEMENTS_ENABLED && role === 'HQ';

  useEffect(() => {
    if (user && !allowed) router.replace('/');
  }, [user, allowed, router]);

  if (!allowed) return null;
  return <AnnouncementsCenter />;
}
