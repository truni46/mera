import { env, logger } from '@mera/config';
import {
  deleteMissingMarketplaceServers,
  findMarketplaceServer,
  listMarketplaceServers,
  upsertMarketplaceServers,
  type Database,
  type MarketplaceServerInput,
  type MarketplaceServerRow,
} from '@mera/db';
import {
  CURATED_MARKETPLACE_ENTRIES,
  type CuratedMarketplaceEntry,
} from '@mera/connectors';
import { ApiError } from '../../common/errors';
import { installMcpConnector, toSummary, type ConnectorSummary } from '../connector';

export interface MarketplaceRemoteSummary {
  type: string;
  url: string;
}

export interface MarketplacePackageEnvVar {
  name: string;
  description?: string;
  isRequired?: boolean;
  isSecret?: boolean;
}

export interface MarketplacePackageSummary {
  registryType: string;
  identifier: string;
  version?: string;
  runtimeHint?: string;
  transportType: string;
  envVars: MarketplacePackageEnvVar[];
}

export interface MarketplaceServerSummary {
  name: string;
  version: string;
  title: string;
  description: string;
  iconUrl: string | null;
  homepage: string | null;
  repoUrl: string | null;
  remotes: MarketplaceRemoteSummary[];
  packages: MarketplacePackageSummary[];
  categories: string[];
  status: MarketplaceServerRow['status'];
  curated: boolean;
  registryUpdatedAt: string | null;
  syncedAt: string | null;
}

export interface MarketplaceListOptions {
  query?: string;
  category?: string;
  limit?: number;
  offset?: number;
}

export interface MarketplaceSyncResult {
  synced: number;
  removed: number;
  durationMs: number;
}

export interface MarketplaceRegistrySource {
  fetchServers(fetchImpl?: typeof fetch): Promise<MarketplaceServerInput[]>;
}

const MAX_REGISTRY_PAGES = 200;
const REGISTRY_PAGE_SIZE = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseRemotes(value: unknown): MarketplaceRemoteSummary[] {
  if (!Array.isArray(value)) return [];
  const remotes: MarketplaceRemoteSummary[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const type = nonEmptyString(item.type);
    const url = nonEmptyString(item.url);
    if (type === null || url === null || !isHttpUrl(url)) continue;
    if (type !== 'streamable-http' && type !== 'sse' && type !== 'http') continue;
    remotes.push({ type: type === 'http' ? 'streamable-http' : type, url });
  }
  return remotes;
}

function parseEnvVars(value: unknown): MarketplacePackageEnvVar[] {
  if (!Array.isArray(value)) return [];
  const vars: MarketplacePackageEnvVar[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const name = nonEmptyString(item.name);
    if (name === null) continue;
    const description = nonEmptyString(item.description);
    vars.push({
      name,
      ...(description === null ? {} : { description }),
      ...(typeof item.isRequired === 'boolean' ? { isRequired: item.isRequired } : {}),
      ...(typeof item.isSecret === 'boolean' ? { isSecret: item.isSecret } : {}),
    });
  }
  return vars;
}

function parsePackages(value: unknown): MarketplacePackageSummary[] {
  if (!Array.isArray(value)) return [];
  const packages: MarketplacePackageSummary[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const registryType = nonEmptyString(item.registryType);
    const identifier = nonEmptyString(item.identifier);
    if (registryType === null || identifier === null) continue;
    const transport = isRecord(item.transport) ? nonEmptyString(item.transport.type) : null;
    const version = nonEmptyString(item.version);
    const runtimeHint = nonEmptyString(item.runtimeHint);
    packages.push({
      registryType,
      identifier,
      ...(version === null ? {} : { version }),
      ...(runtimeHint === null ? {} : { runtimeHint }),
      transportType: transport ?? 'stdio',
      envVars: parseEnvVars(item.environmentVariables),
    });
  }
  return packages;
}

