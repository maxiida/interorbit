'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import { applyPreferencesToDom, usePreferences } from '@/lib/preferences';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'interorbit-sidebar-collapsed';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [preferences] = usePreferences();

  useEffect(() => {
    applyPreferencesToDom(preferences);
  }, [preferences]);

  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true');
    } catch {}
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(sidebarCollapsed));
    } catch {}
  }, [sidebarCollapsed]);

  if (pathname === '/login' || pathname.startsWith('/mobile')) {
    return <>{children}</>;
  }

  const isDashboard = pathname === '/' || pathname === '/ai-analysis' || pathname === '/records' || pathname === '/records/hq' || pathname === '/approvals' || pathname === '/announcements';
  const mainClassName = isDashboard
    ? 'app-main app-main--dashboard app-main--enter'
    : 'app-main app-main--content app-main--enter';

  return (
    <div className="app-shell">
      <Sidebar
        collapsed={sidebarCollapsed}
        onCollapse={() => setSidebarCollapsed(true)}
        onExpand={() => setSidebarCollapsed(false)}
      />
      {/*
        The key makes <main> rebuild on page change, so the entrance animation runs again.
        The animation sits on <main> itself rather than a wrapper div: app-main--dashboard is a flex container,
        and page root elements (.records-shell / .ai-page-shell, etc.) must stay its direct children.
        When only the query string changes (paging, filters) pathname stays the same, so it does not remount.
      */}
      <main key={pathname} className={mainClassName}>{children}</main>
    </div>
  );
}
