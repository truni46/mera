import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  useProviderCredentials,
  useRemoveProviderCredential,
  useSaveProviderCredential,
} from '../hooks/useProviderCredentials';

const HOSTED_PROVIDERS = [
  {
    id: 'openai',
    keysUrl: 'https://platform.openai.com/api-keys',
    label: 'OpenAI',
    placeholder: 'sk-...',
  },
  {
    id: 'gemini',
    keysUrl: 'https://aistudio.google.com/apikey',
    label: 'Google Gemini',
    placeholder: 'AIza...',
  },
  {
    id: 'openrouter',
    keysUrl: 'https://openrouter.ai/keys',
    label: 'OpenRouter',
    placeholder: 'sk-or-...',
  },
] as const;

/** BYOK: the user's own provider keys, encrypted server-side before they are stored. */
export default function ProviderCredentialsPanel() {
  const { data: rows = [], isLoading } = useProviderCredentials();
  const save = useSaveProviderCredential();
  const remove = useRemoveProviderCredential();
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  if (isLoading) {
    return <p className="text-text-muted text-sm">Loading provider credentials…</p>;
  }

  return (
    <div className="space-y-6">
      <p className="text-text-secondary text-sm">
        Add your own API key for a provider. Requests made from your account use it instead of the
        deployment default. Keys are encrypted before they are stored and never shown again.
      </p>

      {HOSTED_PROVIDERS.map((provider) => {
        const saved = rows.find((row) => row.provider === provider.id);
        const draft = drafts[provider.id] ?? '';

        return (
          <div key={provider.id} className="border-border rounded-lg border p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-text-primary text-sm font-semibold">{provider.label}</h3>
                <p className="text-text-muted mt-0.5 text-xs">
                  {saved ? `Saved key ${saved.keyHint}` : 'Not configured'}
                </p>
              </div>
              <a
                href={provider.keysUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary shrink-0 text-xs hover:underline"
              >
                Get a key
              </a>
            </div>

            <div className="flex gap-2">
              <Input
                type="password"
                autoComplete="off"
                placeholder={provider.placeholder}
                value={draft}
                onChange={(event) =>
                  setDrafts((previous) => ({ ...previous, [provider.id]: event.target.value }))
                }
              />
              <Button
                disabled={draft.trim().length === 0 || save.isPending}
                onClick={() =>
                  save.mutate(
                    { provider: provider.id, apiKey: draft.trim() },
                    {
                      onSuccess: () =>
                        setDrafts((previous) => ({ ...previous, [provider.id]: '' })),
                    },
                  )
                }
              >
                Save
              </Button>
              {saved && (
                <Button
                  variant="outline"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ provider: provider.id })}
                >
                  Remove
                </Button>
              )}
            </div>
          </div>
        );
      })}

      {save.isError && (
        <p className="text-xs text-red-600">Could not save the key: {save.error.message}</p>
      )}
      {remove.isError && (
        <p className="text-xs text-red-600">Could not remove the key: {remove.error.message}</p>
      )}
    </div>
  );
}
