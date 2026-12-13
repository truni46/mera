// Loaded before any test module, so the logger picks up a silent level.
process.env.LOG_LEVEL = 'silent';
// BYOK encryption needs a secret; tests never touch real provider keys.
process.env.BYOK_SECRET ??= 'test-byok-secret';
