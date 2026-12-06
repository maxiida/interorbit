'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { useSession } from 'next-auth/react';
import { AzureLoginButton } from '@/components/AzureAuthButtons';
import Image from 'next/image';
import { Buildings, CaretUpDown, X } from '@phosphor-icons/react';
import LoginSpaceBackground from '@/components/LoginSpaceBackground';
import { MOCK_DEMO_PASSWORD } from '@/lib/mockRole';

type LoginOptions = {
  azureAd: boolean;
  demo: boolean;
  demoUsers: DemoPersona[];
};

type DemoPersona = {
  username: string;
  displayName: string;
  title: string;
  scope: string;
  role: 'HQ' | 'REGION' | 'LOCAL';
  avatar: string;
};

const ROLE_TAG: Record<DemoPersona['role'], string> = { HQ: 'HQ', REGION: 'Region', LOCAL: 'Local' };

function getInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
}

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setAuthenticatedUser, user: legacyUser } = useAuth();
  const { status: nextAuthStatus } = useSession();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Sign-in slots: SSO shows only when the server has it fully configured; without SSO the username/password form opens directly.
  const [loginOptions, setLoginOptions] = useState<LoginOptions | null>(null);
  const ssoEnabled = loginOptions?.azureAd ?? false;
  // Demo mode offers one account per permission level; the card shows one and lets people step through them.
  const demoUsers = loginOptions?.demoUsers ?? [];
  const [personaIndex, setPersonaIndex] = useState(0);
  const [slideClass, setSlideClass] = useState('');
  const [personaPicked, setPersonaPicked] = useState(false);
  const swapTimer = useRef<number | null>(null);
  const demoUser: DemoPersona | null = demoUsers[personaIndex] ?? null;
  // Vertical slide: the current person slides out one way, the next slides in from the other side.
  // Stepping forward moves up, going back to an earlier one moves down. Clicks mid-slide are ignored.
  const pickPersona = (index: number) => {
    if (!demoUsers.length || swapTimer.current) return;
    const next = (index + demoUsers.length) % demoUsers.length;
    if (next === personaIndex) return;
    const dir = index >= personaIndex ? 'up' : 'down';
    setPersonaPicked(true);
    setSlideClass(`is-out-${dir}`);
    swapTimer.current = window.setTimeout(() => {
      setPersonaIndex(next);
      setSlideClass(`is-in-${dir}`);
      swapTimer.current = window.setTimeout(() => {
        setSlideClass('');
        swapTimer.current = null;
      }, 320);
    }, 180);
  };
  useEffect(() => () => { if (swapTimer.current) window.clearTimeout(swapTimer.current); }, []);
  // The account card: the demo account in demo mode, otherwise the company SSO account.
  const accountCard: 'demo' | 'sso' | null = demoUser ? 'demo' : ssoEnabled ? 'sso' : null;
  const passwordOpen = showPassword || (loginOptions !== null && !accountCard);
  const errorParam = searchParams?.get('error') || '';
  const [error, setError] = useState(
    errorParam === 'AccessDenied' ? 'This account does not have access yet. Ask an administrator to enable it'
      : errorParam === 'ServiceUnavailable' ? 'The service is temporarily unavailable. Please try again later'
      : errorParam ? 'The sign-in service hit an error. Please try again later'
      : '',
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/login-options')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled) return;
        setLoginOptions({
          azureAd: Boolean(data?.azureAd),
          demo: Boolean(data?.demo),
          demoUsers: Array.isArray(data?.demoUsers) ? data.demoUsers : [],
        });
      })
      .catch(() => { if (!cancelled) setLoginOptions({ azureAd: false, demo: false, demoUsers: [] }); });
    return () => { cancelled = true; };
  }, []);

  // AAD When the sign-in flow fails (landing back on the login page with an error parameter), clear the leftover NextAuth temporary
  // cookie(state/pkce/nonce, etc.), so the next sign-in does not hit OAuthCallback again because of stale cookies.
  // Reuses the existing prepare-aad-login endpoint, so users no longer need to delete cookies by hand.
  useEffect(() => {
    if (!errorParam) return;
    fetch('/api/local-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'prepare-aad-login' }),
    }).catch(() => {});
  }, [errorParam]);

  useEffect(() => {
    if (legacyUser) {
      router.replace('/');
      return;
    }
    if (nextAuthStatus !== 'authenticated') return;
    // AAD authenticated ≠ a usable server session (getSession is null when the account is not enabled or the DB is down).
    // Confirm the server session before redirecting, or it loops forever between /login and protected pages.
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/local-auth');
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (cancelled) return;
        if (data?.user) {
          router.replace('/');
        } else {
          setError('Sign-in did not complete: the account may not have Interorbit access, or the service is temporarily unavailable. Try again later or contact an administrator');
        }
      } catch {
        if (!cancelled) setError('The service is temporarily unavailable. Try again later.');
      }
    })();
    return () => { cancelled = true; };
  }, [nextAuthStatus, legacyUser, router]);

  const signInWith = async (credentials: { username: string; password: string }) => {
    setError('');
    setLoading(true);
    try {
      const response = await fetch('/api/local-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Sign-in failed');
        return;
      }
      if (data.user) {
        setAuthenticatedUser(data.user);
      }
    } catch {
      setError('Network error. Try again.');
    } finally {
      setLoading(false);
    }
  };

  // Ease the wrapper between the two panes' heights. Height stays automatic otherwise (errors, resizes).
  const panesRef = useRef<HTMLDivElement>(null);
  const switchPane = (toPassword: boolean) => {
    const wrap = panesRef.current;
    const from = wrap?.offsetHeight ?? 0;
    setShowPassword(toPassword);
    setError('');
    if (!wrap) return;
    wrap.style.height = `${from}px`;
    requestAnimationFrame(() => {
      const next = wrap.querySelector<HTMLElement>('.login-pane:not(.login-pane--hidden)');
      if (!next) return;
      wrap.style.height = `${next.offsetHeight}px`;
      window.setTimeout(() => {
        wrap.style.height = '';
        if (toPassword) next.querySelector('input')?.focus();
      }, 400);
    });
  };

  const handleLogin = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void signInWith({ username, password });
  };

  const errorBox = error ? (
    <div className="login-error" role="alert" aria-live="polite">
      {error}
    </div>
  ) : null;

  return (
    <div
      className="login-page-root relative isolate flex h-screen items-center justify-center overflow-hidden"
      style={{ background: '#000105', color: 'white' }}
    >
      <LoginSpaceBackground />

      {/* Hidden until sign-in options load, then fades in once, so the layout never jumps */}
      <div className={`login-panel relative z-10${loginOptions ? ' login-panel--ready' : ''}`}>
        <div className="login-panel-logo">
          <Image
            src="/logo-mark.svg"
            alt=""
            width={26}
            height={26}
            priority
            style={{ height: 26, width: 'auto', objectFit: 'contain' }}
          />
          <span className="login-panel-wordmark">Interorbit</span>
        </div>
        <h1 className="login-panel-slogan">Bring business<br />into orbit.</h1>

        {/* Errors stay outside the panes: they must remain visible whichever pane is showing */}
        {errorBox}

        <div className="login-panes" ref={panesRef}>
          {accountCard && (
            <div className={`login-pane${passwordOpen ? ' login-pane--hidden' : ''}`}>
              <div
                className={`login-account${accountCard === 'demo' && demoUsers.length > 1 ? ' login-account--switchable' : ''}`}
                onClick={accountCard === 'demo' && demoUsers.length > 1 ? () => pickPersona(personaIndex + 1) : undefined}
              >
                {accountCard === 'demo' && demoUser ? (
                  <>
                    <span className="login-account__stage">
                    <span className={`login-account__slide ${slideClass}`}>
                    <span className="login-account__avatar">
                      {demoUser.avatar
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={demoUser.avatar} alt="" />
                        : getInitials(demoUser.displayName)}
                    </span>
                    <span className="login-account__meta">
                      <span className="login-account__name">
                        {demoUser.displayName}
                        <span className={`login-account__tag login-account__tag--${demoUser.role.toLowerCase()}`}>{ROLE_TAG[demoUser.role]}</span>
                      </span>
                      <span className="login-account__sub">{demoUser.scope ? `${demoUser.title} · ${demoUser.scope}` : demoUser.title}</span>
                    </span>
                    </span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="login-account__avatar"><Buildings size={20} weight="fill" /></span>
                    <span className="login-account__meta">
                      <span className="login-account__name">Company account</span>
                      <span className="login-account__sub">Single sign-on (SSO)</span>
                    </span>
                  </>
                )}
                {accountCard === 'demo' && demoUsers.length > 1 ? (
                  <button
                    type="button"
                    className="login-account__dismiss"
                    aria-label="Switch demo account"
                    title="Switch demo account"
                    onClick={(e) => { e.stopPropagation(); pickPersona(personaIndex + 1); }}
                  >
                    <CaretUpDown size={18} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="login-account__dismiss"
                    aria-label="Use a different account"
                    title="Use a different account"
                    onClick={() => switchPane(true)}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {accountCard === 'demo' && demoUsers.length > 1 && (
                <div className={`login-dots${personaPicked ? '' : ' login-dots--nudge'}`} role="tablist" aria-label="Demo accounts">
                  {demoUsers.map((u, i) => (
                    <button
                      key={u.username}
                      type="button"
                      role="tab"
                      aria-selected={i === personaIndex}
                      aria-label={`${u.displayName}, ${ROLE_TAG[u.role]}`}
                      className={`login-dots__dot${i === personaIndex ? ' is-active' : ''}`}
                      onClick={() => pickPersona(i)}
                    />
                  ))}
                </div>
              )}

              {accountCard === 'demo' ? (
                <button
                  type="button"
                  className="btn login-submit-btn"
                  disabled={loading}
                  onClick={() => void signInWith({ username: demoUser?.username ?? 'demo', password: MOCK_DEMO_PASSWORD })}
                >
                  {loading ? 'Signing in...' : 'Continue'}
                </button>
              ) : (
                <AzureLoginButton callbackUrl="/" className="btn login-submit-btn">
                  Continue
                </AzureLoginButton>
              )}

              <button type="button" className="login-link" onClick={() => switchPane(true)}>
                Use password instead
              </button>
            </div>
          )}

          <div className={`login-pane${passwordOpen ? '' : ' login-pane--hidden'}`}>
            <form onSubmit={handleLogin}>
              <div className="form-group">
                <label className="form-label" htmlFor="login-username">Username</label>
                <input
                  id="login-username"
                  type="text"
                  className="form-input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  autoComplete="username"
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="login-password">Password</label>
                <input
                  id="login-password"
                  type="password"
                  className="form-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                />
              </div>
              <button type="submit" className="btn login-submit-btn" disabled={loading}>
                {loading ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
            {accountCard && (
              <button type="button" className="login-link" onClick={() => switchPane(false)}>
                ← Back
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
