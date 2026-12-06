'use client';

import NProgress from 'nprogress';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

NProgress.configure({
  showSpinner: false,
  trickle: true,
  trickleSpeed: 200,
  minimum: 0.08,
  easing: 'ease',
  speed: 300,
});

let pendingCount = 0;

export function startProgress() {
  pendingCount++;
  if (pendingCount === 1) {
    NProgress.start();
  }
}

export function doneProgress() {
  pendingCount = Math.max(0, pendingCount - 1);
  if (pendingCount === 0) {
    NProgress.done();
  }
}

/**
 * Progress feedback for route changes.
 *
 * Data requests go through useProgressFetch, but clicking a nav link does not go through fetch, so between the click and the new page mounting
 * (the RSC round trip + the page's JS chunks on first load) there would be no feedback, and data-heavy pages could sit blank for a second or two.
 * So the bar lights up the moment a link is clicked and is cleared once the route has actually changed (pathname changes).
 *
 * pendingCount shares one NProgress instance with fetch, so "navigate + fetch on arrival" never closes
 * the bar early for each other. routeActive makes sure one navigation counts only once.
 */
let routeActive = false;
let routeTimer: ReturnType<typeof setTimeout> | null = null;

// When navigation is cancelled (a route guard, or the target redirects back), pathname does not change,
// so keep a fallback that stops the bar from hanging at the top forever.
const ROUTE_TIMEOUT_MS = 8000;

function startRoute() {
  if (routeActive) return;
  routeActive = true;
  startProgress();
  routeTimer = setTimeout(endRoute, ROUTE_TIMEOUT_MS);
}

function endRoute() {
  if (!routeActive) return;
  routeActive = false;
  if (routeTimer) {
    clearTimeout(routeTimer);
    routeTimer = null;
  }
  doneProgress();
}

const NPROGRESS_STYLES = `
#nprogress{pointer-events:none}
#nprogress .bar{background:var(--brand-500,#367cf7);position:fixed;z-index:99998;top:0;left:0;width:100%;height:2px}
#nprogress .peg{display:block;position:absolute;right:0;width:100px;height:100%;opacity:1;transform:rotate(3deg) translate(0px,-4px)}
`;

export default function TopProgressBar() {
  const pathname = usePathname();
  const lastPathnameRef = useRef(pathname);
  const isFirstRenderRef = useRef(true);

  // pathname changed = the route has landed
  useEffect(() => {
    lastPathnameRef.current = pathname;
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    endRoute();
  }, [pathname]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      // New window / middle click / right click do not count as in-app navigation
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target as Element | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute('download')) return;
      if (anchor.target && anchor.target !== '_self') return;

      const rawHref = anchor.getAttribute('href') ?? '';
      if (!rawHref || rawHref.startsWith('#')) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Only pathname changes count: query-only changes (paging, filters) are handled by useProgressFetch,
      // and lighting the bar here would never clear because pathname stays the same.
      if (url.pathname === window.location.pathname) return;

      startRoute();
    };

    // Browser back/forward
    const handlePopState = () => {
      if (window.location.pathname === lastPathnameRef.current) return;
      startRoute();
    };

    document.addEventListener('click', handleClick);
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.removeEventListener('click', handleClick);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    return () => {
      routeActive = false;
      if (routeTimer) {
        clearTimeout(routeTimer);
        routeTimer = null;
      }
      pendingCount = 0;
      NProgress.done();
    };
  }, []);

  return <style>{NPROGRESS_STYLES}</style>;
}
