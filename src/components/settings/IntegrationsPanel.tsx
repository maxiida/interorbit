'use client';

import { useCallback, useEffect, useState } from 'react';
import { CaretRight, CheckCircle, Circle, Lock, PlugsConnected } from '@phosphor-icons/react';
import { InlineLoadingState } from '@/components/StateDisplay';

interface AiSettingsResponse {
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyPreview: string;
  source: 'database' | 'env' | 'none';
  editable: boolean;
}

interface IntegrationVar {
  name: string;
  label: string;
  hint: string;
  set: boolean;
  optional?: boolean;
}

export interface IntegrationItem {
  key: string;
  label: string;
  description: string;
  configured: boolean;
  envVars: string[];
  vars?: IntegrationVar[];
}

/** Loads the integration list once per open Settings window; pages share the result. */
function useIntegrations(refreshKey = 0) {
  const [items, setItems] = useState<IntegrationItem[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/settings/integrations')
      .then(res => (res.ok ? res.json() : Promise.reject(res.status)))
      .then(json => { if (alive) setItems(json.items || []); })
      .catch(() => { if (alive) { setItems([]); setError(true); } });
    return () => { alive = false; };
  }, [refreshKey]);
  return { items, error };
}

function StatusBadge({ on, onText = 'Connected', offText = 'Not connected' }: { on: boolean; onText?: string; offText?: string }) {
  return <span className={`integration-badge${on ? ' integration-badge--on' : ''}`}>{on && <i className="integration-badge__dot" />}{on ? onText : offText}</span>;
}

/** Small colored tile with the service's initials, like the logos in an app store list. */
const INTEGRATION_TILES: Record<string, [string, string]> = {
  ai: ['AI', '#3b4d75'],
  azureAd: ['ID', '#2f5ea8'],
  directory: ['DIR', '#5b4a8a'],
  wecomBot: ['WC', '#1f8f5f'],
  syncJobs: ['JOB', '#7a5a2a'],
  alertEmail: ['@', '#4a5568'],
  system: ['SYS', '#3d4a5c'],
};

function IntegrationTile({ itemKey, on }: { itemKey: string; on: boolean }) {
  const [abbr, color] = INTEGRATION_TILES[itemKey] || [itemKey.slice(0, 2).toUpperCase(), '#4a5568'];
  return <span className={`integration-tile${on ? '' : ' integration-tile--off'}`} style={{ background: color }}>{abbr}</span>;
}

/** Every variable behind one integration: what it is, its name, and whether the server has it. Values are never shown. */
function VarRows({ vars }: { vars: IntegrationVar[] }) {
  return (
    <div className="settings-rows">
      {vars.map(v => (
        <div key={v.name} className="settings-row">
          <div className="settings-row__label">
            <div className="settings-row__title">{v.label}{v.optional && <span className="settings-row__opt">Optional</span>}</div>
            <div className="settings-row__hint">
              <code>{v.name}</code>{v.hint ? ` · ${v.hint}` : ''}
            </div>
          </div>
          <span className={`settings-var-state${v.set ? ' settings-var-state--on' : ''}`}>
            {v.set ? <CheckCircle className="h-3.5 w-3.5" weight="fill" /> : <Circle className="h-3.5 w-3.5" />}
            {v.set ? 'Set' : 'Not set'}
          </span>
        </div>
      ))}
    </div>
  );
}

type TestResult = { ok: true; latencyMs: number; model: string } | { ok: false; error: string };

const SOURCE_LABEL: Record<AiSettingsResponse['source'], string> = {
  database: 'Using the configuration saved here',
  env: 'Using server environment variables',
  none: 'Not configured yet',
};

const PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
];

