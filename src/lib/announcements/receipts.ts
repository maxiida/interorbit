// Read receipts and replies for announcements.
// With a database they live in announcement_reads / announcement_replies; in demo mode they live in memory
// (reset on server restart) and start with a believable picture so the HQ overview is not empty.

import prisma from '@/lib/prisma';
import { REGION_OPTIONS } from '@/lib/constants';

export interface AnnouncementStat { id: number; read: number; of: number; readRegions: string[]; replies: number }
export interface ReplyItem {
  id: number; announcementId: number; userName: string; region: string; content: string;
  isHandled: boolean; answer: string; createdAt: string;
}
export interface AnnouncementStats {
  items: AnnouncementStat[];
  /** Share of announcements each region has read, 0-100 */
  rateByRegion: Record<string, number>;
  unreadReplies: number;
}

const ALL_REGIONS: string[] = REGION_OPTIONS.map((r: any) => (typeof r === 'string' ? r : r.value ?? r.label ?? r.name)).filter((r: string) => Boolean(r) && r !== 'HQ');

// ── demo store ───────────────────────────────────────────────
type Mem = { reads: { announcementId: number; userId: string; region: string }[]; replies: ReplyItem[]; nextId: number };
const g = globalThis as typeof globalThis & { __announcementMem?: Mem };

function mem(): Mem {
  if (g.__announcementMem) return g.__announcementMem;
  const day = 86_400_000;
  const ago = (d: number, h = 0) => new Date(Date.now() - d * day - h * 3_600_000).toISOString();
  // Seed: which regions have read each demo announcement (8001..8007)
  const readBy: Record<number, number> = { 8001: 9, 8005: 15, 8004: 12, 8002: 15, 8006: 13, 8003: 6, 8007: 10 };
  const reads: Mem['reads'] = [];
  for (const [id, n] of Object.entries(readBy)) {
    ALL_REGIONS.slice(0, n).forEach((region, i) => reads.push({ announcementId: Number(id), userId: `seed-${region}-${i}`, region }));
  }
  g.__announcementMem = {
    reads,
    nextId: 5,
    replies: [
      { id: 1, announcementId: 8004, userName: 'Daniel Brooks', region: 'Texas', content: 'Can utilities that already sit on another region’s list count for us too? Two of ours operate in both Texas and Oklahoma.', isHandled: false, answer: '', createdAt: ago(0, 6) },
      { id: 2, announcementId: 8001, userName: 'Maria Lopez', region: 'Florida', content: 'Three of our overdue contacts left their roles. Transfer requests are in; can approvals be expedited this week?', isHandled: false, answer: '', createdAt: ago(0, 7) },
      { id: 3, announcementId: 8003, userName: 'Kevin O’Neil', region: 'Great Lakes', content: 'Is the end-of-month deadline Dec 31 or the last working day?', isHandled: false, answer: '', createdAt: ago(1, 2) },
      { id: 4, announcementId: 8004, userName: 'Priya Raman', region: 'California', content: 'LA and SF have named owners for their two largest gaps. San Diego will confirm Monday.', isHandled: true, answer: 'Thanks, noted.', createdAt: ago(2) },
    ],
  };
  return g.__announcementMem;
}

const iso = (d: Date) => d.toISOString();

// The demo keeps receipts in memory, so they are capped rather than allowed to grow without limit.
const MAX_DEMO_READS = 5000;
const MAX_DEMO_REPLIES = 500;

export async function markRead(db: boolean, announcementId: number, userId: string, region: string) {
  if (!db) {
    const m = mem();
    if (m.reads.length >= MAX_DEMO_READS) return;
    if (!m.reads.some((r) => r.announcementId === announcementId && r.userId === userId)) m.reads.push({ announcementId, userId, region });
    return;
  }
  // @ts-ignore - model added with the receipts feature
  await prisma.announcementRead.upsert({
    where: { announcementId_userId: { announcementId, userId } },
    create: { announcementId, userId, region },
    update: {},
  });
}

export async function addReply(db: boolean, input: { announcementId: number; userId: string; userName: string; region: string; content: string }) {
  if (!db) {
    const m = mem();
    m.replies.unshift({ id: m.nextId++, announcementId: input.announcementId, userName: input.userName, region: input.region, content: input.content, isHandled: false, answer: '', createdAt: new Date().toISOString() });
    if (m.replies.length > MAX_DEMO_REPLIES) m.replies.length = MAX_DEMO_REPLIES;
    return;
  }
  // @ts-ignore
  await prisma.announcementReply.create({ data: input });
}

export async function listReplies(db: boolean): Promise<ReplyItem[]> {
  if (!db) return [...mem().replies].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // @ts-ignore
  const rows = await prisma.announcementReply.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  return rows.map((r: any) => ({ id: r.id, announcementId: r.announcementId, userName: r.userName, region: r.region, content: r.content, isHandled: r.isHandled, answer: r.answer ?? '', createdAt: iso(r.createdAt) }));
}

export async function answerReply(db: boolean, id: number, answer: string) {
  if (!db) {
    const r = mem().replies.find((x) => x.id === id);
    if (r) { r.isHandled = true; r.answer = answer; }
    return;
  }
  // @ts-ignore
  await prisma.announcementReply.update({ where: { id }, data: { isHandled: true, answer } });
}

/** `targets` maps announcement id to the regions it was sent to (empty list = all regions). */
export async function buildStats(db: boolean, targets: { id: number; regions: string[] }[]): Promise<AnnouncementStats> {
  let reads: { announcementId: number; region: string }[];
  let replies: ReplyItem[];
  if (!db) {
    reads = mem().reads;
  } else {
    // @ts-ignore
    reads = await prisma.announcementRead.findMany({ where: { announcementId: { in: targets.map((t) => t.id) } }, select: { announcementId: true, region: true } });
  }
  replies = await listReplies(db);

  const items = targets.map((t) => {
    const audience = t.regions.length ? t.regions : ALL_REGIONS;
    const regions = new Set(reads.filter((r) => r.announcementId === t.id && audience.includes(r.region)).map((r) => r.region));
    return { id: t.id, read: regions.size, of: audience.length, readRegions: [...regions], replies: replies.filter((r) => r.announcementId === t.id).length };
  });
  const rateByRegion: Record<string, number> = {};
  for (const region of ALL_REGIONS) {
    const mine = items.filter((i) => targets.find((t) => t.id === i.id && (!t.regions.length || t.regions.includes(region))));
    rateByRegion[region] = mine.length ? Math.round((mine.filter((i) => i.readRegions.includes(region)).length / mine.length) * 100) : 0;
  }
  return { items, rateByRegion, unreadReplies: replies.filter((r) => !r.isHandled).length };
}
