'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface LoadingButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading: boolean;
  loadingText?: string;
  children: ReactNode;
}

export default function LoadingButton({
  loading,
  loadingText = 'Working…',
  children,
  disabled,
  ...rest
}: LoadingButtonProps) {
  return (
    <button type="button" {...rest} disabled={disabled || loading}>
      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {loading && (
          <span
            className="loading-spinner"
            style={{ width: 14, height: 14, borderWidth: 2, borderTopColor: 'currentColor' }}
          />
        )}
        <span>{loading ? loadingText : children}</span>
      </span>
    </button>
  );
}
