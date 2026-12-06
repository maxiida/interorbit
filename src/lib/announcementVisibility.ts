import { getRegionNameVariants } from './constants';

/**
 * The single source of truth for announcement visibility.
 *
 * The list API, the sidebar badge and the dashboards all use these rules, so they always agree:
 * - targetRegion holds a comma-separated list for multi-region announcements (e.g. `California,Texas`),
 *   so regions are matched per item, never with a plain `contains` or `=`.
 * - Only published announcements, or scheduled ones whose time has come, are visible.
 * - Expired announcements (expiresAt in the past) are hidden.
 *
 * Note: targetRegion is stored comma-separated with no spaces (written by the client with join(',')); FIND_IN_SET relies on this.
 */

/** "Published, or scheduled and due, and not expired" + role/region match; returns a raw SQL fragment and its parameters in order */
export function buildAnnouncementSqlWhere(opts: {
  /** Filters by region when given; omitted means all regions (HQ view) */
  region?: string;
  /** Filters by targetRole when given; omitted means all roles */
  roles?: string[];
  now: Date;
}): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const parts: string[] = [
    'isActive = 1',
    "status IN ('published', 'scheduled')",
  ];

  parts.push("(status = 'published' OR (status = 'scheduled' AND scheduledAt <= ?))");
  params.push(opts.now);

  parts.push('(expiresAt IS NULL OR expiresAt >= ?)');
  params.push(opts.now);

  if (opts.roles && opts.roles.length > 0) {
    parts.push(`(targetRole IN (${opts.roles.map(() => '?').join(', ')}) OR targetRole = '')`);
    params.push(...opts.roles);
  }

  if (opts.region !== undefined) {
    const variants = getRegionNameVariants(opts.region);
    if (variants.length > 0) {
      const matches = variants.map(() => 'FIND_IN_SET(?, targetRegion) > 0').join(' OR ');
      parts.push(`(targetRegion = '' OR ${matches})`);
      params.push(...variants);
    } else {
      // A user with no region only sees announcements aimed at all regions
      parts.push("targetRegion = ''");
    }
  }

  return { sql: parts.join('\n            AND '), params };
}

/** The Prisma equivalent of buildAnnouncementSqlWhere, used by /api/announcements */
export function buildAnnouncementPrismaFilter(opts: {
  region?: string;
  roles?: string[];
  now: Date;
}): Record<string, unknown>[] {
  const and: Record<string, unknown>[] = [
    {
      OR: [
        { status: 'published' },
        { AND: [{ status: 'scheduled' }, { scheduledAt: { lte: opts.now } }] },
      ],
    },
    {
      OR: [
        { expiresAt: null },
        { expiresAt: { gte: opts.now } },
      ],
    },
  ];

  if (opts.roles && opts.roles.length > 0) {
    and.push({ OR: [{ targetRole: { in: opts.roles } }, { targetRole: '' }] });
  }

  if (opts.region !== undefined) {
    and.push({ OR: buildTargetRegionClauses(opts.region) });
  }

  return and;
}

/**
 * targetRegion is a comma-separated list and Prisma has no FIND_IN_SET, so four positions are covered:
 * alone / first / middle / last. Stricter than a plain contains, so substrings never match by mistake.
 */
function buildTargetRegionClauses(region: string): Record<string, unknown>[] {
  const clauses: Record<string, unknown>[] = [{ targetRegion: '' }];
  for (const name of getRegionNameVariants(region)) {
    clauses.push(
      { targetRegion: name },
      { targetRegion: { startsWith: `${name},` } },
      { targetRegion: { contains: `,${name},` } },
      { targetRegion: { endsWith: `,${name}` } },
    );
  }
  return clauses;
}
