import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findPreferences: vi.fn(),
  updatePreferences: vi.fn(),
}));

import { type Database, findPreferences, updatePreferences } from '@mera/db';
import { DEFAULT_SETTINGS } from '@mera/types';
import { getSettings, updateSettings } from '../index';

const db = {} as Database;
const mockedFind = vi.mocked(findPreferences);
const mockedUpdate = vi.mocked(updatePreferences);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('getSettings', () => {
  it('returns the defaults when nothing is stored', async () => {
    mockedFind.mockResolvedValue(null);

    expect(await getSettings(db, 'user-1')).toEqual(DEFAULT_SETTINGS);
  });

  it('merges stored preferences over the defaults', async () => {
    mockedFind.mockResolvedValue({ theme: 'dark', show_timestamps: false });

    expect(await getSettings(db, 'user-1')).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'dark',
      show_timestamps: false,
    });
  });

  it('falls back to the defaults when the read fails', async () => {
    mockedFind.mockRejectedValue(new Error('boom'));

    expect(await getSettings(db, 'user-1')).toEqual(DEFAULT_SETTINGS);
  });
});

describe('updateSettings', () => {
  it('merges the update, persists it and echoes the result', async () => {
    mockedFind.mockResolvedValue({ theme: 'dark' });
    mockedUpdate.mockResolvedValue(undefined);

    const result = await updateSettings(db, 'user-1', {
      theme: 'light-green',
      welcome_message: 'hi',
    });

    expect(result).toEqual({ ...DEFAULT_SETTINGS, theme: 'light-green', welcome_message: 'hi' });
    expect(mockedUpdate).toHaveBeenCalledWith(db, 'user-1', result);
  });
});
