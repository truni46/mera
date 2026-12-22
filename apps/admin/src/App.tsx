import { useState } from 'react';
import { Activity, BarChart3, Bot, LogOut, Settings, ShieldCheck } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authClient } from './lib/authClient';
import { useTRPC } from './lib/trpc';
import OverviewPage from './pages/OverviewPage';
import AgentsPage from './pages/AgentsPage';
import SettingsPage from './pages/SettingsPage';
import ObservabilityPage from './pages/ObservabilityPage';

type Tab = 'overview' | 'agents' | 'settings' | 'observability';

const NAV: { id: Tab; label: string; icon: typeof BarChart3 }[] = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'settings', label: 'Configuration', icon: Settings },
  { id: 'observability', label: 'Observability', icon: Activity },
];

function LoginScreen() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(result.error.message || 'Sign in failed');
        return;
      }
      await queryClient.invalidateQueries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm"
      >
        <div className="flex items-center gap-2 text-slate-900">
          <ShieldCheck className="size-6 text-emerald-600" />
          <h1 className="text-lg font-semibold">Mera Admin</h1>
        </div>
        <p className="text-sm text-slate-500">Sign in with an account allowed to administer this deployment.</p>
        {error !== null && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">Password</span>
          <input
            type="password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

export default function App() {
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  const { data: session, isPending } = authClient.useSession();
  const me = useQuery({
    ...trpc.admin.me.queryOptions(),
    enabled: session !== null && session !== undefined,
  });
  const [tab, setTab] = useState<Tab>('overview');

  const logout = useMutation({
    mutationFn: async () => {
      await authClient.signOut();
    },
    onSuccess: () => {
      queryClient.clear();
    },
  });

  if (isPending) {
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Loading...</div>;
  }
  if (session === null || session === undefined) {
    return <LoginScreen />;
  }
  if (me.isLoading) {
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Checking access...</div>;
  }
  if (me.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center text-red-600">
        Could not verify admin access.
      </div>
    );
  }
  if (me.data?.isAdmin !== true) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <ShieldCheck className="mx-auto size-8 text-amber-500" />
          <h1 className="text-lg font-semibold text-slate-900">Admin access required</h1>
          <p className="text-sm text-slate-500">
            Signed in as {me.data?.email}. Ask an administrator to add your email to{' '}
            <code className="rounded bg-slate-100 px-1">ADMIN_EMAILS</code> or grant the admin role.
          </p>
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white p-4">
        <div className="mb-8 flex items-center gap-2 px-2">
          <ShieldCheck className="size-5 text-emerald-600" />
          <div>
            <div className="text-sm font-semibold text-slate-900">Mera Admin</div>
            <div className="text-xs text-slate-500">Deployment console</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active
                    ? 'bg-emerald-50 font-medium text-emerald-700'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="size-4" />
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="mt-4 border-t border-slate-200 pt-4 text-xs text-slate-500">
          <div className="truncate px-1" title={me.data.email}>
            {me.data.email}
          </div>
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="size-3.5" />
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-6 lg:p-8">
        <div className="mx-auto max-w-6xl">
          {tab === 'overview' && <OverviewPage />}
          {tab === 'agents' && <AgentsPage />}
          {tab === 'settings' && <SettingsPage />}
          {tab === 'observability' && <ObservabilityPage />}
        </div>
      </main>
    </div>
  );
}
