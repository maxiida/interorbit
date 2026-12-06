'use client';

// HQ relationships view.
// Reuses the relationship list page: the static segment /records/hq wins over the dynamic segment /records/[id],
// and the page detects HQ scope via usePathname and adds scope=hq to API requests.
import RecordsPage from '../page';

export default function HqRecordsPage() {
  return <RecordsPage />;
}
