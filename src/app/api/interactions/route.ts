import { relationshipColumnsFromInput } from '@/lib/relationshipPersist';
import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession, buildRecordAccessFilter } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { createMockInteraction, deleteMockInteraction, updateMockInteraction } from '@/lib/mock/runtimeStore';
import { nowLocal, parseLocalDate } from '@/lib/appTime';
import {
  buildInteractionCreateChanges,
  buildInteractionDeleteChanges,
  buildInteractionUpdateChanges,
} from '@/lib/interactionAudit';

async function refreshRecordInteractionSummary(recordId: number) {
  const latestLog = await prisma.interactionLog.findFirst({
    where: { recordId, isDeleted: false },
    orderBy: [{ dateDt: 'desc' }, { date: 'desc' }, { createdAt: 'desc' }],
  });

  const totalInteractions = await prisma.interactionLog.count({
    where: { recordId, isDeleted: false },
  });

  await prisma.prmRecord.update({
    where: { id: recordId },
    data: {
      latestInteractionDate: latestLog?.date || '',
      interactionDateDt: latestLog?.dateDt ?? null,
      latestInteractionRecord: latestLog?.content || '',
      latestInteractionFeedback: latestLog?.feedback || '',
      totalInteractions,
    },
  });
}

// POST /api/interactions - create an interaction
// Permissions: load the record first, then check scope by role; writing interactions on soft-deleted records is not allowed
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const body = await request.json();
    const log = createMockInteraction(body, session?.displayName || 'Demo User');
    if (!log) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    return NextResponse.json(log, { status: 201 });
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const body = await request.json();
    const { recordId, date, type, content, feedback } = body;

    if (!recordId || !date || !content || !feedback) {
      return NextResponse.json(
        { error: 'Activity time, content, and feedback are all required' },
        { status: 400 },
      );
    }

    // Load the record first
    const record = await prisma.prmRecord.findUnique({ where: { id: recordId } });
    if (!record || record.isDeleted) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }

    // Check scope by role
    const pf = await buildRecordAccessFilter(user);
    const accessible = await prisma.prmRecord.count({ where: { id: record.id, ...pf } });
    if (!accessible) {
      return NextResponse.json({ error: 'You do not have permission to add activities to this record' }, { status: 403 });
    }

    const dateDt = parseLocalDate(date);

    const typeValue = type || 'Call';
    const feedbackValue = feedback || '';

    const log = await prisma.$transaction(async (tx) => {
      const created = await tx.interactionLog.create({
        data: {
          recordId,
          date,
          dateDt,
          type: typeValue,
          content,
          feedback: feedbackValue,
          createdBy: user.id,
        },
      });

      await tx.interactionLogAudit.create({
        data: {
          interactionLogId: created.id,
          recordId,
          action: 'CREATE',
          changedBy: user.id,
          changes: JSON.stringify(buildInteractionCreateChanges({
            date,
            type: typeValue,
            content,
            feedback: feedbackValue,
          })),
        },
      });

      return created;
    });

    // Update the summary on the main table
    await refreshRecordInteractionSummary(recordId);

    // Optional next step logged with the activity
    if (typeof body.nextStep === 'string' && body.nextStep.trim()) {
      await prisma.prmRecord.update({
        where: { id: recordId },
        data: relationshipColumnsFromInput({ nextStep: body.nextStep.trim(), nextStepDue: String(body.nextStepDue || '') }, null, ''),
      });
    }

    return NextResponse.json({ ...log, createdByName: user.displayName || user.id }, { status: 201 });
  } catch (error) {
    console.error('Failed to create interaction:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t create activity', error) }, { status: 500 });
  }
}

