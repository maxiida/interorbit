/**
 * Feature flags.
 *
 * Announcements have known limitations:
 * - read state is stored only in the browser's localStorage, so it is lost on another device or after clearing the cache, with no server-side record;
 * - with multi-region targeting, the red dot and the list can disagree, and region users may not be able to clear the red dot;
 * - targeting only goes down to the region level, and @ mentions do not send any notification.
 *
 * So the feature is off by default: the "Announcements" entry points are greyed out and not clickable.
 * Set ANNOUNCEMENTS_ENABLED to true to turn it on.
 * To let HQ toggle it in settings later, just read a server-side setting here; callers do not need to change.
 */
// Demo mode (no database) turns it on so the page has something to show.
export const ANNOUNCEMENTS_ENABLED = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
