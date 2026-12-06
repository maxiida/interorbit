/**
 * ensure-hq-admin.ts
 *
 * One-off idempotent upsert for the HQ admin account.
 * Safe to run multiple times — never deletes data.
 *
 * Usage:  npm run db:ensure-hq-admin
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const TARGET = {
  id:          'admin',         // employee ID is the primary key (SSO accounts use the username as the ID)
  username:    'admin',
  email:       'admin@example.com',
  displayName: 'Admin',
  role:        'HQ',
  region:      '',
  localOffice: '',
  isActive:    true,
} as const;

async function main() {
  // Find by username OR email so we never create a duplicate.
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { username: TARGET.username },
        { email: TARGET.email },
      ],
    },
    select: { id: true, username: true, email: true, role: true, isActive: true },
  });

  if (existing) {
    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        username:    TARGET.username,
        email:       TARGET.email,
        displayName: TARGET.displayName,
        role:        TARGET.role,
        region:      TARGET.region,
        localOffice: TARGET.localOffice,
        isActive:    TARGET.isActive,
      },
      select: { id: true, username: true, email: true, role: true, isActive: true },
    });
    console.log('✓ Updated existing user:', updated);
  } else {
    // passwordHash is required by schema; SSO users never use it, so use a
    // random non-guessable value rather than a real password.
    const { randomBytes } = await import('crypto');
    const unusableHash = randomBytes(32).toString('hex');

    const created = await prisma.user.create({
      data: {
        id:           TARGET.id,
        username:     TARGET.username,
        passwordHash: unusableHash,
        email:        TARGET.email,
        displayName:  TARGET.displayName,
        role:         TARGET.role,
        region:       TARGET.region,
        localOffice:  TARGET.localOffice,
        isActive:     TARGET.isActive,
      },
      select: { id: true, username: true, email: true, role: true, isActive: true },
    });
    console.log('✓ Created new HQ admin user:', created);
  }
}

main()
  .catch((error) => {
    console.error('✗ ensure-hq-admin failed:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