// PUT /api/interactions - edit an interaction
// Permissions: load the interaction and its record, then check scope by role
export async function PUT(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const body = await request.json();
    const log = updateMockInteraction(body);
    if (!log) return NextResponse.json({ error: 'Activity not found' }, { status: 404 });
    return NextResponse.json(log);
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const body = await request.json();
    const { id, date, type, content, feedback } = body;

    if (!id || !date || !content || !feedback) {
      return NextResponse.json(
        { error: 'Activity time, content, and feedback are all required' },
        { status: 400 },
      );
    }

    const existingLog = await prisma.interactionLog.findUnique({
      where: { id: Number(id) },
      include: { record: true },
    });

    if (!existingLog || existingLog.isDeleted || !existingLog.record || existingLog.record.isDeleted) {
      return NextResponse.json({ error: 'Activity not found' }, { status: 404 });
    }

    const pf = await buildRecordAccessFilter(user);
    const accessible = await prisma.prmRecord.count({ where: { id: existingLog.record.id, ...pf } });
    if (!accessible) {
      return NextResponse.json({ error: 'You do not have permission to edit this activity' }, { status: 403 });
    }

    const dateDt = parseLocalDate(date);
    const typeValue = type || 'Call';
    const feedbackValue = feedback || '';
    const changes = buildInteractionUpdateChanges(existingLog, {
      date,
      type: typeValue,
      content,
      feedback: feedbackValue,
    });

    const log = await prisma.$transaction(async (tx) => {
      const updated = await tx.interactionLog.update({
        where: { id: Number(id) },
        data: {
          date,
          dateDt,
          type: typeValue,
          content,
          feedback: feedbackValue,
          updatedBy: user.id,
          updatedAt: nowLocal(),
        },
      });

      if (Object.keys(changes).length > 0) {
        await tx.interactionLogAudit.create({
          data: {
            interactionLogId: updated.id,
            recordId: updated.recordId,
            action: 'UPDATE',
            changedBy: user.id,
            changes: JSON.stringify(changes),
          },
        });
      }

      return updated;
    });

    await refreshRecordInteractionSummary(existingLog.recordId);

    return NextResponse.json({ ...log, createdByName: log.createdBy === user.id ? (user.displayName || user.id) : log.createdBy });
  } catch (error) {
    console.error('Failed to update interaction:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t update activity', error) }, { status: 500 });
  }
}

// DELETE /api/interactions - soft-delete an interaction
// Same single-route style as the others: pass the id
export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const log = deleteMockInteraction(Number(body.id));
    if (!log) return NextResponse.json({ error: 'Activity not found' }, { status: 404 });
    return NextResponse.json({ message: 'Deleted' });
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const id = Number(body.id);
    if (!id) {
      return NextResponse.json({ error: 'Missing parameter: id is required' }, { status: 400 });
    }

    const existingLog = await prisma.interactionLog.findUnique({
      where: { id },
      include: { record: true },
    });

    if (!existingLog || existingLog.isDeleted || !existingLog.record || existingLog.record.isDeleted) {
      return NextResponse.json({ error: 'Activity not found' }, { status: 404 });
    }

    const pf = await buildRecordAccessFilter(user);
    const accessible = await prisma.prmRecord.count({ where: { id: existingLog.recordId, ...pf } });
    if (!accessible) {
      return NextResponse.json({ error: 'You do not have permission to delete this activity' }, { status: 403 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.interactionLog.update({
        where: { id },
        data: {
          isDeleted: true,
          deletedAt: nowLocal(),
          deletedBy: user.id,
        },
      });

      await tx.interactionLogAudit.create({
        data: {
          interactionLogId: existingLog.id,
          recordId: existingLog.recordId,
          action: 'DELETE',
          changedBy: user.id,
          changes: JSON.stringify(buildInteractionDeleteChanges(existingLog)),
        },
      });
    });

    await refreshRecordInteractionSummary(existingLog.recordId);

    return NextResponse.json({ message: 'Deleted' });
  } catch (error) {
    console.error('Failed to delete interaction:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t delete activity', error) }, { status: 500 });
  }
}
