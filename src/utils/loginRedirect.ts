import { useLocation } from 'react-router-dom';

export function loginPath(target: string, register = false) {
  const params = new URLSearchParams({ next: target });
  if (register) params.set('mode', 'register');
  return `/login?${params}`;
}

export function useLoginPath() {
  const { pathname, search, hash } = useLocation();
  return loginPath(pathname + search + hash);
}

export function loginDestination(next: string | null) {
  // eslint-disable-next-line no-control-regex -- Reject control characters in redirect inputs.
  if (!next?.startsWith('/') || next.startsWith('//') || /[\\\u0000-\u0020]/.test(next)) return '/';
  const base = 'https://quantlab.invalid';
  const url = new URL(next, base);
  if (url.origin !== base || /^\/login(?:\/|$)/i.test(url.pathname)) return '/';
  return url.pathname + url.search + url.hash;
}
