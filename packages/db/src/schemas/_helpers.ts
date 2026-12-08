import { boolean, numeric, timestamp, varchar } from 'drizzle-orm/pg-core';

/** `timestamp` with timezone — the default shape for every timestamp column. */
export const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const varchar255 = (name: string) => varchar(name, { length: 255 });

export const createdAt = () => timestamptz('createdAt').notNull().defaultNow();
export const updatedAt = () =>
  timestamptz('updatedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
export const accessedAt = () =>
  timestamptz('accessedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/**
 * Standard timestamp trio. `isDeleted`/`deletedAt` (below) are separate because
 * only user content that goes through the recycle bin carries them.
 */
export const timestamps = {
  accessedAt: accessedAt(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
};

/**
 * Soft-delete columns for user content. A live row leaves both NULL; a trashed
 * row sets both together. Reads must test `isDeleted IS NOT TRUE`, never `= false`.
 */
export const softDeleteColumns = () => ({
  deletedAt: timestamptz('deletedAt'),
  isDeleted: boolean('isDeleted'),
});

/** Cost/amount column — numeric(20,6) surfaced as a number. */
export const amountNumeric = (name: string) =>
  numeric(name, { mode: 'number', precision: 20, scale: 6 });
