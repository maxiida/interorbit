import { NextRequest, NextResponse } from 'next/server';
import { isDatabaseError } from '@/lib/apiErrors';
import { getSession } from '@/lib/auth';
import { clearAiSettings, getAiSettings, isAiSettingsEditable, saveAiSettings } from '@/server/settings/aiSettings';
import { maskSecret } from '@/server/settings/secretBox';

export const dynamic = 'force-dynamic';

async function requireAdmin() {
  const user = await getSession();
  if (!user) return { error: NextResponse.json({ error: 'Not signed in' }, { status: 401 }) };
  if (user.role !== 'HQ') return { error: NextResponse.json({ error: 'Only HQ admins can configure this' }, { status: 403 }) };
  return { user };
}

function isValidUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

// GET /api/settings/ai — current AI provider settings (the key is masked)
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

  const settings = await getAiSettings();
  return NextResponse.json({
    baseUrl: settings.baseUrl,
    model: settings.model,
    hasKey: Boolean(settings.apiKey),
    keyPreview: maskSecret(settings.apiKey),
    source: settings.source,
    editable: isAiSettingsEditable(),
  });
}

// PUT /api/settings/ai — save settings (self-hosted mode only)
export async function PUT(request: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  if (!isAiSettingsEditable() || user.isMock) {
    return NextResponse.json({ error: 'The demo environment does not allow changing the AI configuration' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  if (body?.clear === true) {
    await clearAiSettings();
    return NextResponse.json({ ok: true });
  }

  const baseUrl = String(body?.baseUrl || '').trim().replace(/\/+$/, '');
  const model = String(body?.model || '').trim();
  const apiKey = String(body?.apiKey || '').trim();
  if (!isValidUrl(baseUrl)) return NextResponse.json({ error: 'Invalid API base URL' }, { status: 400 });
  if (!model) return NextResponse.json({ error: 'Enter a model name' }, { status: 400 });

  try {
    await saveAiSettings({ baseUrl, model, apiKey: apiKey || undefined }, user.id);
  } catch (err) {
    if (isDatabaseError(err)) {
      console.error('Failed to save AI settings:', err);
      return NextResponse.json({ error: 'Couldn’t save' }, { status: 500 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Couldn’t save' }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
