import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ProviderIcon from '@/components/ProviderIcon';
import {
  useProviderCredentials,
  useRemoveProviderCredential,
  useSaveProviderCredential,
} from '../hooks/useProviderCredentials';

/** Provider ids the panel can save; the tRPC input enum rejects anything else. */
type ProviderKey = 'anthropic' | 'deepseek' | 'google' | 'ollama' | 'openai' | 'openrouter';

interface ProviderOption {
  id: ProviderKey;
  keysUrl: string;
  label: string;
  /** Local runtimes need no key; the card only explains where they run. */
  local?: boolean;
  placeholder: string;
}

const PROVIDERS: ProviderOption[] = [
  {
    id: 'openai',
    keysUrl: 'https://platform.openai.com/api-keys',
    label: 'OpenAI',
    placeholder: 'sk-...',
  },
  {
    id: 'anthropic',
    keysUrl: 'https://console.anthropic.com/settings/keys',
    label: 'Anthropic',
    placeholder: 'sk-ant-...',
  },
  {
    id: 'deepseek',
    keysUrl: 'https://platform.deepseek.com/api_keys',
    label: 'DeepSeek',
    placeholder: 'sk-...',
  },
  {
    id: 'google',
    keysUrl: 'https://aistudio.google.com/apikey',
    label: 'Google',
    placeholder: 'AIza...',
  },
  {
    id: 'openrouter',
    keysUrl: 'https://openrouter.ai/keys',
    label: 'OpenRouter',
    placeholder: 'sk-or-...',
  },
  { id: 'ollama', keysUrl: 'https://ollama.com', label: 'Ollama', local: true, placeholder: '' },
];

/** BYOK: the user's own provider keys, encrypted server-side before they are stored. */
export default function ProviderCredentialsPanel() {
  const { data: rows = [], isLoading } = useProviderCredentials();
  const save = useSaveProviderCredential();
  const remove = useRemoveProviderCredential();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // The key field stays hidden until the user asks to add or update one.
  const [editingId, setEditingId] = useState<string | null>(null);

  if (isLoading) {
    return <p className="text-text-muted text-sm">Loading provider credentials…</p>;
  }

  const closeEditor = (providerId: string) => {
    setEditingId(null);
    setDrafts((previous) => ({ ...previous, [providerId]: '' }));
  };

  return (
    <div className="space-y-6">
      <p className="text-text-secondary text-sm">
        Add your own API key for a provider. Requests made from your account use it instead of the
        deployment default. Keys are encrypted before they are stored and never shown again.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PROVIDERS.map((provider) => {
          const saved = rows.find((row) => row.provider === provider.id);
          const draft = drafts[provider.id] ?? '';
          const editing = editingId === provider.id;

          return (
            <div
              key={provider.id}
              className="border-border flex flex-col rounded-xl border bg-white p-4 transition-colors hover:border-gray-300"
            >
              <div className="flex items-center gap-2.5">
                <ProviderIcon provider={provider.id} className="size-5 shrink-0" />
                <h3 className="text-text-primary min-w-0 flex-1 truncate text-sm leading-5 font-semibold">
                  {provider.label}
                </h3>
                <a
                  href={provider.keysUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={`Open ${provider.label} API keys`}
                  aria-label={`Open ${provider.label} API keys`}
                  className="text-text-muted hover:text-primary hover:bg-primary/5 -mr-1 shrink-0 rounded-md p-1.5 transition-colors"
                >
                  <ExternalLink className="size-3.5" />
                </a>
              </div>
              <p className="text-text-muted mt-1.5 flex items-center gap-1.5 pl-[1.875rem] text-xs">
                <span
                  className={`size-1.5 shrink-0 rounded-full ${saved || provider.local ? 'bg-primary' : 'bg-gray-300'}`}
                />
                <span className="truncate">
                  {provider.local
                    ? 'Runs locally, no key'
                    : saved
                      ? `Saved key ${saved.keyHint}`
                      : 'Not connected'}
                </span>
              </p>

              {provider.local ? (
                <p className="text-text-muted mt-auto pt-3 text-xs">
                  Install Ollama and pull a model to make it available here.
                </p>
              ) : (
                <div className="mt-auto pt-3">
                  {editing ? (
                    <div className="space-y-2">
                      <Input
                        autoFocus
                        type="password"
                        autoComplete="off"
                        placeholder={provider.placeholder}
                        className="focus-visible:border-gray-300 focus-visible:ring-1 focus-visible:ring-gray-200"
                        value={draft}
                        onChange={(event) =>
                          setDrafts((previous) => ({
                            ...previous,
                            [provider.id]: event.target.value,
                          }))
                        }
                      />
                      <div className="flex items-center justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => closeEditor(provider.id)}>
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          disabled={draft.trim().length === 0 || save.isPending}
                          onClick={() =>
                            save.mutate(
                              { provider: provider.id, apiKey: draft.trim() },
                              { onSuccess: () => closeEditor(provider.id) },
                            )
                          }
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-end gap-2">
                      {saved && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={remove.isPending}
                          onClick={() => remove.mutate({ provider: provider.id })}
                        >
                          Remove
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={saved ? 'outline' : 'default'}
                        onClick={() => setEditingId(provider.id)}
                      >
                        {saved ? 'Update API key' : 'Add API key'}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {save.isError && (
        <p className="text-xs text-red-600">Could not save the key: {save.error.message}</p>
      )}
      {remove.isError && (
        <p className="text-xs text-red-600">Could not remove the key: {remove.error.message}</p>
      )}
    </div>
  );
}
