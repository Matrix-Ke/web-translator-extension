interface Item { str: string; fontName?: string; transform: number[]; width: number; height: number }
interface Line { text: string; x: number; y: number; end: number; size: number; font?: string; lead?: boolean }

export function isSectionHeading(text: string): boolean {
  return /^(?:Abstract|Introduction|Conclusions?|References|Acknowledg(?:e)?ments)$/i.test(text) ||
    /^(?:(?:\d+|[A-Z])(?:\.\d+)*\.?\s+|Appendix\s+[A-Z]\s+)\p{Lu}.*[^.!?。！？]$/u.test(text);
}

export function isReadingParagraph(text: string): boolean {
  if (isSectionHeading(text) || /(?:\.\s*){4,}/.test(text)) return false;
  // PDF text extraction can split or join words, so count prose characters.
  const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu);
  return (cjk?.length ?? 0) >= 24 || (text.match(/\p{L}/gu)?.length ?? 0) >= 60;
}

// Use the PDF's content order rather than sorting across columns. Keep raised
// characters (units, superscripts) on their baseline and separate wide gaps.
export function paragraphs(items: Item[]): string[] {
  const lines: Line[] = [];
  let row = 0;
  let gaps = 0;
  for (const item of items) {
    const text = item.str.trim();
    const [a, b, , , x, y] = item.transform;
    if (!text || !item.height || Math.abs(b) > Math.abs(a)) continue;
    const prev = lines.at(-1);
    const size = Math.max(prev?.size ?? 0, item.height);
    const sameRow = prev && Math.abs(prev.y - y) < size * .53 && x >= prev.end - size;
    if (!sameRow) {
      // Several widely spaced cells on one baseline usually indicate tabular data.
      if (gaps >= 2) lines.length = row;
      row = lines.length;
      gaps = 0;
    } else if (x - prev.end > size * .85) gaps++;
    if (sameRow && x - prev.end < size * 1.9) {
      if (prev.font && prev.font !== item.fontName && /^\p{Lu}[^.!?:]{2,80}\s\p{Lu}/u.test(prev.text)) {
        prev.lead = true;
      }
      prev.text += (x - prev.end > size * .13 ? ' ' : '') + text;
      prev.end = x + item.width;
      if (item.height > prev.size) {
        prev.y = y;
        prev.size = item.height;
      }
    } else {
      lines.push({ text, x, y, end: x + item.width, size: item.height, font: item.fontName });
    }
  }
  if (gaps >= 2) lines.length = row;

  const blocks: string[] = [];
  let previous: Line | undefined;
  for (const line of lines) {
    const { text, x, y, size } = line;
    const gap = previous ? previous.y - y : 0;
    const continued = previous && !isSectionHeading(text) && !isSectionHeading(previous.text) &&
      gap > size * .65 && gap < size * 1.44 &&
      Math.abs(size - previous.size) < size * .2 && Math.abs(x - previous.x) < size * 2.5 &&
      !(line.lead && /[.!?,:]$/.test(previous.text));
    if (continued) {
      const last = blocks.length - 1;
      const left = blocks[last];
      blocks[last] = /\p{Ll}-$/u.test(left) && /^\p{Ll}/u.test(text)
        ? left.slice(0, -1) + text
        : left + (/\p{Script=Han}$/u.test(left) ? '' : ' ') + text;
    } else blocks.push(text);
    previous = line;
  }
  return blocks.map(text => text.replace(/\s+/g, ' ').trim()).filter(text => {
    if (/^(?:Table\s+\d+[:.]|Algorithm\s+\d+[:.]|\([a-z]\)\s)/i.test(text)) return false;
    if (isSectionHeading(text)) return true;
    const words = text.match(/\p{L}{2,}/gu)?.length ?? 0;
    return words >= 5 || (words >= 3 && /[.?!]$/.test(text)) || (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Hangul}]/gu)?.length ?? 0) >= 6;
  });
}
