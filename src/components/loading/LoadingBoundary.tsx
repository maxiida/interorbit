'use client';

import type { ReactNode } from 'react';
import OrbitLogoLoader from './OrbitLogoLoader';

interface LoadingBoundaryProps {
  loading: boolean;
  hasData?: boolean;
  preserveContent?: boolean;
  fallback?: ReactNode;
  children: ReactNode;
  minHeight?: number | string;
}

export default function LoadingBoundary({
  loading,
  hasData = false,
  preserveContent = true,
  fallback,
  children,
  minHeight,
}: LoadingBoundaryProps) {
  if (loading && !hasData) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: minHeight ?? 320 }}>
        {fallback ?? <OrbitLogoLoader message="Loading…" />}
      </div>
    );
  }

  if (loading && hasData && preserveContent) {
    return (
      <div className="loading-boundary--refreshing">
        {children}
      </div>
    );
  }

  return <>{children}</>;
}
