import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw, Search, Terminal } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTRPC } from '@/lib/trpc';

interface MarketplacePackageEnvVar {
  name: string;
  description?: string;
  isRequired?: boolean;
  isSecret?: boolean;
}

interface MarketplacePackage {
  registryType: string;
  identifier: string;
  version?: string;
  runtimeHint?: string;
  transportType: string;
  envVars: MarketplacePackageEnvVar[];
}

interface MarketplaceRemote {
  type: string;
  url: string;
}

interface MarketplaceServer {
  name: string;
  version: string;
  title: string;
  description: string;
  iconUrl: string | null;
  homepage: string | null;
  repoUrl: string | null;
  remotes: MarketplaceRemote[];
  packages: MarketplacePackage[];
  categories: string[];
  status: 'active' | 'deprecated' | 'removed';
  curated: boolean;
  registryUpdatedAt: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function packageCommand(pkg: MarketplacePackage): { command: string; args: string[] } | null {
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

export default function MarketplacePanel() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const { data: servers = [], isLoading } = useQuery(
    trpc.marketplace.list.queryOptions({
      ...(search.trim() === '' ? {} : { query: search.trim() }),
      limit: 100,
    }),
  );
  const refresh = useMutation(
    trpc.marketplace.refresh.mutationOptions({
      onSuccess: (result) => {
        toast.success(`Marketplace synced (${result.synced} servers)`);
        void queryClient.invalidateQueries(trpc.marketplace.list.queryFilter());
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const startMcpAuth = useMutation(
    trpc.connector.startMcpAuth.mutationOptions({
      onSuccess: (result) => {
        window.location.href = result.authorizationUrl;
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );
  const install = useMutation(
    trpc.marketplace.install.mutationOptions({
      onSuccess: async (result) => {
        void queryClient.invalidateQueries(trpc.connector.list.queryFilter());
        if (result.authorizationUrl) {
          window.location.href = result.authorizationUrl;
          return;
        }
        if (result.connector.status === 'connected') {
          toast.success(`${result.connector.name} installed and connected`);
          return;
        }
        if (result.connector.kind === 'mcp_http' && result.connector.status === 'pending_auth') {
          try {
            const started = await startMcpAuth.mutateAsync({
              connectorId: result.connector.id,
              returnTo: '/settings?tab=connectors',
            });
            window.location.href = started.authorizationUrl;
            return;
          } catch (error) {
            toast.message(
              `Installed, but needs a connection: ${errorMessage(error)}`,
            );
            return;
          }
        }
        toast.message(result.connector.lastError ?? 'Connector installed');
      },
      onError: (error) => toast.error(errorMessage(error)),
    }),
  );

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-text-primary text-base font-semibold">MCP Marketplace</h3>
        <p className="text-text-secondary mt-0.5 text-sm">
          Install remote MCP servers from the Official MCP Registry or the curated list. Installed
          servers show up under Connectors and can be granted to agents.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="text-text-muted pointer-events-none absolute top-2 left-2.5 size-4" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search servers by name, title or description"
            className="pl-8"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending}
        >
          <RefreshCw className={refresh.isPending ? 'animate-spin' : ''} />
          Refresh registry
        </Button>
      </div>

      {isLoading ? (
        <p className="text-text-muted text-sm">Loading marketplace...</p>
      ) : servers.length === 0 ? (
        <div className="border-border text-text-muted rounded-lg border border-dashed py-8 text-center text-sm">
          No servers match this search. Try refreshing the registry.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(servers as MarketplaceServer[]).map((server) => (
            <MarketplaceCard
              key={server.name}
              server={server}
              installing={install.isPending && install.variables?.name === server.name}
              onInstall={(input) =>
                install.mutate({
                  name: server.name,
                  returnTo: '/settings?tab=connectors',
                  ...input,
                })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MarketplaceCard({
  server,
  installing,
  onInstall,
}: {
  server: MarketplaceServer;
  installing: boolean;
  onInstall: (input: {
    remoteUrl?: string;
    env?: Record<string, string>;
    command?: string;
    args?: string[];
  }) => void;
}) {
  const [packageExpanded, setPackageExpanded] = useState(false);
  const [env, setEnv] = useState<Record<string, string>>({});
  const remote = server.remotes.find((item) => item.type === 'streamable-http') ?? server.remotes[0];
  const pkg = server.packages.find((item) => item.transportType === 'stdio') ?? server.packages[0];
  const derived = pkg === undefined ? null : packageCommand(pkg);

  const installPackage = (chosen: MarketplacePackage) => {
    const command = packageCommand(chosen);
    if (command === null) {
      toast.error('This package type is not supported.');
      return;
    }
    const missing = chosen.envVars.filter(
      (variable) => variable.isRequired === true && (env[variable.name] ?? '').trim() === '',
    );
    if (missing.length > 0) {
      toast.error(`Missing required environment variables: ${missing.map((v) => v.name).join(', ')}`);
      setPackageExpanded(true);
      return;
    }
    const filteredEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
      if (value.trim() !== '') filteredEnv[key] = value;
    }
    onInstall({
      command: command.command,
      args: command.args,
      ...(Object.keys(filteredEnv).length === 0 ? {} : { env: filteredEnv }),
    });
  };

  const installPkg = pkg;
  const pkgDerived = derived;

  return (
    <div className="border-border flex flex-col rounded-xl border bg-white p-4">
      <div className="flex items-start gap-2.5">
        {server.iconUrl ? (
          <img src={server.iconUrl} alt="" className="size-5 shrink-0 rounded object-contain" />
        ) : (
          <Terminal className="text-text-muted size-5 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-text-primary truncate text-sm font-semibold">{server.title}</h4>
            {server.curated && (
              <span className="border-primary/30 bg-primary/5 text-primary rounded-full border px-2 py-0.5 text-[10px] font-medium">
                Curated
              </span>
            )}
            {server.status !== 'active' && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] text-amber-700">
                {server.status}
              </span>
            )}
          </div>
          <p className="text-text-muted mt-0.5 truncate font-mono text-[11px]">{server.name}</p>
        </div>
      </div>
      <p className="text-text-secondary mt-2 line-clamp-3 flex-1 text-xs leading-relaxed">
        {server.description}
      </p>
      {server.categories.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {server.categories.slice(0, 4).map((category) => (
            <span
              key={category}
              className="text-text-muted rounded-full bg-gray-100 px-2 py-0.5 text-[10px]"
            >
              {category}
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {remote !== undefined && (
          <Button
            type="button"
            size="sm"
            disabled={installing}
            onClick={() => onInstall({ remoteUrl: remote.url })}
          >
            <Download />
            {installing ? 'Installing...' : 'Install remote'}
          </Button>
        )}
        {installPkg !== undefined && pkgDerived !== null && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={installing}
            onClick={() => {
              if (installPkg.envVars.length > 0 && !packageExpanded) {
                setPackageExpanded(true);
                return;
              }
              installPackage(installPkg);
            }}
          >
            <Terminal />
            Install stdio package
          </Button>
        )}
        {server.homepage && (
          <a
            href={server.homepage}
            target="_blank"
            rel="noreferrer"
            className="text-text-muted hover:text-primary text-xs underline"
          >
            Website
          </a>
        )}
      </div>
      {packageExpanded && installPkg !== undefined && (
        <div className="border-border mt-3 space-y-2 rounded-lg border p-2.5">
          <p className="text-text-muted text-[11px]">
            {installPkg.runtimeHint ?? installPkg.registryType} · {installPkg.identifier}
          </p>
          {installPkg.envVars.length === 0 ? (
            <p className="text-text-muted text-xs">This package needs no configuration.</p>
          ) : (
            installPkg.envVars.map((variable) => (
              <div key={variable.name}>
                <label className="text-text-secondary mb-1 block font-mono text-[11px]">
                  {variable.name}
                  {variable.isRequired ? ' *' : ''}
                </label>
                <Input
                  type={variable.isSecret ? 'password' : 'text'}
                  autoComplete="off"
                  value={env[variable.name] ?? ''}
                  onChange={(event) =>
                    setEnv((previous) => ({ ...previous, [variable.name]: event.target.value }))
                  }
                  placeholder={variable.description ?? ''}
                  className="h-7 text-xs"
                />
              </div>
            ))
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setPackageExpanded(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={installing}
              onClick={() => installPackage(installPkg)}
            >
              {installing ? 'Installing...' : 'Install'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
