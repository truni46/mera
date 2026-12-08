import type { Chunk, ChunkOptions } from './types';

/** Breaks a paragraph too large for one chunk into `size`-bounded pieces. */
function splitOversized(text: string, size: number): string[] {
  const pieces: string[] = [];
  for (const line of text.split('\n')) {
    for (let start = 0; start < line.length; start += size) {
      pieces.push(line.slice(start, start + size));
    }
  }
  return pieces;
}

/** Paragraph-level pieces, each no longer than `size`. */
function toPieces(content: string, size: number): string[] {
  const pieces: string[] = [];
  for (const paragraph of content.split(/\n{2,}/)) {
    const trimmed = paragraph.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.length <= size) pieces.push(trimmed);
    else pieces.push(...splitOversized(trimmed, size));
  }
  return pieces;
}

/**
 * Splits text into overlapping, size-bounded chunks. Paragraphs stay intact when
 * they fit; a chunk that overflows carries the trailing `overlap` characters of the
 * previous one, so a sentence split across the boundary is still retrievable.
 */
export function chunkText(content: string, options: ChunkOptions): Chunk[] {
  const size = Math.max(1, Math.floor(options.size));
  const overlap = Math.max(0, Math.min(Math.floor(options.overlap), size - 1));

  const normalized = content.replaceAll('\r\n', '\n').trim();
  if (normalized.length === 0) return [];

  const texts: string[] = [];
  let buffer = '';

  const flush = () => {
    const text = buffer.trim();
    if (text.length > 0) texts.push(text);
    buffer = '';
  };

  for (const piece of toPieces(normalized, size)) {
    if (buffer.length > 0 && buffer.length + piece.length + 1 > size) {
      // Never let the carried overlap push the next chunk past `size`.
      const room = size - piece.length - 1;
      const carried = overlap > 0 && room > 0 ? buffer.slice(-Math.min(overlap, room)) : '';
      flush();
      buffer = carried.length > 0 ? `${carried}\n${piece}` : piece;
    } else {
      buffer = buffer.length > 0 ? `${buffer}\n${piece}` : piece;
    }
  }
  flush();

  return texts.map((text, index) => ({ index, text }));
}
