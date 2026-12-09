/** A user memory as the API returns it (dates are ISO strings). */
export interface MemoryRecord {
  id: string;
  title: string | null;
  summary: string | null;
  details: string | null;
  category: string | null;
  type: string | null;
  tags: string[];
  state: string | null;
  userLocked: boolean;
  accessedCount: number;
  lastAccessedAt: string | null;
  capturedAt: string;
  createdAt: string;
  updatedAt: string;
}

/** Per-user memory settings, stored in `user_settings.memory`. */
export interface MemorySettings {
  enabled: boolean;
}

/** Memory is off until the user turns it on. */
export const DEFAULT_MEMORY_SETTINGS: MemorySettings = { enabled: false };

/** One row of the memory review queue / audit log. */
export interface MemoryOperationRecord {
  id: string;
  op: string;
  actor: string;
  state: string;
  confidence: number | null;
  reason: string | null;
  targets: Record<string, unknown> | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
  resolvedAt: string | null;
}
