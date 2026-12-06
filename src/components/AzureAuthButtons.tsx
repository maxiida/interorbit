'use client';

import { signIn, signOut, useSession } from 'next-auth/react';

async function resetStaleAuthCookies() {
  try {
    await fetch('/api/local-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'prepare-aad-login' }),
    });
  } catch (error) {
    console.warn('Failed to clear stale auth cookies before Azure AD login', error);
  }
}

export function AzureLoginButton({
  callbackUrl = '/',
  className,
  children,
}: {
  callbackUrl?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={async () => {
        await resetStaleAuthCookies();
        await signIn('azure-ad', { callbackUrl });
      }}
      className={
        className ||
        'inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0078d4] px-5 text-sm font-medium text-white hover:bg-[#106ebe]'
      }
    >
      {children || 'Sign in with your company account'}
    </button>
  );
}

export function AzureLogoutButton({
  callbackUrl = '/login',
  className,
  children,
}: {
  callbackUrl?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => signOut({ callbackUrl })}
      className={
        className ||
        'inline-flex h-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs text-white/70 hover:bg-white/[0.08]'
      }
    >
      {children || 'Sign out'}
    </button>
  );
}

export function SessionIndicator() {
  const { data, status } = useSession();
  if (status === 'loading') return null;
  if (!data?.user) return null;
  const u = data.user as any;
  return (
    <span className="text-xs text-white/60">
      {u.displayName || u.name || u.username} · {u.role}
    </span>
  );
}
