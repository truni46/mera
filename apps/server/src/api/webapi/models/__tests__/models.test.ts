import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/aiProvider', () => ({ modelCatalog: vi.fn() }));
vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as aiProvider from '../../../../services/aiProvider';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const AUTH_HEADER = { authorization: 'Bearer test-session' };

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('GET /webapi/models', () => {
  it('requires authentication', async () => {
    const res = await app.request('/webapi/models');

    expect(res.status).toBe(401);
  });

  it('returns every model grouped by provider', async () => {
    vi.mocked(aiProvider.modelCatalog).mockResolvedValue({
      current: { model: 'gpt-4o-mini', provider: 'openai' },
      providers: [
        {
          label: 'OpenAI',
          models: [
            { id: 'gpt-4o-mini', name: 'GPT-4o mini', type: 'chat' },
            {
              id: 'text-embedding-3-small',
              name: 'text-embedding-3-small',
              type: 'embedding',
            },
          ],
          provider: 'openai',
        },
      ],
    });

    const res = await app.request('/webapi/models', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      current: { model: 'gpt-4o-mini', provider: 'openai' },
      providers: [
        {
          label: 'OpenAI',
          models: [
            { id: 'gpt-4o-mini', name: 'GPT-4o mini', type: 'chat' },
            {
              id: 'text-embedding-3-small',
              name: 'text-embedding-3-small',
              type: 'embedding',
            },
          ],
          provider: 'openai',
        },
      ],
    });
    expect(aiProvider.modelCatalog).toHaveBeenCalledWith(expect.anything(), 'user-1');
  });
});
