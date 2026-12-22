import { describe, expect, it } from 'vitest';
import { ToolSourceError } from '@mera/tools';
import {
  buildAuthorizationUrl,
  createCodeChallenge,
  createCodeVerifier,
  exchangeAuthorizationCode,
  getAtlassianAccessibleResources,
  getGoogleScopes,
  GOOGLE_SERVICE_SCOPES,
  JIRA_SCOPES,
  normalizeTokenSet,
  PROVIDERS,
  refreshAccessToken,
  revokeToken,
} from '../oauth';
import { createMockFetch, expectToolErrorCode, jsonResponse, stringBody } from './helpers';

describe('PKCE helpers', () => {
  it('creates URL-safe verifiers with enough entropy', () => {
    const first = createCodeVerifier();
    const second = createCodeVerifier();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(first).not.toBe(second);
  });

  it('derives the S256 challenge for the RFC 7636 vector', () => {
    expect(createCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });
});

describe('buildAuthorizationUrl', () => {
  it('includes Google offline, consent, incremental and PKCE params', () => {
    const url = new URL(
      buildAuthorizationUrl('google', {
        clientId: 'client-1',
        redirectUri: 'https://app.example.com/callback',
        state: 'state-1',
        scopes: getGoogleScopes(['calendar', 'gmail']),
        codeChallenge: 'challenge-1',
        extraParams: { login_hint: 'user@example.com' },
      }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(PROVIDERS.google.authUrl);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('client-1');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.example.com/callback');
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(url.searchParams.get('scope')).toBe(
      [...GOOGLE_SERVICE_SCOPES.calendar, ...GOOGLE_SERVICE_SCOPES.gmail].join(' '),
    );
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('include_granted_scopes')).toBe('true');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('login_hint')).toBe('user@example.com');
  });

  it('includes Atlassian audience and consent params without Google extras', () => {
    const url = new URL(
      buildAuthorizationUrl('atlassian', {
        clientId: 'client-2',
        redirectUri: 'https://app.example.com/callback',
        state: 'state-2',
        scopes: JIRA_SCOPES,
      }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(PROVIDERS.atlassian.authUrl);
    expect(url.searchParams.get('audience')).toBe('api.atlassian.com');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('access_type')).toBeNull();
    expect(url.searchParams.get('include_granted_scopes')).toBeNull();
    expect(url.searchParams.has('code_challenge')).toBe(false);
    expect(url.searchParams.get('scope')).toBe(JIRA_SCOPES.join(' '));
  });

  it('can include Google identity scopes', () => {
    const scopes = getGoogleScopes(['calendar'], { includeIdentity: true });
    expect(scopes).toContain('openid');
    expect(scopes).toContain('https://www.googleapis.com/auth/calendar.events');
  });
});

describe('token exchange', () => {
  it('normalizes an authorization code exchange response', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        scope: 'scope-a scope-b',
        token_type: 'Bearer',
      }),
    );
    const before = Date.now();
    const tokens = await exchangeAuthorizationCode('google', {
      clientId: 'client-1',
      clientSecret: 'top-secret',
      code: 'auth-code',
      redirectUri: 'https://app.example.com/callback',
      codeVerifier: 'verifier-1',
      fetch,
    });

    expect(tokens.accessToken).toBe('access-1');
    expect(tokens.refreshToken).toBe('refresh-1');
    expect(tokens.scope).toBe('scope-a scope-b');
    expect(tokens.tokenType).toBe('Bearer');
    expect(Date.parse(tokens.expiresAt)).toBeGreaterThanOrEqual(before + 3600 * 1000 - 1000);

    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect(request.url).toBe(PROVIDERS.google.tokenUrl);
    expect(request.method).toBe('POST');
    expect(request.headers['content-type']).toContain('application/x-www-form-urlencoded');
    const form = new URLSearchParams(stringBody(request.body));
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code')).toBe('auth-code');
    expect(form.get('code_verifier')).toBe('verifier-1');
    expect(form.get('client_id')).toBe('client-1');
    expect(form.get('client_secret')).toBe('top-secret');
    expect(form.get('redirect_uri')).toBe('https://app.example.com/callback');
  });

  it('preserves the previous refresh token when refresh omits it', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ access_token: 'access-2', expires_in: 7200, token_type: 'bearer' }),
    );
    const refreshed = await refreshAccessToken('atlassian', {
      clientId: 'client-2',
      clientSecret: 'secret-2',
      refreshToken: 'refresh-old',
      fetch,
    });

    expect(refreshed.accessToken).toBe('access-2');
    expect(refreshed.refreshToken).toBe('refresh-old');
    expect(refreshed.tokenType).toBe('bearer');
    const form = new URLSearchParams(stringBody(requests[0]!.body));
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe('refresh-old');
  });

  it('uses a rotated refresh token when the provider returns one', async () => {
    const { fetch } = createMockFetch(() =>
      jsonResponse({ access_token: 'access-3', refresh_token: 'refresh-new', expires_in: 60 }),
    );
    const refreshed = await refreshAccessToken('atlassian', {
      clientId: 'client-2',
      clientSecret: 'secret-2',
      refreshToken: 'refresh-old',
      fetch,
    });
    expect(refreshed.refreshToken).toBe('refresh-new');
  });

  it('defaults expiry and token type for sparse payloads', () => {
    const tokens = normalizeTokenSet(
      { access_token: 'access-4', expires_in: '120' },
      { previousRefreshToken: 'kept' },
    );
    expect(tokens.tokenType).toBe('Bearer');
    expect(tokens.refreshToken).toBe('kept');
    expect(Date.parse(tokens.expiresAt)).toBeGreaterThan(Date.now() + 100_000);
    expect(() => normalizeTokenSet({})).toThrow(ToolSourceError);
  });
});