function parseRegistryTimestamp(meta: Record<string, unknown> | null): Date | null {
  if (meta === null) return null;
  const official = isRecord(meta['io.modelcontextprotocol.registry/official'])
    ? (meta['io.modelcontextprotocol.registry/official'] as Record<string, unknown>)
    : meta;
  const raw = nonEmptyString(official.updatedAt) ?? nonEmptyString(official.publishedAt);
  if (raw === null) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseRegistryStatus(meta: Record<string, unknown> | null): MarketplaceServerRow['status'] {
  if (meta === null) return 'active';
  const official = isRecord(meta['io.modelcontextprotocol.registry/official'])
    ? (meta['io.modelcontextprotocol.registry/official'] as Record<string, unknown>)
    : meta;
  const status = nonEmptyString(official.status);
  if (status === 'deprecated' || status === 'deleted' || status === 'removed') {
    return status === 'deleted' ? 'removed' : status;
  }
  return 'active';
}

function parseRegistryEntry(raw: unknown, syncedAt: Date): MarketplaceServerInput | null {
  if (!isRecord(raw)) return null;
  const server = isRecord(raw.server) ? raw.server : raw;
  const name = nonEmptyString(server.name);
  const version = nonEmptyString(server.version);
  if (name === null || version === null) return null;

  const meta = isRecord(raw._meta) ? raw._meta : isRecord(server._meta) ? server._meta : null;
  const title = nonEmptyString(server.title);
  const description = nonEmptyString(server.description);
  const websiteUrl = nonEmptyString(server.websiteUrl);
  const repository = isRecord(server.repository) ? nonEmptyString(server.repository.url) : null;
  const icons = Array.isArray(server.icons) ? server.icons : [];
  const firstIcon = icons.find((icon) => isRecord(icon) && nonEmptyString(icon.src) !== null);
  const iconUrl = isRecord(firstIcon) ? nonEmptyString(firstIcon.src) : null;

  return {
    name,
    version,
    title,
    description,
    iconUrl,
    homepage: websiteUrl !== null && isHttpUrl(websiteUrl) ? websiteUrl : null,
    repoUrl: repository !== null && isHttpUrl(repository) ? repository : null,
    remotes: parseRemotes(server.remotes) as unknown[],
    packages: parsePackages(server.packages) as unknown[],
    categories: stringArray(server.categories),
    status: parseRegistryStatus(meta),
    registryUpdatedAt: parseRegistryTimestamp(meta),
    syncedAt,
  };
}

/** Read-only source backed by the Official MCP Registry (keyless by default). */
export class OfficialMcpRegistrySource implements MarketplaceRegistrySource {
  constructor(
    private readonly options: {
      registryUrl?: string;
      apiKey?: string;
      pageSize?: number;
      maxPages?: number;
    } = {},
  ) {}

  async fetchServers(fetchImpl: typeof fetch = fetch): Promise<MarketplaceServerInput[]> {
    const baseUrl = (this.options.registryUrl ?? env.mcp.registryUrl).replace(/\/+$/, '');
    const pageSize = this.options.pageSize ?? REGISTRY_PAGE_SIZE;
    const maxPages = this.options.maxPages ?? MAX_REGISTRY_PAGES;
    const apiKey = this.options.apiKey ?? env.mcp.registryApiKey;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (apiKey !== '') headers.authorization = `Bearer ${apiKey}`;

    const syncedAt = new Date();
    const entries: MarketplaceServerInput[] = [];
    let cursor: string | null = null;

    for (let page = 0; page < maxPages; page += 1) {
      const url = new URL(`${baseUrl}/servers`);
      url.searchParams.set('version', 'latest');
      url.searchParams.set('limit', String(pageSize));
      if (cursor !== null) url.searchParams.set('cursor', cursor);

      let response: Response;
      try {
        response = await fetchImpl(url.toString(), {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(20_000),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn({ err: message }, 'MCP registry request failed');
        throw new ApiError(502, 'Could not reach the MCP registry');
      }
      if (!response.ok) {
        const status = response.status;
        await response.body?.cancel().catch((error: unknown) => {
          logger.warn({ err: error }, 'failed to discard MCP registry error body');
        });
        logger.warn({ status }, 'MCP registry returned an error status');
        throw new ApiError(502, `MCP registry request failed (status ${status})`);
      }
      let payload: unknown;
      try {
        payload = (await response.json()) as unknown;
      } catch (error) {
        logger.warn({ err: error }, 'MCP registry returned invalid JSON');
        throw new ApiError(502, 'MCP registry returned an invalid response');
      }
      if (!isRecord(payload)) {
        throw new ApiError(502, 'MCP registry returned an invalid response');
      }
      const rawServers = Array.isArray(payload.servers)
        ? payload.servers
        : Array.isArray(payload.data)
          ? payload.data
          : [];
      for (const raw of rawServers) {
        const entry = parseRegistryEntry(raw, syncedAt);
        if (entry !== null) entries.push(entry);
      }
      const metadata = isRecord(payload.metadata) ? payload.metadata : null;
      const nextCursor = metadata === null ? null : nonEmptyString(metadata.nextCursor);
      if (nextCursor === null || rawServers.length === 0) break;
      cursor = nextCursor;
    }
    return entries;
  }
}

function curatedSummary(entry: CuratedMarketplaceEntry): MarketplaceServerSummary {
  return {
    name: entry.name,
    version: 'curated',
    title: entry.title,
    description: entry.description,
    iconUrl: entry.iconUrl ?? null,
    homepage: entry.homepage ?? null,
    repoUrl: null,
    remotes: entry.remotes.map((remote) => ({ type: remote.type, url: remote.url })),
    packages: [],
    categories: entry.categories ?? [],
    status: 'active',
    curated: true,
    registryUpdatedAt: null,
    syncedAt: null,
  };
}

function rowSummary(row: MarketplaceServerRow): MarketplaceServerSummary {
  return {
    name: row.name,
    version: row.version,
    title: row.title ?? row.name,
    description: row.description ?? '',
    iconUrl: row.iconUrl,
    homepage: row.homepage,
    repoUrl: row.repoUrl,
    remotes: parseRemotes(row.remotes),
    packages: parsePackages(row.packages),
    categories: row.categories,
    status: row.status,
    curated: false,
    registryUpdatedAt: row.registryUpdatedAt === null ? null : row.registryUpdatedAt.toISOString(),
    syncedAt: row.syncedAt.toISOString(),
  };
}

function matchesQuery(entry: MarketplaceServerSummary, query: string): boolean {
  if (query === '') return true;
  const needle = query.toLowerCase();
  return (
    entry.name.toLowerCase().includes(needle) ||
    entry.title.toLowerCase().includes(needle) ||
    entry.description.toLowerCase().includes(needle) ||
    entry.categories.some((category) => category.toLowerCase().includes(needle))
  );
}

/** Lists curated servers first, followed by locally cached registry entries. */
export async function listMarketplaceServersForUser(
  db: Database,
  options: MarketplaceListOptions = {},
): Promise<MarketplaceServerSummary[]> {
  const query = options.query?.trim() ?? '';
  const category = options.category?.trim() ?? '';
  const limit = Math.min(Math.max(options.limit ?? 60, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);

  const curated = CURATED_MARKETPLACE_ENTRIES.map(curatedSummary).filter(
    (entry) =>
      matchesQuery(entry, query) &&
      (category === '' || entry.categories.includes(category)),
  );
  const curatedNames = new Set(curated.map((entry) => entry.name));
  const rows = await listMarketplaceServers(db, {
    ...(query === '' ? {} : { query }),
    ...(category === '' ? {} : { category }),
    limit: limit + offset + curated.length,
  });
  const registry = rows
    .filter((row) => !curatedNames.has(row.name))
    .map(rowSummary);
  return [...curated, ...registry].slice(offset, offset + limit);
}

export interface SyncMarketplaceOptions {
  source?: MarketplaceRegistrySource;
  fetch?: typeof fetch;
}

/** Pulls the full registry snapshot into `marketplace_servers`. */
export async function syncMarketplace(
  db: Database,
  options: SyncMarketplaceOptions = {},
): Promise<MarketplaceSyncResult> {
  const startedAt = Date.now();
  const source = options.source ?? new OfficialMcpRegistrySource();
  const entries = await source.fetchServers(options.fetch);
  await upsertMarketplaceServers(db, entries);
  const removed = await deleteMissingMarketplaceServers(
    db,
    entries.map((entry) => entry.name),
  );
  const result = { synced: entries.length, removed, durationMs: Date.now() - startedAt };
  logger.info(result, 'marketplace synced');
  return result;
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug === '' ? 'server' : slug;
}

export interface InstallMarketplaceInput {
  name: string;
  auth?: 'none' | 'oauth';
  remoteUrl?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  returnTo?: string;
}

export interface InstallMarketplaceResult {
  connector: ConnectorSummary;
  authorizationUrl?: string;
}

function packageCommand(
  pkg: MarketplacePackageSummary,
): { command: string; args: string[] } | null {
  if (pkg.runtimeHint !== undefined) {
    return { command: pkg.runtimeHint, args: [pkg.identifier] };
  }
  if (pkg.registryType === 'npm') return { command: 'npx', args: ['-y', pkg.identifier] };
  if (pkg.registryType === 'pypi') return { command: 'uvx', args: [pkg.identifier] };
  if (pkg.registryType === 'oci') {
    return { command: 'docker', args: ['run', '-i', '--rm', pkg.identifier] };
  }
  return null;
}

/** Installs a marketplace server as a custom MCP connector for the user. */
export async function installMarketplaceServer(
  db: Database,
  userId: string,
  input: InstallMarketplaceInput,
): Promise<InstallMarketplaceResult> {
  const curatedEntry = CURATED_MARKETPLACE_ENTRIES.find((entry) => entry.name === input.name);
  const row = curatedEntry === undefined ? await findMarketplaceServer(db, input.name) : null;
  if (curatedEntry === undefined && row === null) {
    throw new ApiError(404, 'Marketplace server not found');
  }
  const summary =
    curatedEntry !== undefined ? curatedSummary(curatedEntry) : rowSummary(row as MarketplaceServerRow);
  const identifier = `mcp-${slugify(summary.name)}`;

  const remote =
    input.remoteUrl !== undefined
      ? summary.remotes.find((candidate) => candidate.url === input.remoteUrl) ??
        (isHttpUrl(input.remoteUrl) ? { type: 'streamable-http', url: input.remoteUrl } : null)
      : (summary.remotes.find((candidate) => candidate.type === 'streamable-http') ??
        summary.remotes[0] ??
        null);

  if (input.command !== undefined || remote === null) {
    if (input.command !== undefined) {
      const installed = await installMcpConnector(db, userId, {
        name: summary.title,
        identifier,
        transport: 'stdio',
        command: input.command,
        ...(input.args === undefined ? {} : { args: input.args }),
        ...(input.env === undefined ? {} : { env: input.env }),
        marketplaceName: summary.name,
        ...(input.returnTo === undefined ? {} : { returnTo: input.returnTo }),
      });
      return { connector: toSummary(installed.connector) };
    }
    const pkg = summary.packages.find((candidate) => candidate.transportType === 'stdio');
    const derived = pkg === undefined ? null : packageCommand(pkg);
    if (pkg === undefined || derived === null) {
      throw new ApiError(
        422,
        'This MCP server has no remote endpoint or installable stdio package.',
      );
    }
    const installed = await installMcpConnector(db, userId, {
      name: summary.title,
      identifier,
      transport: 'stdio',
      command: derived.command,
      args: derived.args,
      ...(input.env === undefined ? {} : { env: input.env }),
      marketplaceName: summary.name,
      ...(input.returnTo === undefined ? {} : { returnTo: input.returnTo }),
    });
    return { connector: toSummary(installed.connector) };
  }

  const installed = await installMcpConnector(db, userId, {
    name: summary.title,
    identifier,
    transport: 'http',
    url: remote.url,
    ...(input.headers === undefined ? {} : { headers: input.headers }),
    ...(input.auth === undefined ? {} : { auth: input.auth }),
    marketplaceName: summary.name,
    ...(input.returnTo === undefined ? {} : { returnTo: input.returnTo }),
  });
  return {
    connector: toSummary(installed.connector),
    ...(installed.authorizationUrl === undefined
      ? {}
      : { authorizationUrl: installed.authorizationUrl }),
  };
}
