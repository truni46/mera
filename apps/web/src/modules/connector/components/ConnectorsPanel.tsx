import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Plug, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTRPC } from '@/lib/trpc';

interface CatalogEntry {
  id: string;
  name: string;
  title: string;
  description: string;
  provider: 'google' | 'atlassian';
  icon?: string;
  docsUrl?: string;
  services?: string[];
}

interface ConnectorSummary {
  id: string;
  catalogId: string | null;
  identifier: string;
  name: string;
  kind: 'native' | 'mcp_http' | 'mcp_stdio';
  source: 'catalog' | 'custom';
  config: Record<string, unknown>;
  authType: string;
  status: 'pending_auth' | 'connected' | 'error' | 'disconnected';
  enabled: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
  updatedAt: string;
}

interface ConnectorToolSummary {
  toolName: string;
  displayName: string | null;
  description: string;
  category: 'read' | 'write' | 'delete' | 'other';
  permission: 'auto' | 'needs_approval' | 'disabled';
}

interface OAuthClientSummary {
  provider: 'google' | 'atlassian';
  configured: boolean;
  source: 'user' | 'admin' | null;
  clientId: string | null;
  hasSecret: boolean;
  updatedAt: string | null;
  adminAvailable: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function redirectToAuthorization(authorizationUrl: string): void {
  window.location.href = authorizationUrl;
}

const STATUS_STYLE: Record<ConnectorSummary['status'], string> = {
  connected: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending_auth: 'bg-amber-50 text-amber-700 border-amber-200',
  error: 'bg-red-50 text-red-700 border-red-200',
  disconnected: 'bg-gray-50 text-gray-600 border-gray-200',
};

export default function ConnectorsPanel() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: catalog = [], isLoading: catalogLoading } = useQuery(
    trpc.connector.catalog.queryOptions(),
  );
  const { data: connectors = [], isLoading: connectorsLoading } = useQuery(
    trpc.connector.list.queryOptions(),
  );
  const { data: oauthClients = [] } = useQuery(trpc.connector.oauthClients.queryOptions());

  const invalidateConnectors = () => {
    void queryClient.invalidateQueries(trpc.connector.list.queryFilter());
    void queryClient.invalidateQueries(trpc.connector.oauthClients.queryFilter());
  };

  // The OAuth callback redirects back with `connector=connected|error`; surface it once and clean the URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('connector');
    if (outcome === null) return;
    if (outcome === 'connected') {
      toast.success('Connector connected');
    } else if (outcome === 'error') {
      toast.error(params.get('connector_error') ?? 'OAuth connection failed');
    }
    for (const key of ['connector', 'connectorId', 'connector_error']) params.delete(key);
    const query = params.toString();
    const next = `${window.location.pathname}${query === '' ? '' : `?${query}`}${window.location.hash}`;
    window.history.replaceState(null, '', next);
    invalidateConnectors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startAuth = useMutation(
    trpc.connector.startAuth.mutationOptions({
      onSuccess: (result) => {
        if (result.authorizationUrl) redirectToAuthorization(result.authorizationUrl);
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const startMcpAuth = useMutation(
    trpc.connector.startMcpAuth.mutationOptions({
      onSuccess: (result) => redirectToAuthorization(result.authorizationUrl),
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const sync = useMutation(
    trpc.connector.sync.mutationOptions({
      onSuccess: () => {
        toast.success('Tools refreshed');
        invalidateConnectors();
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const setEnabled = useMutation(
    trpc.connector.setEnabled.mutationOptions({
      onSuccess: () => invalidateConnectors(),
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const disconnect = useMutation(
    trpc.connector.disconnect.mutationOptions({
      onSuccess: () => {
        toast.success('Disconnected');
        invalidateConnectors();
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const remove = useMutation(
    trpc.connector.remove.mutationOptions({
      onSuccess: () => {
        toast.success('Connector removed');
        invalidateConnectors();
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );

  return (
    <div className="space-y-10">
      <section>
        <h3 className="text-text-primary text-base font-semibold">Connectors</h3>
        <p className="text-text-secondary mt-0.5 mb-4 text-sm">
          Connect Google Workspace or Jira with OAuth. Write and delete tools always ask for your
          approval before running.
        </p>
        {catalogLoading ? (
          <p className="text-text-muted text-sm">Loading catalog...</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {catalog.map((entry) => (
              <CatalogCard
                key={entry.id}
                entry={entry as CatalogEntry}
                pending={startAuth.isPending}
                onConnect={(services) =>
                  startAuth.mutate({
                    catalogId: entry.id,
                    ...(services === undefined ? {} : { services }),
                    returnTo: '/settings?tab=connectors',
                  })
                }
              />
            ))}
          </div>
        )}
      </section>

      <section>
        <h3 className="text-text-primary text-base font-semibold">Installed connections</h3>
        <p className="text-text-secondary mt-0.5 mb-4 text-sm">
          Manage status, tools and permissions for your connectors.
        </p>
        {connectorsLoading ? (
          <p className="text-text-muted text-sm">Loading connectors...</p>
        ) : connectors.length === 0 ? (
          <div className="border-border text-text-muted rounded-lg border border-dashed py-8 text-center text-sm">
            No connectors installed yet.
          </div>
        ) : (
          <div className="space-y-3">
            {connectors.map((connector) => (
              <ConnectorRow
                key={connector.id}
                connector={connector}
                syncing={sync.isPending && sync.variables?.connectorId === connector.id}
                connecting={startMcpAuth.isPending}
                onConnect={() => {
                  const nativeEntry = catalog.find(
                    (entry) => entry.id === (connector.catalogId ?? connector.identifier),
                  );
                  if (connector.kind === 'native' && nativeEntry !== undefined) {
                    startAuth.mutate({
                      catalogId: nativeEntry.id,
                      returnTo: '/settings?tab=connectors',
                    });
                  } else {
                    startMcpAuth.mutate({
                      connectorId: connector.id,
                      returnTo: '/settings?tab=connectors',
                    });
                  }
                }}
                onSync={() => sync.mutate({ connectorId: connector.id })}
                onToggleEnabled={(enabled) =>
                  setEnabled.mutate({ connectorId: connector.id, enabled })
                }
                onDisconnect={() => disconnect.mutate({ connectorId: connector.id })}
                onRemove={() => remove.mutate({ connectorId: connector.id })}
              />
            ))}
          </div>
        )}
      </section>

      <CustomMcpForm onInstalled={invalidateConnectors} />

      <section>
        <h3 className="text-text-primary text-base font-semibold">OAuth clients</h3>
        <p className="text-text-secondary mt-0.5 mb-4 text-sm">
          Use your own Google or Atlassian OAuth client. Without an override the deployment default
          client is used when available.
        </p>
        <div className="space-y-3">
          {oauthClients.map((client) => (
            <OAuthClientRow
              key={(client as OAuthClientSummary).provider}
              client={client as OAuthClientSummary}
              onSaved={invalidateConnectors}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function CatalogCard({
  entry,
  pending,
  onConnect,
}: {
  entry: CatalogEntry;
  pending: boolean;
  onConnect: (services?: string[]) => void;
}) {
  const [services, setServices] = useState<string[]>(
    entry.services ?? [],
  );
  const toggleService = (service: string) => {
    setServices((previous) =>
      previous.includes(service)
        ? previous.filter((item) => item !== service)
        : [...previous, service],
    );
  };
  return (
    <div className="border-border flex flex-col rounded-xl border bg-white p-4">
      <div className="flex items-center gap-2.5">
        {entry.icon && (
          <img src={entry.icon} alt="" className="size-5 shrink-0 rounded object-contain" />
        )}
        <h4 className="text-text-primary min-w-0 flex-1 truncate text-sm font-semibold">
          {entry.title}
        </h4>
        {entry.docsUrl && (
          <a
            href={entry.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="text-text-muted hover:text-primary rounded-md p-1"
            aria-label={`${entry.title} docs`}
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
      <p className="text-text-secondary mt-2 flex-1 text-xs leading-relaxed">{entry.description}</p>
      {entry.services && entry.services.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {entry.services.map((service) => (
            <label key={service} className="flex items-center gap-1.5 text-xs capitalize">
              <input
                type="checkbox"
                checked={services.includes(service)}
                onChange={() => toggleService(service)}
              />
              {service}
            </label>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-text-muted text-xs">OAuth 2.0</span>
        <Button
          type="button"
          size="sm"
          disabled={pending || (entry.services !== undefined && services.length === 0)}
          onClick={() =>
            onConnect(entry.services === undefined ? undefined : services)
          }
        >
          <Plug />
          Connect
        </Button>
      </div>
    </div>
  );
}

function ConnectorRow({
  connector,
  syncing,
  connecting,
  onConnect,
  onSync,
  onToggleEnabled,
  onDisconnect,
  onRemove,
}: {
  connector: ConnectorSummary;
  syncing: boolean;
  connecting: boolean;
  onConnect: () => void;
  onSync: () => void;
  onToggleEnabled: (enabled: boolean) => void;
  onDisconnect: () => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const needsConnect =
    connector.status === 'pending_auth' ||
    connector.status === 'error' ||
    connector.status === 'disconnected';
  return (
    <div className="border-border rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-text-primary text-sm font-semibold">{connector.name}</h4>
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] capitalize ${STATUS_STYLE[connector.status]}`}
            >
              {connector.status.replace('_', ' ')}
            </span>
            {!connector.enabled && (
              <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] text-gray-600">
                disabled
              </span>
            )}
            <span className="text-text-muted text-[11px] uppercase">{connector.kind}</span>
          </div>
          {connector.lastError && (
            <p className="mt-1 text-xs text-red-600">{connector.lastError}</p>
          )}
          {connector.lastSyncedAt && (
            <p className="text-text-muted mt-1 text-[11px]">
              Last synced {new Date(connector.lastSyncedAt).toLocaleString()}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {needsConnect && (
            <Button type="button" size="sm" onClick={onConnect} disabled={connecting}>
              <Plug />
              {connector.status === 'pending_auth' ? 'Authorize' : 'Reconnect'}
            </Button>
          )}
          {connector.status === 'connected' && (
            <Button type="button" size="sm" variant="outline" onClick={onSync} disabled={syncing}>
              <RefreshCw className={syncing ? 'animate-spin' : ''} />
              Sync tools
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onToggleEnabled(!connector.enabled)}
          >
            {connector.enabled ? 'Disable' : 'Enable'}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Hide tools' : 'Tools'}
          </Button>
          {connector.status === 'connected' && (
            <Button type="button" size="sm" variant="ghost" onClick={onDisconnect}>
              Disconnect
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
      </div>
      {expanded && <ConnectorTools connectorId={connector.id} />}
    </div>
  );
}

function ConnectorTools({ connectorId }: { connectorId: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: tools = [], isLoading } = useQuery(
    trpc.connector.tools.queryOptions({ connectorId }),
  );
  const updatePermission = useMutation(
    trpc.connector.updateToolPermission.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries(trpc.connector.tools.queryFilter());
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  return (
    <div className="border-border mt-4 space-y-2 border-t pt-3">
      {isLoading ? (
        <p className="text-text-muted text-xs">Loading tools...</p>
      ) : tools.length === 0 ? (
        <p className="text-text-muted text-xs">No tools synced yet.</p>
      ) : (
        (tools as ConnectorToolSummary[]).map((tool) => (
          <div
            key={tool.toolName}
            className="border-border flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="text-text-primary font-mono text-xs font-medium">{tool.toolName}</p>
              <p className="text-text-muted mt-0.5 line-clamp-2 text-xs">{tool.description}</p>
            </div>
            <select
              value={tool.permission}
              disabled={updatePermission.isPending}
              onChange={(event) =>
                updatePermission.mutate({
                  connectorId,
                  toolName: tool.toolName,
                  permission: event.target.value as ConnectorToolSummary['permission'],
                })
              }
              className="border-border rounded-md border bg-white px-2 py-1 text-xs"
            >
              <option value="auto">Auto</option>
              <option value="needs_approval">Needs approval</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
        ))
      )}
    </div>
  );
}

function CustomMcpForm({ onInstalled }: { onInstalled: () => void }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [transport, setTransport] = useState<'http' | 'stdio'>('http');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [useOAuth, setUseOAuth] = useState(false);
  const [headersJson, setHeadersJson] = useState('');
  const [command, setCommand] = useState('');
  const [argsText, setArgsText] = useState('');
  const [envJson, setEnvJson] = useState('');

  const parseJsonObject = (raw: string, label: string): Record<string, string> | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return {};
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`${label} must be a JSON object`);
      }
      const result: Record<string, string> = {};
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string') result[key] = value;
      }
      return result;
    } catch (error) {
      toast.error(`${label}: ${errorMessage(error)}`);
      return null;
    }
  };

  const install = useMutation(
    trpc.connector.installMcp.mutationOptions({
      onSuccess: (result) => {
        onInstalled();
        void queryClient.invalidateQueries(trpc.connector.list.queryFilter());
        if (result.authorizationUrl) {
          redirectToAuthorization(result.authorizationUrl);
          return;
        }
        if (result.connector.status === 'connected') {
          toast.success(`${result.connector.name} connected`);
          setName('');
          setUrl('');
          setHeadersJson('');
          setCommand('');
          setArgsText('');
          setEnvJson('');
        } else {
          toast.message(
            result.connector.lastError ?? 'Connector needs authorization. Use Authorize.',
          );
        }
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );

  const submit = () => {
    if (transport === 'http') {
      if (url.trim() === '') {
        toast.error('MCP server URL is required');
        return;
      }
      const headers = parseJsonObject(headersJson, 'Headers');
      if (headers === null) return;
      install.mutate({
        transport: 'http',
        ...(name.trim() === '' ? {} : { name: name.trim() }),
        url: url.trim(),
        ...(Object.keys(headers).length === 0 ? {} : { headers }),
        ...(useOAuth ? { auth: 'oauth' as const } : {}),
        returnTo: '/settings?tab=connectors',
      });
      return;
    }
    if (command.trim() === '') {
      toast.error('Command is required for stdio servers');
      return;
    }
    const env = parseJsonObject(envJson, 'Environment');
    if (env === null) return;
    const args = argsText
      .split(/\s+/)
      .map((part) => part.trim())
      .filter((part) => part !== '');
    install.mutate({
      transport: 'stdio',
      ...(name.trim() === '' ? {} : { name: name.trim() }),
      command: command.trim(),
      ...(args.length === 0 ? {} : { args }),
      ...(Object.keys(env).length === 0 ? {} : { env }),
      returnTo: '/settings?tab=connectors',
    });
  };

  const parsed = useMemo(() => headersJson.trim().length > 0, [headersJson]);

  return (
    <section>
      <h3 className="text-text-primary text-base font-semibold">Custom MCP server</h3>
      <p className="text-text-secondary mt-0.5 mb-4 text-sm">
        Add an HTTP (Streamable HTTP / SSE) or stdio MCP server. Stdio servers only run when{' '}
        <code>MCP_STDIO_ENABLED=true</code>. Headers and env values are encrypted at rest.
      </p>
      <div className="border-border space-y-3 rounded-xl border bg-white p-4">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={transport === 'http' ? 'default' : 'outline'}
            onClick={() => setTransport('http')}
          >
            HTTP
          </Button>
          <Button
            type="button"
            size="sm"
            variant={transport === 'stdio' ? 'default' : 'outline'}
            onClick={() => setTransport('stdio')}
          >
            stdio
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Display name (optional)"
          />
          {transport === 'http' ? (
            <Input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://example.com/mcp"
            />
          ) : (
            <Input
              value={command}
              onChange={(event) => setCommand(event.target.value)}
              placeholder="npx"
            />
          )}
        </div>
        {transport === 'http' ? (
          <>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={useOAuth}
                onChange={(event) => setUseOAuth(event.target.checked)}
              />
              Use OAuth (discover authorization server and connect)
            </label>
            {!useOAuth && (
              <textarea
                value={headersJson}
                onChange={(event) => setHeadersJson(event.target.value)}
                rows={2}
                placeholder='Headers JSON, e.g. {"Authorization": "Bearer ..."}'
                className="border-border w-full rounded-lg border px-3 py-2 font-mono text-xs"
              />
            )}
            {parsed && !useOAuth && (
              <p className="text-text-muted text-[11px]">Headers will be stored encrypted.</p>
            )}
          </>
        ) : (
          <>
            <Input
              value={argsText}
              onChange={(event) => setArgsText(event.target.value)}
              placeholder="Arguments separated by spaces (optional)"
            />
            <textarea
              value={envJson}
              onChange={(event) => setEnvJson(event.target.value)}
              rows={2}
              placeholder='Environment JSON, e.g. {"API_KEY": "..."}'
              className="border-border w-full rounded-lg border px-3 py-2 font-mono text-xs"
            />
          </>
        )}
        <div className="flex justify-end">
          <Button type="button" size="sm" onClick={submit} disabled={install.isPending}>
            <Plug />
            {install.isPending ? 'Connecting...' : 'Add MCP server'}
          </Button>
        </div>
      </div>
    </section>
  );
}

function OAuthClientRow({
  client,
  onSaved,
}: {
  client: OAuthClientSummary;
  onSaved: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const save = useMutation(
    trpc.connector.saveOAuthClient.mutationOptions({
      onSuccess: () => {
        toast.success('OAuth client saved');
        setEditing(false);
        setClientId('');
        setClientSecret('');
        onSaved();
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const remove = useMutation(
    trpc.connector.removeOAuthClient.mutationOptions({
      onSuccess: () => {
        toast.success('OAuth client override removed');
        void queryClient.invalidateQueries(trpc.connector.oauthClients.queryFilter());
        onSaved();
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const label = client.provider === 'google' ? 'Google' : 'Atlassian / Jira';
  return (
    <div className="border-border rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-text-primary text-sm font-medium">{label}</p>
          <p className="text-text-muted mt-0.5 text-xs">
            {client.source === 'user'
              ? `Using your client (${client.clientId})`
              : client.source === 'admin'
                ? 'Using deployment admin client'
                : 'No OAuth client configured'}
            {client.adminAvailable && client.source === 'user' ? ' · admin fallback available' : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(!editing)}>
            {client.source === 'user' ? 'Replace client' : 'Use own client'}
          </Button>
          {client.source === 'user' && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => remove.mutate({ provider: client.provider })}
              disabled={remove.isPending}
            >
              Remove override
            </Button>
          )}
        </div>
      </div>
      {editing && (
        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3">
          <Input
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
            placeholder="Client ID"
          />
          <Input
            type="password"
            autoComplete="off"
            value={clientSecret}
            onChange={(event) => setClientSecret(event.target.value)}
            placeholder="Client secret"
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={save.isPending || clientId.trim() === '' || clientSecret.trim() === ''}
              onClick={() =>
                save.mutate({
                  provider: client.provider,
                  clientId: clientId.trim(),
                  clientSecret: clientSecret.trim(),
                })
              }
            >
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
          <p className="text-text-muted text-[11px] md:col-span-3">
            Changing the client invalidates existing connections for this provider; reconnect them
            after saving.
          </p>
        </div>
      )}
    </div>
  );
}
