import { createHash, randomBytes } from 'node:crypto';
import { ToolSourceError } from '@mera/tools';

/** OAuth providers supported natively by Mera connectors. */
export type OAuthProviderId = 'google' | 'atlassian';

export interface OAuthProviderDefinition {
  id: OAuthProviderId;
  authUrl: string;
  tokenUrl: string;
  revokeUrl?: string;
  accessibleResourcesUrl?: string;
}

/** Static OAuth endpoints per provider. */
export const PROVIDERS: Record<OAuthProviderId, OAuthProviderDefinition> = {
  google: {
    id: 'google',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
  },
  atlassian: {
    id: 'atlassian',
    authUrl: 'https://auth.atlassian.com/authorize',
    tokenUrl: 'https://auth.atlassian.com/oauth/token',
    accessibleResourcesUrl: 'https://api.atlassian.com/oauth/token/accessible-resources',
  },
};

/** Google Workspace services that can be requested incrementally. */
export const GOOGLE_SERVICES = ['calendar', 'gmail', 'drive'] as const;
export type GoogleService = (typeof GOOGLE_SERVICES)[number];

/** OAuth scopes for each Google Workspace service. */
export const GOOGLE_SERVICE_SCOPES: Record<GoogleService, readonly string[]> = {
  calendar: [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/calendar.readonly',
  ],
  gmail: [
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/gmail.modify',
  ],
  drive: [
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/drive.file',
  ],
};

/** Identity scopes used to identify the connected Google account. */
export const GOOGLE_IDENTITY_SCOPES: readonly string[] = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
];

/** OAuth scopes required by the Jira connector. */
export const JIRA_SCOPES: readonly string[] = [
  'read:jira-work',
  'write:jira-work',
  'read:jira-user',
  'offline_access',
];

/** Collects deduplicated Google scopes from the selected services. */
export function getGoogleScopes(
  services: readonly GoogleService[] = GOOGLE_SERVICES,
  options: { includeIdentity?: boolean } = {},
): string[] {
  const scopes: string[] = options.includeIdentity === true ? [...GOOGLE_IDENTITY_SCOPES] : [];
  for (const service of services) {
    scopes.push(...GOOGLE_SERVICE_SCOPES[service]);
  }
  return [...new Set(scopes)];
}

/** Provider-neutral token set returned by exchange and refresh calls. */
export interface NormalizedTokenSet {
  accessToken: string;
  refreshToken?: string;
  /** ISO 8601 timestamp when the access token expires. */
  expiresAt: string;
  scope?: string;
  tokenType: string;
}

export interface AuthorizationUrlOptions {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: readonly string[];
  codeChallenge?: string;
  extraParams?: Record<string, string>;
}

/** Generates a high-entropy PKCE code verifier (base64url, 43 characters). */
export function createCodeVerifier(): string {
  return randomBytes(32).toString('base64url');
}

/** Derives the S256 PKCE code challenge for a verifier. */
export function createCodeChallenge(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url');
}

/** Builds the provider authorization URL with PKCE and provider-specific params. */
export function buildAuthorizationUrl(
  provider: OAuthProviderId,
  options: AuthorizationUrlOptions,
): string {
  const definition = PROVIDERS[provider];
  const url = new URL(definition.authUrl);

  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', options.clientId);
  url.searchParams.set('redirect_uri', options.redirectUri);
  url.searchParams.set('scope', options.scopes.join(' '));
  url.searchParams.set('state', options.state);

  if (provider === 'google') {
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
  } else if (provider === 'atlassian') {
    url.searchParams.set('audience', 'api.atlassian.com');
    url.searchParams.set('prompt', 'consent');
  }

  if (options.codeChallenge !== undefined && options.codeChallenge !== '') {
    url.searchParams.set('code_challenge', options.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }

  if (options.extraParams !== undefined) {
    for (const [key, value] of Object.entries(options.extraParams)) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}

interface OAuthErrorPayload {
  error?: unknown;
}

function extractOAuthError(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const error = (payload as OAuthErrorPayload).error;
  if (typeof error === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(error)) return error;
  return undefined;
}

const AUTHORIZATION_ERROR_CODES = new Set([
  'access_denied',
  'expired_token',
  'invalid_client',
  'invalid_grant',
  'invalid_token',
  'unauthorized_client',
]);

/** Maps an OAuth HTTP failure to a safe ToolSourceError without leaking payloads. */
function toOAuthError(status: number, payload: unknown, operation: string): ToolSourceError {
  const oauthError = extractOAuthError(payload);
  const codeSuffix = oauthError === undefined ? '' : ` (${oauthError})`;
  const details: Record<string, unknown> = { status };
  if (oauthError !== undefined) details.oauthError = oauthError;

  if (status === 429) {
    return new ToolSourceError(
      'rate_limit',
      `OAuth ${operation} was rate-limited by the provider${codeSuffix}. Try again later.`,
      { details },
    );
  }
  if (
    status === 401 ||
    status === 403 ||
    (oauthError !== undefined && AUTHORIZATION_ERROR_CODES.has(oauthError))
  ) {
    return new ToolSourceError(
      'authorization',
      `OAuth ${operation} was rejected${codeSuffix}. Reconnect the connector.`,
      { details },
    );
  }
  return new ToolSourceError(
    'connection',
    `OAuth ${operation} failed with HTTP ${status}${codeSuffix}.`,
    { retryable: status >= 500, details },
  );
}

async function fetchWithErrorMapping(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  operation: string,
): Promise<{ response: Response; payload: unknown }> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new ToolSourceError('timeout', `OAuth ${operation} timed out.`);
    }
    throw new ToolSourceError('connection', `Could not reach the OAuth provider during ${operation}.`);
  }

  let payload: unknown;
  try {
    const text = await response.text();
    payload = text === '' ? undefined : (JSON.parse(text) as unknown);
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    throw toOAuthError(response.status, payload, operation);
  }
  return { response, payload };
}

