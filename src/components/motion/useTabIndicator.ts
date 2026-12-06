'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

interface IndicatorBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Adds a sliding highlight to a group of pill-shaped tabs: on switch the highlight slides from the old tab to the new one,
 * instead of one going dark and the other lighting up.
 *
 * The tabs are rounded pills (border-radius 10px / 999px), where a bottom underline does not work,
 * so the background block itself slides.
 *
 * Usage:
 *   const { containerRef, indicatorStyle } = useTabIndicator(activeTab);
 *   <div className="dashboard-tabs io-tabs" ref={containerRef}>
 *     <span className="io-tab-indicator" style={indicatorStyle} aria-hidden="true" />
 *     <button data-active={isActive} className="dashboard-tab ...">…</button>
 *   </div>
 *
 * Uses [data-active="true"] to find the current item, independent of class names; shared by three tab groups.
 */
export function useTabIndicator<T extends HTMLElement>(activeKey: unknown) {
  const containerRef = useRef<T | null>(null);
  const [box, setBox] = useState<IndicatorBox | null>(null);

  const sync = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const active = container.querySelector<HTMLElement>('[data-active="true"]');
    if (!active) {
      setBox(null);
      return;
    }
    setBox({
      left: active.offsetLeft,
      top: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
    });
  }, []);

  // Measure in the layout phase so the highlight does not flash out of place on the first frame
  useLayoutEffect(sync, [sync, activeKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    // tab Tabs wrap (.dashboard-tabs is flex-wrap), so positions must be re-measured whenever the container width changes
    const observer = new ResizeObserver(sync);
    observer.observe(container);
    return () => observer.disconnect();
  }, [sync]);

  const indicatorStyle: CSSProperties = box
    ? { left: box.left, top: box.top, width: box.width, height: box.height, opacity: 1 }
    : { opacity: 0 };

  return { containerRef, indicatorStyle };
}