describe('OAuth error mapping', () => {
  it('maps rate limits, auth failures, server errors and network failures safely', async () => {
    const call = async (status: number, body: unknown) => {
      const { fetch } = createMockFetch(() => jsonResponse(body, status));
      return refreshAccessToken('google', {
        clientId: 'client-1',
        clientSecret: 'super-secret',
        refreshToken: 'old-refresh-token',
        fetch,
      });
    };

    const rateLimited = await expectToolErrorCode(call(429, { error: 'rate_limited' }), 'rate_limit');
    expect(rateLimited).toBeInstanceOf(ToolSourceError);

    const invalidGrant = await expectToolErrorCode(
      call(400, { error: 'invalid_grant', error_description: 'refresh token old-refresh-token revoked' }),
      'authorization',
    );
    expect(invalidGrant.message).toContain('invalid_grant');
    expect(invalidGrant.message).not.toContain('super-secret');
    expect(invalidGrant.message).not.toContain('old-refresh-token');
    expect(JSON.stringify(invalidGrant.details)).not.toContain('old-refresh-token');

    await expectToolErrorCode(call(401, {}), 'authorization');
    await expectToolErrorCode(call(500, { error: 'server_error' }), 'connection');

    const networkFetch = createMockFetch(() => {
      throw new Error('network down');
    });
    const networkError = await expectToolErrorCode(
      refreshAccessToken('atlassian', {
        clientId: 'client-2',
        clientSecret: 'secret-2',
        refreshToken: 'refresh-2',
        fetch: networkFetch.fetch,
      }),
      'connection',
    );
    expect(networkError).toBeInstanceOf(ToolSourceError);
    expect(networkError.message).not.toContain('refresh-2');
  });
});

describe('revokeToken and accessible resources', () => {
  it('posts token revocation for Google and skips providers without revokeUrl', async () => {
    const google = createMockFetch(() => new Response('', { status: 200 }));
    await revokeToken('google', 'token-1', google.fetch);
    expect(google.requests).toHaveLength(1);
    expect(google.requests[0]!.url).toBe(PROVIDERS.google.revokeUrl);
    expect(new URLSearchParams(stringBody(google.requests[0]!.body)).get('token')).toBe('token-1');

    const atlassian = createMockFetch(() => jsonResponse({}));
    await revokeToken('atlassian', 'token-2', atlassian.fetch);
    expect(atlassian.requests).toHaveLength(0);
  });

  it('lists Atlassian accessible resources', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse([
        { id: 'cloud-1', name: 'Acme', url: 'https://acme.atlassian.net', scopes: ['read:jira-work'] },
        { id: 'bad-entry' },
      ]),
    );
    const resources = await getAtlassianAccessibleResources('jira-access', fetch);
    expect(resources).toEqual([
      {
        id: 'cloud-1',
        name: 'Acme',
        url: 'https://acme.atlassian.net',
        scopes: ['read:jira-work'],
      },
    ]);
    expect(requests[0]!.url).toBe(PROVIDERS.atlassian.accessibleResourcesUrl);
    expect(requests[0]!.headers.authorization).toBe('Bearer jira-access');
  });
});
