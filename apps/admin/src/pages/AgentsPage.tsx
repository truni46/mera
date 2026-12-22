import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Plus, Save, Trash2 } from 'lucide-react';
import { useTRPC } from '../lib/trpc';
import type { AdminAgent, AdminAgentToolGroup } from '../types';

interface AgentDraft {
  name: string;
  description: string;
  instructions: string;
  tools: string[];
}

const EMPTY_DRAFT: AgentDraft = {
  name: '',
  description: '',
  instructions: '',
  tools: [],
};

function draftFrom(agent: AdminAgent): AgentDraft {
  return {
    name: agent.name,
    description: agent.description ?? '',
    instructions: agent.instructions ?? '',
    tools: [...agent.tools],
  };
}

function ToolGroupCard({
  group,
  selected,
  onToggle,
}: {
  group: AdminAgentToolGroup;
  selected: Set<string>;
  onToggle: (key: string, checked: boolean) => void;
}) {
  const checkedCount = group.tools.filter((tool) => selected.has(tool.key)).length;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-slate-900">{group.label}</h3>
          <p className="text-xs text-slate-500">
            {group.kind === 'builtin'
              ? 'Built-in tools available to every user.'
              : 'Resolves against each user’s own connected account.'}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          {checkedCount}/{group.tools.length}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {group.tools.map((tool) => {
          const checked = selected.has(tool.key);
          return (
            <label
              key={tool.key}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm transition-colors ${
                checked
                  ? 'border-emerald-300 bg-emerald-50/50'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => onToggle(tool.key, event.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-emerald-600"
              />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-slate-800">{tool.label}</span>
                  {tool.permission !== undefined && tool.permission !== 'auto' && (
                    <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                      {tool.permission === 'needs_approval' ? 'Needs approval' : tool.permission}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] text-slate-400">{tool.key}</span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500">
                  {tool.description}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

export default function AgentsPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const agentsQuery = useQuery(trpc.admin.agents.list.queryOptions());
  const toolsQuery = useQuery(trpc.admin.agents.tools.queryOptions());

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<AgentDraft>(EMPTY_DRAFT);
  const [customTool, setCustomTool] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const agents = agentsQuery.data ?? [];
  const groups = toolsQuery.data?.groups ?? [];

  useEffect(() => {
    if (creating) return;
    if (agents.length === 0) return;
    if (selectedId !== null && agents.some((agent) => agent.id === selectedId)) return;
    const first = agents[0];
    if (first === undefined) return;
    setSelectedId(first.id);
    setDraft(draftFrom(first));
  }, [agents, creating, selectedId]);

  const selectAgent = (agent: AdminAgent) => {
    setCreating(false);
    setSelectedId(agent.id);
    setDraft(draftFrom(agent));
    setCustomTool('');
    setNotice(null);
  };

  const beginCreate = () => {
    setCreating(true);
    setSelectedId(null);
    setDraft(EMPTY_DRAFT);
    setCustomTool('');
    setNotice(null);
  };

  const createMutation = useMutation(
    trpc.admin.agents.create.mutationOptions({
      onSuccess: (agent) => {
        setCreating(false);
        setSelectedId(agent.id);
        setDraft(draftFrom(agent));
        setNotice({ kind: 'success', text: `Created ${agent.name}.` });
        void queryClient.invalidateQueries({ queryKey: trpc.admin.agents.list.queryKey() });
      },
      onError: (error) => setNotice({ kind: 'error', text: error.message }),
    }),
  );

  const updateMutation = useMutation(
    trpc.admin.agents.update.mutationOptions({
      onSuccess: (agent) => {
        setDraft(draftFrom(agent));
        setNotice({ kind: 'success', text: `Saved ${agent.name}.` });
        void queryClient.invalidateQueries({ queryKey: trpc.admin.agents.list.queryKey() });
      },
      onError: (error) => setNotice({ kind: 'error', text: error.message }),
    }),
  );

  const deleteMutation = useMutation(
    trpc.admin.agents.delete.mutationOptions({
      onSuccess: (_deleted, variables) => {
        const remaining = agents.filter((agent) => agent.id !== variables.agentId);
        const next = remaining[0];
        if (next === undefined) {
          setSelectedId(null);
          setDraft(EMPTY_DRAFT);
        } else {
          setSelectedId(next.id);
          setDraft(draftFrom(next));
        }
        setCustomTool('');
        setNotice({ kind: 'success', text: 'Agent deleted.' });
        void queryClient.invalidateQueries({ queryKey: trpc.admin.agents.list.queryKey() });
      },
      onError: (error) => setNotice({ kind: 'error', text: error.message }),
    }),
  );

  const saving = createMutation.isPending || updateMutation.isPending;
  const selectedSet = new Set(draft.tools);
  const knownKeys = new Set(groups.flatMap((group) => group.tools.map((tool) => tool.key)));
  const extraTools = draft.tools.filter((tool) => !knownKeys.has(tool));

  const toggleTool = (key: string, checked: boolean) => {
    setDraft((previous) => {
      if (checked) {
        if (previous.tools.includes(key)) return previous;
        return { ...previous, tools: [...previous.tools, key] };
      }
      return { ...previous, tools: previous.tools.filter((entry) => entry !== key) };
    });
  };

  const addCustomTool = () => {
    const key = customTool.trim();
    if (key === '') return;
    setDraft((previous) =>
      previous.tools.includes(key) ? previous : { ...previous, tools: [...previous.tools, key] },
    );
    setCustomTool('');
  };

  const handleSave = () => {
    setNotice(null);
    const name = draft.name.trim();
    if (name === '') {
      setNotice({ kind: 'error', text: 'Agent name is required.' });
      return;
    }
    const payload = {
      name,
      description: draft.description,
      instructions: draft.instructions,
      tools: draft.tools,
    };
    if (creating) {
      createMutation.mutate(payload);
      return;
    }
    if (selectedId === null) return;
    updateMutation.mutate({ agentId: selectedId, ...payload });
  };

  const handleDelete = () => {
    if (selectedId === null) return;
    const agent = agents.find((entry) => entry.id === selectedId);
    const label = agent?.name ?? 'this agent';
    if (!window.confirm(`Delete shared agent "${label}"? Users will stop seeing it immediately.`)) {
      return;
    }
    setNotice(null);
    deleteMutation.mutate({ agentId: selectedId });
  };

  if (agentsQuery.isLoading) {
    return <div className="text-sm text-slate-500">Loading agents...</div>;
  }
  if (agentsQuery.isError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Could not load agents: {agentsQuery.error.message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Agents</h1>
          <p className="text-sm text-slate-500">
            Shared agents available to every user in the chat composer. Connector tool grants
            resolve against each user&apos;s own connected accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={beginCreate}
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="size-4" />
          New agent
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="space-y-2">
          {agents.map((agent) => {
            const active = !creating && selectedId === agent.id;
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => selectAgent(agent)}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-emerald-300 bg-emerald-50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Bot
                    className={`size-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`}
                  />
                  <span className="truncate text-sm font-medium text-slate-900">{agent.name}</span>
                </span>
                <span className="mt-1 line-clamp-2 block pl-6 text-xs text-slate-500">
                  {agent.description ?? 'Shared agent'}
                </span>
                <span className="mt-1.5 block pl-6 text-[11px] text-slate-400">
                  {agent.tools.length} tool{agent.tools.length === 1 ? '' : 's'} · shared
                </span>
              </button>
            );
          })}
          {agents.length === 0 && (
            <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">
              No shared agents yet.
            </p>
          )}
        </aside>

        <div className="space-y-4">
          {notice !== null && (
            <div
              className={`rounded-xl border px-4 py-3 text-sm ${
                notice.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {notice.text}
            </div>
          )}

          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                {creating ? 'New shared agent' : (draft.name || 'Agent settings')}
              </h2>
              {!creating && selectedId !== null && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleteMutation.isPending}
                  className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="size-4" />
                  Delete
                </button>
              )}
            </div>

            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Name</span>
              <input
                type="text"
                value={draft.name}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, name: event.target.value }))
                }
                placeholder="Personal Agent"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500"
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Description</span>
              <input
                type="text"
                value={draft.description}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, description: event.target.value }))
                }
                placeholder="Shown to users in the agent picker"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500"
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">System prompt</span>
              <textarea
                value={draft.instructions}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, instructions: event.target.value }))
                }
                rows={6}
                placeholder="Instructions sent to the model for every turn using this agent."
                className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-emerald-500"
              />
            </label>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Tool grants</h3>
                <span className="text-xs text-slate-500">{draft.tools.length} selected</span>
              </div>
              {toolsQuery.isLoading && (
                <p className="text-sm text-slate-500">Loading tool catalog...</p>
              )}
              {toolsQuery.isError && (
                <p className="text-sm text-red-600">
                  Could not load tool catalog: {toolsQuery.error.message}
                </p>
              )}
              {extraTools.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="text-sm font-medium text-slate-900">Custom or legacy grants</h3>
                  <p className="mb-2 text-xs text-slate-500">
                    Grants not currently listed in the tool catalog, such as whole-connector grants
                    (<code>connector:google-workspace</code>).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {extraTools.map((key) => (
                      <label
                        key={key}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={selectedSet.has(key)}
                          onChange={(event) => toggleTool(key, event.target.checked)}
                          className="size-3.5 accent-emerald-600"
                        />
                        <span className="font-mono text-slate-700">{key}</span>
                      </label>
                    ))}
                  </div>
                </section>
              )}
              <div className="space-y-3">
                {groups.map((group) => (
                  <ToolGroupCard
                    key={group.id}
                    group={group}
                    selected={selectedSet}
                    onToggle={toggleTool}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={customTool}
                  onChange={(event) => setCustomTool(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addCustomTool();
                    }
                  }}
                  placeholder="Add grant key (e.g. connector:google-workspace)"
                  className="min-w-60 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={addCustomTool}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Add grant
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="size-4" />
                {saving ? 'Saving...' : creating ? 'Create agent' : 'Save changes'}
              </button>
              {creating && (
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setNotice(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
