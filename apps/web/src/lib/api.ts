import type { AuthUser } from '@ann/shared';

let accessToken: string | null = null;
let refreshPromise: Promise<AuthUser | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
  }
}

export async function refreshSession(): Promise<AuthUser | null> {
  // Deduplicate concurrent refresh calls so token rotation does not invalidate siblings.
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        accessToken = null;
        return null;
      }
      const data = (await res.json()) as { accessToken: string; user: AuthUser };
      accessToken = data.accessToken;
      return data.user;
    } catch {
      accessToken = null;
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function rawAuthFetch(
  path: string,
  options: RequestInit,
  retryOnUnauthorized: boolean
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retryOnUnauthorized && !path.startsWith('/api/auth/')) {
    const user = await refreshSession();
    if (user) {
      return rawAuthFetch(path, options, false);
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let details: unknown;
    try {
      const body = (await res.json()) as { error?: string; details?: unknown };
      if (body.error) message = body.error;
      details = body.details;
    } catch {
      // Keep default status message when body is not JSON.
    }
    throw new ApiError(res.status, message, details);
  }

  return res;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryOnUnauthorized = true
): Promise<T> {
  const res = await rawAuthFetch(path, options, retryOnUnauthorized);
  return (await res.json()) as T;
}

export async function apiFetchBlob(
  path: string,
  options: RequestInit = {},
  retryOnUnauthorized = true
): Promise<Blob> {
  const res = await rawAuthFetch(path, options, retryOnUnauthorized);
  return res.blob();
}

export async function downloadAuthFile(path: string, filename: string): Promise<void> {
  const blob = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
