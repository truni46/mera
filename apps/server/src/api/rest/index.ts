import { createRestApp } from '@mera/openapi';
import { db } from '../../db/client';
import { checkDatabase } from '../../modules/system/service';
import { resolveApiKey as resolveKey } from '../../services/apiKey';

/**
 * Public REST `/api/v1`. The app lives in `@mera/openapi`; here it is wired to
 * the host's database and services so the package stays free of DB access.
 */
export const restApp = createRestApp({
  checkDatabase,
  resolveApiKey: (rawKey) => resolveKey(db, rawKey),
});
