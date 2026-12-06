import prisma from './prisma';
import { USE_DB } from './db';
import { REGION_ROLE_VALUES } from './userRole';
import { getRegionNameVariants } from './constants';

/**
 * normalizeRole treats REGION / REGION_MANAGER / REGION_USER all as region roles,
 * but REGION_ROLE_VALUES lists only the first two. Querying with it directly would miss REGION_USER accounts,
 * who are region roles in the system yet would never receive approval notifications.
 * This only widens the notification recipients; the permission model itself is unchanged.
 */
const REGION_NOTIFY_ROLES = [...REGION_ROLE_VALUES, 'REGION_USER'];

export async function notifyRegionManagers(
  region: string,
  title: string,
  body: string,
  link: string,
) {
  if (!USE_DB) return;
  try {
    const managers = await prisma.user.findMany({
      where: { role: { in: REGION_NOTIFY_ROLES }, region: { in: getRegionNameVariants(region) }, isActive: true },
      select: { id: true },
    });
    if (managers.length === 0) return;
    await prisma.notification.createMany({
      data: managers.map((m) => ({ userId: m.id, title, body, link })),
    });
  } catch (e) {
    console.error('notifyRegionManagers failed:', e);
  }
}

export async function notifyHQUsers(
  title: string,
  body: string,
  link: string,
) {
  if (!USE_DB) return;
  try {
    const hqUsers = await prisma.user.findMany({
      where: { role: { in: ['HQ', 'BG'] }, isActive: true },
      select: { id: true },
    });
    if (hqUsers.length === 0) return;
    await prisma.notification.createMany({
      data: hqUsers.map((m) => ({ userId: m.id, title, body, link })),
    });
  } catch (e) {
    console.error('notifyHQUsers failed:', e);
  }
}

export async function notifyUser(
  userId: string,
  title: string,
  body: string,
  link: string,
) {
  if (!USE_DB) return;
  try {
    await prisma.notification.create({ data: { userId, title, body, link } });
  } catch (e) {
    console.error('notifyUser failed:', e);
  }
}
