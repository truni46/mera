import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Save } from 'lucide-react';
import { useTRPC } from '../lib/trpc';
import type { AdminSettingGroup, AdminSettingView } from '../types';

type DraftValue = string | boolean;
type Drafts = Record<string, DraftValue>;

function initialInputValue(setting: AdminSettingView): string {
  if (setting.type === 'secret') return '';
  if (setting.type === 'boolean') return '';
  if (setting.type === 'list') {
    return Array.isArray(setting.value) ? setting.value.map((item) => String(item)).join(', ') : '';
  }
  if (setting.value === null || setting.value === undefined) return '';
  return String(setting.value);
}

function isDirty(setting: AdminSettingView, draft: DraftValue | undefined): boolean {
  if (draft === undefined) return false;
  if (setting.type === 'secret') return typeof draft === 'string' && draft.length > 0;
  if (setting.type === 'boolean') return draft !== setting.value;
  return draft !== initialInputValue(setting);
}

function toUpdateValue(setting: AdminSettingView, draft: DraftValue): unknown {
  if (setting.type === 'secret') return draft;
  if (setting.type === 'boolean') return draft;
  const text = String(draft);
  if (setting.type === 'number') {
    const trimmed = text.trim();
    const parsed = trimmed === '' ? Number.NaN : Number(trimmed);
    if (!Number.isFinite(parsed)) {
      throw new Error(`${setting.label}: enter a valid number`);
    }
    return parsed;
  }
  if (setting.type === 'list') {
    return text
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return text;
}

function SourceBadge({ setting }: { setting: AdminSettingView }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
        setting.source === 'database'
          ? 'bg-emerald-50 text-emerald-700'
          : 'bg-slate-100 text-slate-600'
      }`}
    >
      {setting.source === 'database' ? 'Database override' : 'From env'}
    </span>
  );
}

function SettingRow({
  setting,
  draft,
  onChange,
  onReset,
  resetting,
}: {
  setting: AdminSettingView;
  draft: DraftValue | undefined;
  onChange: (value: DraftValue | undefined) => void;
  onReset: () => void;
  resetting: boolean;
}) {
  const inputClass =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 disabled:bg-slate-50';

  const renderInput = () => {
    if (setting.type === 'boolean') {
      const checked = typeof draft === 'boolean' ? draft : setting.value === true;
      return (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            className="size-4 accent-emerald-600"
          />
          {checked ? 'Enabled' : 'Disabled'}
        </label>
      );
    }
    if (setting.type === 'enum') {
      const value = typeof draft === 'string' ? draft : String(setting.value ?? '');
      return (
        <select value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
          {(setting.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }
    if (setting.type === 'secret') {
      const value = typeof draft === 'string' ? draft : '';
      return (
        <input
          type="password"
          autoComplete="new-password"
          value={value}
          placeholder={setting.hasValue ? (setting.maskedValue ?? '••••••••') : 'Not set'}
          onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
          className={inputClass}
        />
      );
    }
    if (setting.type === 'number') {
      const value = typeof draft === 'string' ? draft : initialInputValue(setting);
      return (
        <input
          type="number"
          value={value}
          min={setting.min}
          max={setting.max}
          step={setting.integer === true ? 1 : 'any'}
          onChange={(event) => onChange(event.target.value)}
          className={inputClass}
        />
      );
    }
    const value = typeof draft === 'string' ? draft : initialInputValue(setting);
    return (
      <input
        type={setting.type === 'url' ? 'url' : 'text'}
        value={value}
        placeholder={setting.type === 'list' ? 'comma-separated values' : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    );
  };

  return (
    <div className="grid grid-cols-1 gap-3 border-b border-slate-100 py-4 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-900">{setting.label}</span>
          <SourceBadge setting={setting} />
          {setting.restartRequired && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
              Restart required
            </span>
          )}
        </div>
        <div className="mt-1 font-mono text-[11px] text-slate-400">{setting.key}</div>
        {setting.description !== '' && (
          <p className="mt-1 text-xs text-slate-500">{setting.description}</p>
        )}
        {setting.type === 'secret' && setting.hasValue && (
          <p className="mt-1 text-xs text-slate-400">
            Current value is hidden. Leave blank to keep it unchanged.
          </p>
        )}
        {setting.updatedAt !== null && (
          <p className="mt-1 text-xs text-slate-400">
            Updated {new Date(setting.updatedAt).toLocaleString()}
            {setting.updatedBy !== null ? ` by ${setting.updatedBy}` : ''}
          </p>
        )}
      </div>
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">{renderInput()}</div>
        {setting.source === 'database' && (
          <button
            type="button"
            onClick={onReset}
            disabled={resetting}
            title="Reset to environment default"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" />
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Drafts>({});
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [restartKeys, setRestartKeys] = useState<string[]>([]);
  const [resettingKey, setResettingKey] = useState<string | null>(null);

  const settingsQuery = useQuery(trpc.admin.settings.list.queryOptions());

  const updateMutation = useMutation(
    trpc.admin.settings.update.mutationOptions({
      onSuccess: (data, variables) => {
        queryClient.setQueryData(trpc.admin.settings.list.queryKey(), {
          groups: data.groups,
          settings: data.settings,
        });
        const savedKeys = Object.keys(variables.values);
        setDrafts((previous) => {
          const next = { ...previous };
          for (const key of savedKeys) delete next[key];
          return next;
        });
        setRestartKeys(data.restartRequired);
        setNotice({
          kind: 'success',
          text:
            data.restartRequired.length > 0
              ? `Saved ${savedKeys.length} setting(s). Restart the server to apply the marked changes.`
              : `Saved ${savedKeys.length} setting(s).`,
        });
      },
      onError: (error) => {
        setNotice({ kind: 'error', text: error.message });
      },
    }),
  );

  const resetMutation = useMutation(
    trpc.admin.settings.reset.mutationOptions({
      onSuccess: (data, variables) => {
        queryClient.setQueryData(trpc.admin.settings.list.queryKey(), {
          groups: data.groups,
          settings: data.settings,
        });
        setDrafts((previous) => {
          const next = { ...previous };
          for (const key of variables.keys) delete next[key];
          return next;
        });
        setRestartKeys(data.restartRequired);
        setNotice({
          kind: 'success',
          text:
            data.restartRequired.length > 0
              ? `Reset ${variables.keys.join(', ')}. Restart the server to apply the marked changes.`
              : `Reset ${variables.keys.join(', ')} to the environment default.`,
        });
      },
      onError: (error) => {
        setNotice({ kind: 'error', text: error.message });
        setResettingKey(null);
      },
    }),
  );

  if (settingsQuery.isLoading) {
    return <div className="text-sm text-slate-500">Loading configuration...</div>;
  }
  if (settingsQuery.isError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Could not load configuration: {settingsQuery.error.message}
      </div>
    );
  }
  const data = settingsQuery.data;
  if (data === undefined) return null;

  const settingsByGroup = new Map<string, AdminSettingView[]>();
  for (const setting of data.settings) {
    const list = settingsByGroup.get(setting.group) ?? [];
    list.push(setting);
    settingsByGroup.set(setting.group, list);
  }

  const handleSaveGroup = (group: AdminSettingGroup, groupSettings: AdminSettingView[]) => {
    setNotice(null);
    const values: Record<string, unknown> = {};
    try {
      for (const setting of groupSettings) {
        const draft = drafts[setting.key];
        if (!isDirty(setting, draft) || draft === undefined) continue;
        values[setting.key] = toUpdateValue(setting, draft);
      }
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Invalid value',
      });
      return;
    }
    if (Object.keys(values).length === 0) {
      setNotice({ kind: 'error', text: `No changes to save in ${group.label}.` });
      return;
    }
    updateMutation.mutate({ values });
  };

  const handleReset = (key: string) => {
    setNotice(null);
    setResettingKey(key);
    resetMutation.mutate(
      { keys: [key] },
      {
        onSettled: () => setResettingKey(null),
      },
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Configuration</h1>
        <p className="text-sm text-slate-500">
          Runtime settings stored in the database, overriding environment defaults. Secrets are
          encrypted at rest and never displayed.
        </p>
      </div>

      {notice !== null && (
        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            notice.kind === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 text-xs underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {restartKeys.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="font-medium">Restart required:</span> {restartKeys.join(', ')}
        </div>
      )}

      {data.groups.map((group) => {
        const groupSettings = settingsByGroup.get(group.id) ?? [];
        if (groupSettings.length === 0) return null;
        const dirtyCount = groupSettings.filter((setting) =>
          isDirty(setting, drafts[setting.key]),
        ).length;
        return (
          <section
            key={group.id}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">{group.label}</h2>
                <p className="text-xs text-slate-500">{group.description}</p>
              </div>
              <button
                type="button"
                disabled={dirtyCount === 0 || updateMutation.isPending}
                onClick={() => handleSaveGroup(group, groupSettings)}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Save className="size-3.5" />
                {updateMutation.isPending && dirtyCount > 0
                  ? 'Saving...'
                  : dirtyCount > 0
                    ? `Save ${dirtyCount} change${dirtyCount === 1 ? '' : 's'}`
                    : 'Save changes'}
              </button>
            </div>
            <div>
              {groupSettings.map((setting) => (
                <SettingRow
                  key={setting.key}
                  setting={setting}
                  draft={drafts[setting.key]}
                  onChange={(value) =>
                    setDrafts((previous) => {
                      const next = { ...previous };
                      if (value === undefined) delete next[setting.key];
                      else next[setting.key] = value;
                      return next;
                    })
                  }
                  onReset={() => handleReset(setting.key)}
                  resetting={resettingKey === setting.key}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
