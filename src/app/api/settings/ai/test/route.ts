import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { pingAi } from '@/server/ai/shared/apiClient';
import { getAiSettings, isAiSettingsEditable } from '@/server/settings/aiSettings';

export const dynamic = 'force-dynamic';

// POST /api/settings/ai/test
// Tests the saved configuration, or (self-hosted mode only) a draft from the form.
export async function POST(request: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.role !== 'HQ') return NextResponse.json({ error: 'Only HQ admins can configure this' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const draftBaseUrl = String(body?.baseUrl || '').trim().replace(/\/+$/, '');
  const draftModel = String(body?.model || '').trim();
  const draftKey = String(body?.apiKey || '').trim();

  // The public demo never calls user-supplied URLs.
  const canTestDraft = isAiSettingsEditable() && !user.isMock && Boolean(draftBaseUrl && draftModel);
  if (!canTestDraft) return NextResponse.json(await pingAi());

  const saved = await getAiSettings();
  return NextResponse.json(await pingAi({
    baseUrl: draftBaseUrl,
    model: draftModel,
    apiKey: draftKey || saved.apiKey,
  }));
}
