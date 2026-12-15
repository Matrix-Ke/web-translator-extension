// The browser viewer's current scroll position is not necessarily reflected in its URL.
export function pdfSource(raw: string, title = ''): URL | undefined {
  try {
    const url = new URL(raw);
    if (!['https:', 'http:', 'file:'].includes(url.protocol) || url.username || url.password) return;
    if (/\.pdf\/?$/i.test(url.pathname) || /\.pdf$/i.test(title) ||
        (/(^|\.)arxiv\.org$/i.test(url.hostname) && url.pathname.startsWith('/pdf/')) ||
        /\.pdf$/i.test(url.searchParams.get('file') ?? '')) return url;
  } catch {
    return;
  }
}

export function initialPage(url: URL): number {
  const page = new URLSearchParams(url.hash.slice(1)).get('page') ?? '';
  return /^[1-9]\d*$/.test(page) ? Number(page) : 1;
}
