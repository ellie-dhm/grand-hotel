/**
 * "https://a.vercel.app/, https://b.com" → ["https://a.vercel.app", "https://b.com"]
 * Browsers send the Origin header without a trailing slash, so a pasted
 * trailing slash would silently break CORS. Strip it here.
 */
export const parseOrigins = (raw: string) =>
  raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