function AiProviderSection({ onSaved }: { onSaved: () => void }) {
  const [data, setData] = useState<AiSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/settings/ai');
      const json = (await res.json()) as AiSettingsResponse;
      setData(json);
      setBaseUrl(json.baseUrl || '');
      setModel(json.model || '');
      setApiKey('');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading || !data) return <InlineLoadingState message="Loading AI configuration" />;

  const locked = !data.editable;

  const handleTest = async () => {
    setTesting(true);
    setMessage(null);
    try {
      const res = await fetch('/api/settings/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(locked ? {} : { baseUrl, model, apiKey }),
      });
      const result = (await res.json()) as TestResult;
      setMessage(result.ok
        ? { type: 'success', text: `Connected · ${result.model} · ${result.latencyMs} ms` }
        : { type: 'error', text: `Connection failed: ${result.error}` });
    } catch {
      setMessage({ type: 'error', text: 'Connection failed: network error' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/settings/ai', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, model, apiKey }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ type: 'error', text: json.error || 'Couldn’t save' });
        return;
      }
      setMessage({ type: 'success', text: 'Saved. AI features will use the new configuration' });
      await load();
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="integration-card">
      <div className="integration-card-head">
        <div>
          <div className="integration-card-title">AI model</div>
          <div className="integration-card-desc">
            Works with any OpenAI-compatible API (OpenAI, Azure OpenAI, DeepSeek, Ollama, and more).
          </div>
        </div>
        <span className={`integration-badge${data.source !== 'none' ? ' integration-badge--on' : ''}`}>
          {SOURCE_LABEL[data.source]}
        </span>
      </div>

      {locked && (
        <div className="integration-note">
          <Lock className="h-3.5 w-3.5" />
          In the demo environment the AI configuration is managed by the server and cannot be changed here. Once you self-host, you can fill it in here.
        </div>
      )}

      {!locked && (
        <div className="integration-presets">
          {PRESETS.map(preset => (
            <button
              key={preset.label}
              type="button"
              className="integration-preset"
              onClick={() => { setBaseUrl(preset.baseUrl); setModel(preset.model); }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      <div className="integration-form">
        <label className="form-label" htmlFor="ai-base-url">API base URL</label>
        <input
          id="ai-base-url"
          className="form-input"
          value={baseUrl}
          placeholder="https://api.openai.com/v1"
          onChange={e => setBaseUrl(e.target.value)}
          disabled={locked}
        />

        <label className="form-label" htmlFor="ai-model">Model</label>
        <input
          id="ai-model"
          className="form-input"
          value={model}
          placeholder="gpt-4o-mini"
          onChange={e => setModel(e.target.value)}
          disabled={locked}
        />

        <label className="form-label" htmlFor="ai-key">API Key</label>
        <input
          id="ai-key"
          className="form-input"
          type="password"
          autoComplete="off"
          value={apiKey}
          placeholder={data.hasKey ? `Saved ${data.keyPreview}; leave blank to keep it` : 'sk-...'}
          onChange={e => setApiKey(e.target.value)}
          disabled={locked}
        />
      </div>

      {message && <div className={`integration-message integration-message--${message.type}`}>{message.text}</div>}

      <div className="integration-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleTest} disabled={testing}>
          {testing ? 'Testing…' : 'Test connection'}
        </button>
        {!locked && (
          <button type="button" className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        )}
      </div>
    </div>
  );
}

/** All integrations at a glance; each row opens its own page. */
export function IntegrationsOverview({ onOpen }: { onOpen: (key: string) => void }) {
  const { items, error } = useIntegrations();
  return (
    <div className="settings-panel">
      <div className="settings-panel-header">
        <div>
          <div className="settings-panel-title">All integrations</div>
          <div className="settings-panel-desc">Each one is optional. It turns on once its settings are in place, and nothing else breaks while it is off.</div>
        </div>
      </div>
      {!items ? <InlineLoadingState message="Loading integration status" /> : error ? (
        <div className="integration-note"><Lock className="h-3.5 w-3.5" />Only HQ admins can see integration status.</div>
      ) : (
        <div className="settings-rows">
          {items.filter(item => item.key !== 'system').map(item => (
            <button key={item.key} type="button" className="settings-row settings-row--link" onClick={() => onOpen(item.key)}>
              <IntegrationTile itemKey={item.key} on={item.configured} />
              <div className="settings-row__label">
                <div className="settings-row__title">{item.label}</div>
                <div className="settings-row__hint">{item.description}</div>
              </div>
              <StatusBadge on={item.configured} />
              <CaretRight className="h-3.5 w-3.5 settings-row__caret" />
            </button>
          ))}
        </div>
      )}
      <div className="integration-footnote">
        Settings marked with a variable name are read from the server environment; see <code>.env.example</code>.
      </div>
    </div>
  );
}

/** One integration's page: status, what it does, and every setting behind it. */
export function IntegrationDetail({ itemKey }: { itemKey: string }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const { items, error } = useIntegrations(refreshKey);
  const item = items?.find(i => i.key === itemKey);

  return (
    <div className="settings-panel">
      <div className="settings-panel-header">
        {item && <IntegrationTile itemKey={itemKey} on={item.configured} />}
        <div>
          <div className="settings-panel-title settings-panel-title--with-badge">
            {item?.label || (itemKey === 'ai' ? 'AI model' : 'Integration')}
            {item && <StatusBadge on={item.configured} onText={itemKey === 'system' ? 'Ready' : 'Connected'} offText={itemKey === 'system' ? 'Needs setup' : 'Not connected'} />}
          </div>
          {item && <div className="settings-panel-desc">{item.description}.</div>}
        </div>
      </div>

      {itemKey === 'ai' && (
        <div className="settings-section">
          <AiProviderSection onSaved={() => setRefreshKey(k => k + 1)} />
        </div>
      )}

      {!items ? <InlineLoadingState message="Loading settings" /> : error ? (
        <div className="integration-note"><Lock className="h-3.5 w-3.5" />Only HQ admins can see these settings.</div>
      ) : item?.vars?.length ? (
        <div className="settings-section">
          <div className="integration-section-title">{itemKey === 'ai' ? 'Server environment' : 'Settings'}</div>
          <VarRows vars={item.vars} />
          <div className="integration-footnote">
            Set these on the server (see <code>.env.example</code>), then restart. Values are never shown here.
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function IntegrationsPanel() {
  return <IntegrationsOverview onOpen={() => {}} />;
}
