import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { US_REGIONS } from '../src/lib/geo/usStates';

const prisma = new PrismaClient();

// Password for the seeded accounts: SEED_ADMIN_PASSWORD, or a random one printed at the end.
// There is no password screen in the app, so never ship a fixed default.
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || randomBytes(9).toString('base64url');

function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

// Same region list the app uses (src/lib/geo/usStates.ts)
const REGION_LIST = US_REGIONS.map((region) => region.name);

// 12 standard local office departments (shared by every region)
const DEFAULT_ORGS = [
  'Government Affairs',
  'Marketing',
  'Sales',
  'Customer Service',
  'Operations',
  'Partnerships',
  'Finance',
  'Legal & Compliance',
  'Brand & PR',
  'Technology',
  'Investor Relations',
  'Other',
];

async function main() {
  console.log('Clearing all application data from MySQL...');

  await prisma.$transaction([
    prisma.notification.deleteMany(),
    prisma.transferRequest.deleteMany(),
    prisma.updateRequest.deleteMany(),
    prisma.deleteRequest.deleteMany(),
    prisma.relationTag.deleteMany(),
    prisma.interactionLogAudit.deleteMany(),
    prisma.interactionLog.deleteMany(),
    prisma.prmRecord.deleteMany(),
    prisma.announcement.deleteMany(),
    prisma.tag.deleteMany(),
    prisma.targetCategory.deleteMany(),
    prisma.orgDict.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  // ── HQ admin account (sees every region; change the password after first sign-in)
  await prisma.user.create({
    data: {
      id: 'EMP000000',
      username: 'hq_admin',
      passwordHash: hashPassword(ADMIN_PASSWORD),
      displayName: 'HQ Admin',
      role: 'HQ',
      region: '',
      localOffice: '',
      email: null,
      isActive: true,
    },
  });

  // ── Region account (edit the fields below, then run npm run db:seed) ──────
  // ⚠️  Seeding clears all data; run it only when you mean to. Set email to an SSO address to sign in with SSO.
  await prisma.user.create({
    data: {
      id: 'EMP000001',              // employee ID is the primary key
      username: 'region_admin',
      passwordHash: hashPassword(ADMIN_PASSWORD),
      displayName: 'Region Admin',
      role: 'REGION',
      region: 'California',           // region name
      localOffice: '',
      email: null,
      isActive: true,
    },
  });

  // ── OrgDict: every region × 12 standard departments ───────────────────────
  console.log('Writing the region org directory...');
  const orgDictData: { region: string; orgName: string; sortOrder: number }[] = [];
  for (const region of REGION_LIST) {
    DEFAULT_ORGS.forEach((orgName, idx) => {
      orgDictData.push({ region, orgName, sortOrder: idx });
    });
  }
  await prisma.orgDict.createMany({ data: orgDictData });

  const after = {
    users: await prisma.user.count(),
    orgDict: await prisma.orgDict.count(),
  };

  console.log('Counts after clearing:');
  console.table(after);
  console.log('Done: created hq_admin (HQ) and region_admin (California) plus the initial OrgDict data.');
  console.log(`Password for both accounts: ${ADMIN_PASSWORD}${process.env.SEED_ADMIN_PASSWORD ? ' (from SEED_ADMIN_PASSWORD)' : ' (random; save it now)'}`);
}

main()
  .catch((error) => {
    console.error('Clearing failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
