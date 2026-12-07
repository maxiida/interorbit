/**
 * Error text for API responses. Database errors are never echoed: Prisma messages can name the database host,
 * tables and constraint names. Other errors in this codebase are thrown on purpose with text meant for the user,
 * so their message is kept. The full error always goes to the server log at the call site.
 */
export function isDatabaseError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: unknown }).name;
  return (typeof name === 'string' && name.startsWith('PrismaClient')) || 'clientVersion' in error;
}

export function publicErrorMessage(prefix: string, error: unknown): string {
  if (!(error instanceof Error) || isDatabaseError(error) || !error.message) return prefix;
  return `${prefix}: ${error.message}`;
}