interface RawTokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  token_type?: unknown;
}

const DEFAULT_EXPIRES_IN_SECONDS = 3600;

/**
 * Normalizes a provider token response into a safe token set. When the
 * provider omits refresh_token (common on refresh), the previous value is kept.
 */
export function normalizeTokenSet(
  payload: unknown,
  options: { previousRefreshToken?: string } = {},
): NormalizedTokenSet {
  if (typeof payload !== 'object' || payload === null) {
    throw new ToolSourceError('connection', 'OAuth provider returned an invalid token response.');
  }
  const raw = payload as RawTokenResponse;
  if (typeof raw.access_token !== 'string' || raw.access_token === '') {
    throw new ToolSourceError('connection', 'OAuth provider returned an invalid token response.');
  }

  let expiresInSeconds = DEFAULT_EXPIRES_IN_SECONDS;
  if (typeof raw.expires_in === 'number' && Number.isFinite(raw.expires_in) && raw.expires_in > 0) {
    expiresInSeconds = raw.expires_in;
  } else if (typeof raw.expires_in === 'string') {
    const parsed = Number(raw.expires_in);
    if (Number.isFinite(parsed) && parsed > 0) expiresInSeconds = parsed;
  }

  const refreshToken =
    typeof raw.refresh_token === 'string' && raw.refresh_token !== ''
      ? raw.refresh_token
      : options.previousRefreshToken;

  const tokenSet: NormalizedTokenSet = {
    accessToken: raw.access_token,
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    tokenType:
      typeof raw.token_type === 'string' && raw.token_type !== '' ? raw.token_type : 'Bearer',
  };
  if (refreshToken !== undefined && refreshToken !== '') tokenSet.refreshToken = refreshToken;
  if (typeof raw.scope === 'string' && raw.scope !== '') tokenSet.scope = raw.scope;
  return tokenSet;
}

export interface ExchangeAuthorizationCodeOptions {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
  fetch?: typeof fetch;
}

/** Exchanges an authorization code for tokens using the provider token endpoint. */
export async function exchangeAuthorizationCode(
  provider: OAuthProviderId,
  options: ExchangeAuthorizationCodeOptions,
): Promise<NormalizedTokenSet> {
  const definition = PROVIDERS[provider];
  const fetchImpl = options.fetch ?? fetch;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: options.clientId,
    client_secret: options.clientSecret,
    code: options.code,
    redirect_uri: options.redirectUri,
  });
  if (options.codeVerifier !== undefined && options.codeVerifier !== '') {
    body.set('code_verifier', options.codeVerifier);
  }

  const { payload } = await fetchWithErrorMapping(
    fetchImpl,
    definition.tokenUrl,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
    },
    'token exchange',
  );
  return normalizeTokenSet(payload);
}

export interface RefreshAccessTokenOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fetch?: typeof fetch;
}

/** Refreshes an access token, preserving the existing refresh token when omitted. */
export async function refreshAccessToken(
  provider: OAuthProviderId,
  options: RefreshAccessTokenOptions,
): Promise<NormalizedTokenSet> {
  const definition = PROVIDERS[provider];
  const fetchImpl = options.fetch ?? fetch;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: options.clientId,
    client_secret: options.clientSecret,
    refresh_token: options.refreshToken,
  });

  const { payload } = await fetchWithErrorMapping(
    fetchImpl,
    definition.tokenUrl,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
    },
    'token refresh',
  );
  return normalizeTokenSet(payload, { previousRefreshToken: options.refreshToken });
}

/** Revokes a token when the provider supports revocation (no-op otherwise). */
export async function revokeToken(
  provider: OAuthProviderId,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const definition = PROVIDERS[provider];
  if (definition.revokeUrl === undefined) return;

  const body = new URLSearchParams({ token });
  let response: Response;
  try {
    response = await fetchImpl(definition.revokeUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new ToolSourceError('timeout', 'OAuth token revocation timed out.');
    }
    throw new ToolSourceError('connection', 'Could not reach the OAuth provider to revoke the token.');
  }

  if (!response.ok) {
    let payload: unknown;
    try {
      const text = await response.text();
      payload = text === '' ? undefined : (JSON.parse(text) as unknown);
    } catch {
      payload = undefined;
    }
    throw toOAuthError(response.status, payload, 'token revocation');
  }
}

export interface AtlassianAccessibleResource {
  id: string;
  name: string;
  url: string;
  scopes: string[];
}

/** Lists the Atlassian sites (cloudId + URL) an access token can reach. */
export async function getAtlassianAccessibleResources(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AtlassianAccessibleResource[]> {
  const definition = PROVIDERS.atlassian;
  if (definition.accessibleResourcesUrl === undefined) {
    throw new ToolSourceError('connection', 'Atlassian accessible resources endpoint is not configured.');
  }

  const { payload } = await fetchWithErrorMapping(
    fetchImpl,
    definition.accessibleResourcesUrl,
    {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
      },
    },
    'accessible resources lookup',
  );

  if (!Array.isArray(payload)) {
    throw new ToolSourceError('connection', 'OAuth provider returned an invalid accessible resources response.');
  }

  const resources: AtlassianAccessibleResource[] = [];
  for (const item of payload) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.url !== 'string') continue;
    const scopes = Array.isArray(record.scopes)
      ? record.scopes.filter((scope): scope is string => typeof scope === 'string')
      : [];
    resources.push({
      id: record.id,
      name: typeof record.name === 'string' ? record.name : '',
      url: record.url,
      scopes,
    });
  }
  return resources;
}
