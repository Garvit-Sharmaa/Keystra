'use client';
import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth, sanitizeNextPath } from '@/hooks/useAuth';
import { ApiError, getApiBase } from '@/lib/api';

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthFailed:             'OAuth sign-in was cancelled or failed. Please try again.',
  InvalidOAuthState:       'OAuth security check expired. Please try signing in again.',
  InvalidOAuthTokens:      'Could not complete OAuth login. Please try again.',
  OAuthProfileFetchFailed: 'Signed in with provider, but failed to load profile. Please retry.',
  OAUTH_EMAIL_UNVERIFIED:  'Please verify your email address on GitHub/Google before linking it to your account.',
};

function AuthInput({
  id, label, type, value, onChange, placeholder, autoComplete,
}: {
  id: string; label: string; type: string; value: string;
  onChange: (v: string) => void; placeholder: string; autoComplete?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="stat-label text-left pl-1">{label}</label>
      <input
        id={id} type={type} value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="w-full bg-surface-2 border border-surface-3 hover:border-violet/40
                   focus:border-violet-light focus:ring-1 focus:ring-violet/30
                   rounded-xl px-4 py-3 font-mono text-sm text-correct placeholder:text-untyped
                   outline-none transition-all duration-150"
      />
    </div>
  );
}

function LoginFormContent() {
  const { login }    = useAuth();
  const searchParams = useSearchParams();
  const nextPath     = sanitizeNextPath(searchParams.get('next'), '/dashboard');
  const queryError   = searchParams.get('error');

  const [email,     setEmail]     = useState('');
  const [password,  setPassword]  = useState('');
  const [error,     setError]     = useState('');
  const [loading,   setLoading]   = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    setIsDesktop(Boolean((window as unknown as { __KEYSTRA_DESKTOP__?: boolean }).__KEYSTRA_DESKTOP__));
  }, []);

  useEffect(() => {
    if (queryError) {
      setError(OAUTH_ERROR_MESSAGES[queryError] ?? `Authentication failed (${queryError}). Please try again.`);
    }
  }, [queryError]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password, nextPath);
    } catch (err: any) {
      const isApiError     = err instanceof ApiError || err?.name === 'ApiError';
      const isNetworkError = err instanceof TypeError && err.message.includes('fetch');

      if (isApiError) {
        setError(err.message);
      } else if (isNetworkError) {
        setError('Network Error: Cannot reach the Keystra server. Please try again.');
      } else {
        setError(err?.message || 'Login failed. Try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass rounded-2xl p-8 flex flex-col gap-6 animate-fade-in">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-correct">Welcome back</h1>
        <p className="text-muted text-sm">Sign in to track your progress and compete.</p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <AuthInput id="email" label="Email" type="email" value={email}
          onChange={setEmail} placeholder="you@example.com" autoComplete="email" />
        <AuthInput id="password" label="Password" type="password" value={password}
          onChange={setPassword} placeholder="••••••••" autoComplete="current-password" />

        {error && (
          <div className="bg-incorrect/10 border border-incorrect/30 text-incorrect
                          text-sm px-4 py-2.5 rounded-xl font-mono" role="alert">
            {error}
          </div>
        )}

        <button
          id="login-submit"
          type="submit"
          disabled={loading || !email || !password}
          className="mt-2 w-full bg-violet hover:bg-violet/85 disabled:opacity-50
                     disabled:cursor-not-allowed text-white font-semibold py-3 rounded-xl
                     transition-all duration-150 active:scale-[0.98] font-mono
                     flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <span className="inline-block w-4 h-4 border-2 border-white/30
                               border-t-white rounded-full animate-spin" />
              Signing in…
            </>
          ) : 'Sign in →'}
        </button>
      </form>

      {!isDesktop && (
        <>
          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-surface-3" />
            <span className="text-untyped text-xs font-mono">or</span>
            <div className="flex-1 h-px bg-surface-3" />
          </div>

          {/* OAuth buttons */}
          <div className="flex gap-3">
            {[
              { label: 'Google', icon: 'G', href: `${getApiBase()}/api/auth/google` },
              { label: 'GitHub', icon: '⌥', href: `${getApiBase()}/api/auth/github` },
            ].map(({ label, icon, href }) => (
              <a
                key={label}
                id={`oauth-${label.toLowerCase()}`}
                href={href}
                className="flex-1 flex items-center justify-center gap-2 bg-surface-2 hover:bg-surface-3 hover:text-correct
                           border border-surface-3 text-muted text-sm font-mono py-2.5 rounded-xl
                           cursor-pointer transition-colors duration-150"
              >
                <span>{icon}</span> {label}
              </a>
            ))}
          </div>
        </>
      )}

      <p className="text-center text-sm text-muted">
        No account?{' '}
        <Link href="/register" className="text-violet-light hover:text-correct
                                          transition-colors underline underline-offset-2">
          Create one →
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="glass rounded-2xl p-8 flex items-center justify-center min-h-[340px]">
        <div className="w-6 h-6 border-2 border-violet/40 border-t-violet rounded-full animate-spin" />
      </div>
    }>
      <LoginFormContent />
    </Suspense>
  );
}
