import { loginSchema } from '@ann/shared';
import { type FormEvent, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { homePathForRole } from '../components/ProtectedRoute';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';
import {
  animateSvgStrokeDraw,
  EASE_EDITORIAL,
  gsap,
  prefersReducedMotion,
} from '../lib/motion';

export function LoginPage() {
  const { status, user, login } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pageRef = useRef<HTMLDivElement | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (status === 'authenticated' && user) return;
    if (prefersReducedMotion() || !pageRef.current) return;

    const ctx = gsap.context(() => {
      const paths =
        pageRef.current?.querySelectorAll<SVGGeometryElement>('[data-gsap="login-brand"] svg path') ?? [];
      animateSvgStrokeDraw(paths, { duration: 0.85, stagger: 0.08, delay: 0.05 });

      gsap.from('[data-gsap="login-card"]', {
        y: 14,
        opacity: 0,
        duration: 0.5,
        ease: EASE_EDITORIAL,
        clearProps: 'transform,opacity',
      });
    }, pageRef);

    return () => ctx.revert();
  }, [status, user]);

  useLayoutEffect(() => {
    if (!error || prefersReducedMotion() || !errorRef.current) return;
    const tl = gsap.timeline();
    tl.to(errorRef.current, { x: -6, duration: 0.06 })
      .to(errorRef.current, { x: 6, duration: 0.07 })
      .to(errorRef.current, { x: -4, duration: 0.07 })
      .to(errorRef.current, { x: 4, duration: 0.06 })
      .to(errorRef.current, { x: 0, duration: 0.06, clearProps: 'transform' });
    return () => {
      tl.kill();
    };
  }, [error]);

  if (status === 'authenticated' && user) {
    return <Navigate to={homePathForRole(user.role)} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = loginSchema.safeParse({ username, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter your username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const signedIn = await login(parsed.data);
      navigate(homePathForRole(signedIn.role), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      ref={pageRef}
      className="min-h-screen bg-surface-container text-on-surface flex flex-col justify-center items-center px-5 py-12"
    >
      <main className="w-full max-w-sm flex flex-col items-center">
        <header data-gsap="login-brand" className="flex flex-col items-center text-center mb-9">
          <BrandLogo size="lg" heading />
        </header>

        <section
          data-gsap="login-card"
          className="w-full bg-surface-container-low border border-sand rounded-xl p-6 sm:p-8"
        >
          <div className="mb-6">
            <h2 className="font-headline font-bold text-2xl tracking-tight text-inverse-surface">
              Welcome back
            </h2>
            <p className="font-body text-sm text-on-surface-variant mt-1.5 leading-relaxed">
              Sign in to manage events, seating, and guest check-in.
            </p>
          </div>

          {error && (
            <div
              ref={errorRef}
              role="alert"
              className="mb-4 rounded-lg border border-error/30 bg-status-danger-bg px-3.5 py-2.5 text-sm text-status-danger"
            >
              {error}
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit} noValidate>
            <div>
              <label
                className="block font-label font-medium text-xs tracking-wide text-on-surface mb-1.5"
                htmlFor="username"
              >
                Username
              </label>
              <input
                autoComplete="username"
                className="w-full min-h-[48px] px-3.5 py-2.5 bg-surface-container-lowest border border-outline-variant rounded-lg font-body text-sm text-inverse-surface placeholder:text-outline focus:border-inverse-surface transition-colors"
                id="username"
                name="username"
                placeholder="Enter your username"
                required
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div>
              <label
                className="block font-label font-medium text-xs tracking-wide text-on-surface mb-1.5"
                htmlFor="password"
              >
                Password
              </label>
              <div className="relative">
                <input
                  autoComplete="current-password"
                  className="w-full min-h-[48px] pl-3.5 pr-12 py-2.5 bg-surface-container-lowest border border-outline-variant rounded-lg font-body text-sm text-inverse-surface placeholder:text-outline focus:border-inverse-surface transition-colors"
                  id="password"
                  name="password"
                  placeholder="Enter your password"
                  required
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center justify-center w-12 text-on-surface-variant hover:text-inverse-surface transition-colors rounded-r-lg"
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <div className="pt-2">
              <button
                className="w-full min-h-[48px] bg-inverse-surface text-inverse-primary font-body font-semibold text-sm rounded-lg flex items-center justify-center hover:bg-on-surface active:scale-[0.98] disabled:opacity-60 transition-all"
                disabled={submitting}
                type="submit"
              >
                {submitting ? 'Signing In...' : 'Sign In'}
              </button>
            </div>
          </form>

          <p className="font-body text-xs text-on-surface-variant text-center mt-5 leading-relaxed">
            For authorized admin, leader, and bridesmaid staff only.
          </p>
        </section>

        <footer className="mt-8 text-center">
          <Link
            className="inline-flex items-center justify-center min-h-[44px] px-3 font-body font-medium text-xs text-on-surface-variant hover:text-inverse-surface transition-colors"
            to="/"
          >
            Back to Landing Page
          </Link>
        </footer>
      </main>
    </div>
  );
}
