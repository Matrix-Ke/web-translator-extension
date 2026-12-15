export function normalizeApiOrigin(value: string): string {
  const url = new URL(value.trim());
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('API URL must use HTTP or HTTPS.');
  url.hash = '';
  url.search = '';
  return url.toString().replace(/\/$/, '');
}

export function originPattern(value: string): string {
  const url = new URL(normalizeApiOrigin(value));
  return `${url.protocol}//${url.host}/*`;
}
