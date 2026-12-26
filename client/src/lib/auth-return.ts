/** The sign-in page, with the way back to exactly where the visitor was going. */
export const signInPath = (at: { pathname: string; search: string; hash: string }): string =>
  `/auth?returnTo=${encodeURIComponent(`${at.pathname}${at.search}${at.hash}`)}`;

/** Keep sign-in destinations inside the app and preserve their query/hash. */
export function safeAuthReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(value)) return '/feed';
  try {
    const url = new URL(value, 'https://mazi.invalid');
    if (url.origin !== 'https://mazi.invalid' || url.pathname === '/auth' || url.pathname.startsWith('/auth/')) return '/feed';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/feed';
  }
}
