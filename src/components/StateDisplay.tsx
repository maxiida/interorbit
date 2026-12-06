import type { ReactNode } from 'react';

type StateTone = 'default' | 'error';

function StateBody({
  tone = 'default',
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  tone?: StateTone;
  icon?: ReactNode;
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const accentColor = tone === 'error' ? 'var(--error)' : 'var(--brand-400)';
  const iconNode = icon ?? null;

  return (
    <div className="io-state-enter" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
      {iconNode && <span className="io-state-enter__icon">{iconNode}</span>}
      {title && (
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
          {title}
        </div>
      )}
      {description && (
        <div style={{ maxWidth: 360, fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
          {description}
        </div>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onAction}
          style={tone === 'error' ? { borderColor: 'rgba(251, 113, 133, 0.22)', color: accentColor } : undefined}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

function LoadingBody({ message }: { message: string }) {
  return (
    <div className="io-fade-in" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
      <div className="loading-spinner" />
      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{message}</div>
    </div>
  );
}

export function InlineLoadingState({
  message = 'Loading…',
  minHeight,
}: {
  message?: string;
  minHeight?: number | string;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight }}>
      <LoadingBody message={message} />
    </div>
  );
}

export function PageLoadingState({ message = 'Loading…' }: { message?: string }) {
  return (
    <InlineLoadingState message={message} minHeight={320} />
  );
}

export function PageMessageState({
  title,
  description,
  tone = 'default',
  actionLabel,
  onAction,
}: {
  title: string;
  description?: string;
  tone?: StateTone;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 320 }}>
      <StateBody
        tone={tone}
        title={title}
        description={description}
        actionLabel={actionLabel}
        onAction={onAction}
      />
    </div>
  );
}

export function ContentLoadingState({ message = 'Loading…' }: { message?: string }) {
  return (
    <div className="card" style={{ padding: 60 }}>
      <LoadingBody message={message} />
    </div>
  );
}

export function ContentMessageState({
  title,
  description,
  tone = 'default',
  icon,
  actionLabel,
  onAction,
}: {
  title: string;
  description?: string;
  tone?: StateTone;
  icon?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const resolvedIcon = icon ?? (tone === 'error'
    ? <div style={{ fontSize: 18, lineHeight: 1, color: 'var(--error)' }}>!</div>
    : undefined);

  return (
    <div className="card" style={{ padding: 60 }}>
      <StateBody
        tone={tone}
        icon={resolvedIcon}
        title={title}
        description={description}
        actionLabel={actionLabel}
        onAction={onAction}
      />
    </div>
  );
}

export function TableStateRow({
  colSpan,
  mode,
  title,
  description,
}: {
  colSpan: number;
  mode: 'loading' | 'error' | 'empty';
  title?: string;
  description?: string;
}) {
  if (mode === 'loading') {
    return (
      <tr>
        <td colSpan={colSpan} style={{ padding: 40 }}>
          <LoadingBody message={title || 'Loading…'} />
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td colSpan={colSpan} style={{ padding: 40 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{title}</div>
          {description && (
            <div style={{ fontSize: 13, color: mode === 'error' ? 'var(--text-secondary)' : 'var(--text-dim)' }}>
              {description}
            </div>
          )}
        </div>
      </td>
    </tr>
  );
}
