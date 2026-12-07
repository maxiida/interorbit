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

  // The saved key (from the database or the environment) is only ever sent to the address it was saved for;
  // otherwise anyone who can open this form could point a draft URL at their own server and read the key.
  const saved = await getAiSettings();
  const sameAddress = Boolean(saved.baseUrl) && saved.baseUrl.replace(/\/+$/, '') === draftBaseUrl;
  const apiKey = draftKey || (sameAddress ? saved.apiKey : '');
  if (!apiKey) return NextResponse.json({ ok: false, error: 'Enter the API key for this address' });
  return NextResponse.json(await pingAi({ baseUrl: draftBaseUrl, model: draftModel, apiKey }));
}
