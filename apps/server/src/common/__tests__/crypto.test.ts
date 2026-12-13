import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, maskSecret } from '../crypto';

describe('provider key encryption', () => {
  it('round-trips the key without storing it in plaintext', () => {
    const sealed = encryptSecret('sk-test-1234');

    expect(sealed).not.toContain('sk-test-1234');
    expect(decryptSecret(sealed)).toBe('sk-test-1234');
  });

  it('uses a fresh iv for every call', () => {
    expect(encryptSecret('same-key')).not.toBe(encryptSecret('same-key'));
  });

  it('masks all but the last four characters', () => {
    expect(maskSecret('sk-test-1234')).toBe('••••1234');
    expect(maskSecret('abc')).toBe('••••');
  });

  it('rejects a tampered payload', () => {
    const [iv, tag, data] = encryptSecret('secret').split('.');
    const tamperedTag = Buffer.from(tag!, 'base64');
    tamperedTag[0] = tamperedTag[0]! ^ 0xff;

    const tampered = [iv, tamperedTag.toString('base64'), data].join('.');

    expect(() => decryptSecret(tampered)).toThrow();
  });
});
