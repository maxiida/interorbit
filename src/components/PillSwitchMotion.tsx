'use client';

import { useEffect } from 'react';

// Every segmented switch in the app shares one pill look and a thumb that slides to the chosen option.
// The thumb is the container's ::before; this only feeds it the active button's position, so React's DOM is untouched.
const SWITCHES = '.rm-seg, .an3-seg, .records-view-switch, .members-view-switch, .ri-seg, .settings-segment, .dashboard-tabs, .apv-tabs';
const ACTIVE = ':scope > [aria-pressed="true"], :scope > [aria-selected="true"], :scope > [aria-checked="true"], :scope > .dashboard-tab--active';

function sync() {
  document.querySelectorAll<HTMLElement>(SWITCHES).forEach((el) => {
    const on = el.querySelector<HTMLElement>(ACTIVE);
    el.classList.add('pill-switch');
    // No active option (e.g. a page-level tab like Announcements lives outside this switch):
    // keep the thumb where it was and fade it out, instead of sliding it to the left edge.
    el.classList.toggle('pill-switch--idle', !on);
    if (!on) return;
    el.style.setProperty('--thumb-x', `${on.offsetLeft}px`);
    el.style.setProperty('--thumb-w', `${on.offsetWidth}px`);
    // Transitions start only after the first placement, so the thumb does not fly in on page load
    if (on && !el.dataset.ready) requestAnimationFrame(() => { el.dataset.ready = 'true'; });
  });
}

export default function PillSwitchMotion() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-pressed', 'aria-selected', 'aria-checked', 'class'],
    });
    window.addEventListener('resize', schedule);
    document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return null;
}
