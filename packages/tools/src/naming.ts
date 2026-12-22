import { createHash } from 'node:crypto';

/** Separator between source id and tool name in a wire name. */
export const WIRE_NAME_SEPARATOR = '____';

const MAX_SEGMENT_LENGTH = 40;
const VALID_SEGMENT = /^[A-Za-z][A-Za-z0-9_-]*$/;

/** Short deterministic hash used when a name segment is invalid or too long. */
export function hashedSegment(value: string): string {
  return `MD5HASH_${createHash('md5').update(value).digest('hex')}`;
}

/** Legible segment when short and safe, otherwise a stable hash. */
export function toolNameSegment(value: string): string {
  if (value.length > 0 && value.length <= MAX_SEGMENT_LENGTH && VALID_SEGMENT.test(value)) {
    return value;
  }
  return hashedSegment(value);
}

/** Wire name `<source>____<tool>`; deterministic for snapshots and runtime. */
export function buildWireName(sourceId: string, toolName: string): string {
  return `${toolNameSegment(sourceId)}${WIRE_NAME_SEPARATOR}${toolNameSegment(toolName)}`;
}

export interface ParsedWireName {
  sourceSegment: string;
  toolSegment: string;
}

export function parseWireName(name: string): ParsedWireName | null {
  const index = name.indexOf(WIRE_NAME_SEPARATOR);
  if (index <= 0) return null;
  const sourceSegment = name.slice(0, index);
  const toolSegment = name.slice(index + WIRE_NAME_SEPARATOR.length);
  if (sourceSegment === '' || toolSegment === '') return null;
  return { sourceSegment, toolSegment };
}
