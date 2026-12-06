import { NextRequest, NextResponse } from 'next/server';
import { SEGMENT_NAMES } from '@/lib/segments';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';

// GET /api/targets - get the target list dictionary
export async function GET(request: NextRequest) {
  const user = await getSession();
  if (USE_DB && user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (!USE_DB) return NextResponse.json(SEGMENT_NAMES.map((name, i) => ({ id: i + 1, name, isActive: true, sortOrder: i })));
  try {
    const showAll = request.nextUrl.searchParams.get('all') === '1';
    const where = showAll
      ? { name: { not: INSUFFICIENT_INFO_LABEL } }
      : { isActive: true, name: { not: INSUFFICIENT_INFO_LABEL } };
    const targets = await prisma.targetCategory.findMany({
      where,
      orderBy: { sortOrder: 'asc' },
    });
    return NextResponse.json(targets);
  } catch (error) {
    return NextResponse.json({ error: 'Couldn’t load target list: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// POST /api/targets - create a target list item (HQ only)
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const { name } = await request.json();
    const normalizedName = name?.trim();
    if (!normalizedName) return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    if (normalizedName === INSUFFICIENT_INFO_LABEL) {
      return NextResponse.json({ error: '"Insufficient info" cannot be a target list item' }, { status: 400 });
    }

    const maxSort = await prisma.targetCategory.findFirst({ orderBy: { sortOrder: 'desc' } });
    const target = await prisma.targetCategory.create({
      data: { name: normalizedName, sortOrder: (maxSort?.sortOrder || 0) + 1 },
    });
    return NextResponse.json(target, { status: 201 });
  } catch (error: any) {
    if (error?.code === 'P2002') return NextResponse.json({ error: 'This item already exists' }, { status: 400 });
    return NextResponse.json({ error: 'Create failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// PUT /api/targets - update a target list item (HQ only)
export async function PUT(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const { id, name, isActive } = await request.json();
    const normalizedName = typeof name === 'string' ? name.trim() : undefined;
    if (normalizedName === INSUFFICIENT_INFO_LABEL) {
      return NextResponse.json({ error: '"Insufficient info" cannot be a target list item' }, { status: 400 });
    }
    const target = await prisma.targetCategory.update({
      where: { id },
      data: { ...(normalizedName !== undefined && { name: normalizedName }), ...(isActive !== undefined && { isActive }) },
    });
    return NextResponse.json(target);
  } catch (error) {
    return NextResponse.json({ error: 'Couldn’t save changes: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// DELETE /api/targets - delete a target list item (HQ only)
export async function DELETE(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const id = Number(request.nextUrl.searchParams.get('id'));
    if (!id) return NextResponse.json({ error: 'Missing a valid id' }, { status: 400 });

    await prisma.targetCategory.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: 'Couldn’t delete: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
