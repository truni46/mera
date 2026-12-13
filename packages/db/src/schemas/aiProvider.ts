import { randomUUID } from 'node:crypto';
import { index, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';

import { timestamps } from './_helpers';
import { users } from './user';

/**
 * A user's own provider credential (BYOK). Only the ciphertext and a display
 * hint are stored; the plain key never leaves the request that saved it.
 */
export const aiProviders = pgTable(
  'ai_providers',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    apiKeyEncrypted: text('apiKeyEncrypted').notNull(),
    /** Last characters of the key, safe to show back to its owner. */
    keyHint: text('keyHint').notNull(),
    baseUrl: text('baseUrl'),
    ...timestamps,
  },
  (t) => [
    index('ai_providers_user_id_idx').on(t.userId),
    uniqueIndex('ai_providers_user_provider_unique').on(t.userId, t.provider),
  ],
);

export type AiProviderItem = typeof aiProviders.$inferSelect;
export type NewAiProviderItem = typeof aiProviders.$inferInsert;
