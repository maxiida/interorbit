import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { MOCK_TAGS } from '@/lib/mock/records';

// GET /api/tags - get all tags
export async function GET() {
  const user = await getSession();
  if (USE_DB && user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (!USE_DB) return NextResponse.json(MOCK_TAGS);
  try {
    const tags = await prisma.tag.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    return NextResponse.json(tags);
  } catch (error) {
    return NextResponse.json({ error: 'Couldn’t load tags: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// POST /api/tags - create a tag (HQ only)
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const { name } = await request.json();
    if (!name?.trim()) return NextResponse.json({ error: 'Tag name is required' }, { status: 400 });

    const tag = await prisma.tag.create({ data: { name: name.trim() } });
    return NextResponse.json(tag, { status: 201 });
  } catch (error: any) {
    if (error?.code === 'P2002') return NextResponse.json({ error: 'Tag already exists' }, { status: 400 });
    return NextResponse.json({ error: 'Couldn’t create tag: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// PUT /api/tags - update a tag (HQ only)
export async function PUT(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const { id, name, isActive } = await request.json();
    const tag = await prisma.tag.update({
      where: { id },
      data: { ...(name !== undefined && { name }), ...(isActive !== undefined && { isActive }) },
    });
    return NextResponse.json(tag);
  } catch (error) {
    return NextResponse.json({ error: 'Couldn’t update tag: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// DELETE /api/tags - delete a tag (HQ only)
export async function DELETE(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const { id } = await request.json();
    await prisma.relationTag.deleteMany({ where: { tagId: id } });
    await prisma.tag.delete({ where: { id } });
    return NextResponse.json({ message: 'Deleted' });
  } catch (error) {
    return NextResponse.json({ error: 'Couldn’t delete tag: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
