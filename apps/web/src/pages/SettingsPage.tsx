import { useState, useEffect, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  useCurrentUser,
  useSettings,
  useUpdateSettings,
  ProviderCredentialsPanel,
} from '@/modules/user';
import {
  MemoryAgentChat,
  useDeleteMemory,
  useMemories,
  useMemoryOperations,
  useMemorySettings,
  useResolveMemoryOperation,
  useUpdateMemory,
  useUpdateMemorySettings,
} from '@/modules/memory';
import SimpleMDE from 'react-simplemde-editor';
import 'easymde/dist/easymde.min.css';
import ConnectionStatus from '../components/ConnectionStatus';
import logger from '../utils/logger';
import { DEFAULT_SETTINGS } from '@mera/types';
import type { AppSettings } from '@mera/types';

const TABS = [
  {
    id: 'general',
    label: 'General',
    icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z',
  },
  {
    id: 'providers',
    label: 'Providers',
    icon: 'M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zM7 11V7a5 5 0 0110 0v4',
  },
  {
    id: 'memory',
    label: 'Memory',
    icon: 'M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z',
  },
  {
    id: 'profile',
    label: 'Profile',
    icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
  },
  {
    id: 'appearance',
    label: 'Appearance',
    icon: 'M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01',
  },
  { id: 'connection', label: 'Connection', icon: 'M13 10V3L4 14h7v7l9-11h-7z' },
];

export default function SettingsPage() {
  const { user } = useAuth();
  // Profile and settings read through tRPC; the session user is the fallback
  // while the queries are in flight.
  const { data: profile } = useCurrentUser();
  const { data: settingsData } = useSettings();
  const updateSettings = useUpdateSettings();
  const account = profile ?? user;
  const [activeTab, setActiveTab] = useState('general');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState(false);

  // Memory is read through tRPC; the queries run only while the tab is open.
  const memoryTab = activeTab === 'memory';
  const { data: memories = [], isLoading: memoriesLoading } = useMemories(memoryTab);
  const { data: memorySettings } = useMemorySettings(memoryTab);
  const { data: operations = [] } = useMemoryOperations(memoryTab);
  const updateMemorySettings = useUpdateMemorySettings();
  const updateMemory = useUpdateMemory();
  const deleteMemory = useDeleteMemory();
  const resolveOperation = useResolveMemoryOperation();
  const memoryEnabled = memorySettings?.enabled ?? false;

  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [deletingMemoryId, setDeletingMemoryId] = useState<string | null>(null);

  useEffect(() => {
    if (settingsData) setSettings(settingsData);
  }, [settingsData]);

  const handleToggleMemory = (enabled: boolean) => {
    updateMemorySettings.mutate({ enabled });
  };

  const handleStartEdit = (memory: {
    id: string;
    summary: string | null;
    details: string | null;
  }) => {
    setEditingMemoryId(memory.id);
    setEditingContent(memory.summary ?? memory.details ?? '');
  };

  const handleCancelEdit = () => {
    setEditingMemoryId(null);
    setEditingContent('');
  };

  const handleSaveMemory = (memoryId: string) => {
    updateMemory.mutate(
      { memoryId, summary: editingContent },
      {
        onSuccess: () => {
          setEditingMemoryId(null);
          setEditingContent('');
        },
        onError: (err) => logger.error('Failed to update memory:', err),
      },
    );
  };

  const handleDeleteMemory = (memoryId: string) => {
    setDeletingMemoryId(memoryId);
  };

  const confirmDeleteMemory = () => {
    if (!deletingMemoryId) return;
    deleteMemory.mutate(
      { memoryId: deletingMemoryId },
      { onSettled: () => setDeletingMemoryId(null) },
    );
  };

  const handleSave = () => {
    updateSettings.mutate(settings, {
      onSuccess: () => {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      },
      onError: (err) => logger.error('Failed to save settings:', err),
    });
  };

  return (
    <div className="h-full overflow-y-auto p-3">
      <div className="mx-auto max-w-4xl rounded-2xl bg-white px-6 py-8 shadow-md">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-text-primary text-2xl font-bold">Settings</h1>
          <p className="text-text-secondary mt-1 text-sm">
            Manage your account and application preferences
          </p>
        </div>

        <div className="flex gap-8">
          {/* Tabs sidebar */}
          <nav className="w-48 shrink-0">
            <ul className="space-y-1">
              {TABS.map((tab) => (
                <li key={tab.id}>
                  <button
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex w-full items-center space-x-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                      activeTab === tab.id
                        ? 'bg-primary/10 text-primary font-medium'
                        : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary'
                    }`}
                  >
                    <svg
                      className="h-[18px] w-[18px]"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.8}
                        d={tab.icon}
                      />
                    </svg>
                    <span>{tab.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          {/* Content */}
          <div className="min-w-0 flex-1">
            {activeTab === 'general' && (
              <div className="space-y-8">
                <Section title="Show Timestamps" desc="Display timestamps on chat messages.">
                  <Toggle
                    checked={settings.show_timestamps}
                    onChange={(val) => setSettings({ ...settings, show_timestamps: val })}
                  />
                </Section>

                <Section
                  title="Welcome Message"
                  desc="Customize the initial greeting message shown in new conversations."
                >
                  <div className="prose prose-sm border-border max-w-none overflow-hidden rounded-lg border">
                    <SimpleMDE
                      value={settings.welcome_message || ''}
                      onChange={(value) => setSettings({ ...settings, welcome_message: value })}
                      options={{
                        spellChecker: false,
                        maxHeight: '150px',
                        status: false,
                        toolbar: [
                          'bold',
                          'italic',
                          'heading',
                          '|',
                          'quote',
                          'code',
                          'unordered-list',
                          'ordered-list',
                          '|',
                          'preview',
                          'guide',
                        ],
                      }}
                    />
                  </div>
                </Section>
              </div>
            )}

            {activeTab === 'providers' && <ProviderCredentialsPanel />}

            {activeTab === 'memory' && (
              <div className="space-y-8">
                <Section
                  title="Memory Collection"
                  desc="When enabled, the AI will learn and remember facts about you from conversations."
                >
                  <div className="bg-muted border-border flex items-center justify-between rounded-lg border p-4">
                    <div>
                      <p className="text-text-primary text-sm font-medium">
                        {memoryEnabled ? 'Memory is active' : 'Memory is paused'}
                      </p>
                      <p className="text-text-muted mt-0.5 text-xs">
                        {memoryEnabled
                          ? 'The AI collects personal facts from conversations to personalize responses.'
                          : 'The AI will not collect new facts from conversations.'}
                      </p>
                    </div>
                    <Toggle checked={memoryEnabled} onChange={handleToggleMemory} />
                  </div>
                </Section>

                <Section
                  title="Stored Memories"
                  desc={`The AI has learned ${memories.length} fact${memories.length !== 1 ? 's' : ''} about you. You can edit or delete any of them.`}
                >
                  {memoriesLoading ? (
                    <div className="text-text-muted py-8 text-center text-sm">
                      Loading memories...
                    </div>
                  ) : memories.length === 0 ? (
                    <div className="border-border rounded-lg border border-dashed py-8 text-center">
                      <svg
                        className="text-text-muted mx-auto mb-2 h-10 w-10"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.5}
                          d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                        />
                      </svg>
                      <p className="text-text-muted text-sm">No memories yet</p>
                      <p className="text-text-muted mt-1 text-xs">
                        Start chatting and the AI will learn about you.
                      </p>
                    </div>
                  ) : (
                    <div className="max-h-112 space-y-2 overflow-y-auto pr-1">
                      {memories.map((memory) => (
                        <div
                          key={memory.id}
                          className="group border-border hover:border-primary/30 rounded-lg border bg-white p-3 transition-colors"
                        >
                          {editingMemoryId === memory.id ? (
                            <div className="space-y-2">
                              <textarea
                                value={editingContent}
                                onChange={(e) => setEditingContent(e.target.value)}
                                rows={2}
                                className="bg-muted text-text-primary border-border focus:ring-primary w-full resize-none rounded-lg border px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:outline-none"
                                autoFocus
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={handleCancelEdit}
                                  className="text-text-secondary border-border hover:bg-bg-tertiary rounded-md border bg-white px-3 py-1 text-xs transition-colors"
                                >
                                  Cancel
                                </button>
                                <button
                                  onClick={() => handleSaveMemory(memory.id)}
                                  className="bg-primary hover:bg-primary-dark rounded-md px-3 py-1 text-xs text-white transition-colors"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-3">
                              <p className="text-text-primary flex-1 text-sm leading-relaxed">
                                {memory.summary ?? memory.details ?? ''}
                              </p>
                              <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                                <button
                                  onClick={() => handleStartEdit(memory)}
                                  className="text-text-muted hover:text-primary hover:bg-primary/5 rounded-md p-1.5 transition-colors"
                                  title="Edit"
                                >
                                  <svg
                                    className="h-3.5 w-3.5"
                                    fill="none"
                                    stroke="currentColor"
                                    viewBox="0 0 24 24"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                    />
                                  </svg>
                                </button>
                                <button
                                  onClick={() => handleDeleteMemory(memory.id)}
                                  className="text-text-muted rounded-md p-1.5 transition-colors hover:bg-red-50 hover:text-red-500"
                                  title="Delete"
                                >
                                  <svg
                                    className="h-3.5 w-3.5"
                                    fill="none"
                                    stroke="currentColor"
                                    viewBox="0 0 24 24"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                    />
                                  </svg>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Section>

                {operations.length > 0 && (
                  <Section
                    title="Pending Review"
                    desc={`${operations.length} memory update${operations.length !== 1 ? 's' : ''} waiting for your decision.`}
                  >
                    <div className="space-y-2">
                      {operations.map((operation) => (
                        <div
                          key={operation.id}
                          className="border-border flex items-start justify-between gap-3 rounded-lg border bg-white p-3"
                        >
                          <p className="text-text-primary flex-1 text-sm">
                            {typeof operation.after?.summary === 'string'
                              ? operation.after.summary
                              : operation.op}
                          </p>
                          <div className="flex shrink-0 gap-2">
                            <button
                              onClick={() =>
                                resolveOperation.mutate({
                                  operationId: operation.id,
                                  decision: 'apply',
                                })
                              }
                              className="bg-primary hover:bg-primary-dark rounded-md px-3 py-1 text-xs text-white transition-colors"
                            >
                              Keep
                            </button>
                            <button
                              onClick={() =>
                                resolveOperation.mutate({
                                  operationId: operation.id,
                                  decision: 'reject',
                                })
                              }
                              className="text-text-secondary border-border hover:bg-bg-tertiary rounded-md border bg-white px-3 py-1 text-xs transition-colors"
                            >
                              Discard
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Section>
                )}
                <Section
                  title="Ask about your memories"
                  desc="Chat with the Memory Agent to see, add, edit or forget what is remembered."
                >
                  <MemoryAgentChat />
                </Section>
              </div>
            )}

            {/* Delete memory confirmation modal */}
            {deletingMemoryId && (
              <div className="bg-opacity-40 animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black backdrop-blur-sm">
                <div className="border-border mx-4 w-full max-w-sm rounded-xl border bg-white p-6 shadow-2xl">
                  <div className="mb-4 flex items-center space-x-3 text-red-600">
                    <div className="rounded-full bg-red-100 p-2">
                      <svg
                        className="h-5 w-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </div>
                    <h3 className="text-base font-semibold text-gray-900">Delete Memory</h3>
                  </div>
                  <p className="text-text-secondary mb-5 text-sm">
                    Are you sure you want to delete this memory? The AI will no longer remember this
                    fact about you.
                  </p>
                  <div className="flex space-x-3">
                    <button
                      onClick={() => setDeletingMemoryId(null)}
                      className="border-border text-text-secondary hover:bg-muted flex-1 rounded-lg border bg-white px-4 py-2 text-sm font-medium transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={confirmDeleteMemory}
                      className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-700"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'profile' && (
              <div className="space-y-8">
                <Section title="Account Information" desc="Your personal details.">
                  <div className="mb-6 flex items-center space-x-4">
                    <div className="bg-primary flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white">
                      {account?.fullName?.charAt(0).toUpperCase() || 'U'}
                    </div>
                    <div>
                      <p className="text-text-primary text-lg font-semibold">
                        {account?.fullName || 'User'}
                      </p>
                      <p className="text-text-secondary text-sm">{account?.email || ''}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    <Field label="Full Name" value={account?.fullName || ''} readOnly />
                    <Field label="Email" value={account?.email || ''} readOnly />
                  </div>
                </Section>
              </div>
            )}

            {activeTab === 'appearance' && (
              <div className="space-y-8">
                <Section title="Theme" desc="Choose the visual theme for the application.">
                  <select
                    value={settings.theme}
                    onChange={(e) => setSettings({ ...settings, theme: e.target.value })}
                    className="bg-muted text-text-primary border-border focus:ring-primary w-full max-w-xs rounded-lg border px-3 py-2.5 transition-all focus:border-transparent focus:ring-2 focus:outline-none"
                  >
                    <option value="light-green">Light Green (Default)</option>
                    <option value="dark">Dark (Coming Soon)</option>
                  </select>
                </Section>
              </div>
            )}

            {activeTab === 'connection' && (
              <div className="space-y-8">
                <Section
                  title="Connection Status"
                  desc="Current connection state to the backend server."
                >
                  <div className="bg-muted border-border rounded-lg border p-4">
                    <ConnectionStatus status="connected" />
                  </div>
                </Section>
              </div>
            )}

            {/* Save button */}
            <div className="border-border mt-10 flex items-center justify-end space-x-3 border-t pt-6">
              {saved && (
                <span className="animate-fade-in text-sm font-medium text-green-600">
                  Settings saved!
                </span>
              )}
              <button
                onClick={handleSave}
                className="bg-primary hover:bg-primary-dark rounded-lg px-6 py-2.5 font-medium text-white shadow-sm transition-colors hover:shadow-md"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---- Small helper components ---- */

function Section({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-text-primary text-base font-semibold">{title}</h3>
      {desc && <p className="text-text-secondary mt-0.5 mb-4 text-sm">{desc}</p>}
      {children}
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="relative inline-flex cursor-pointer items-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <div className="peer peer-checked:bg-primary h-6 w-11 rounded-full bg-gray-200 peer-focus:outline-none after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white"></div>
    </label>
  );
}

function Field({ label, value, readOnly }: { label: string; value: string; readOnly?: boolean }) {
  return (
    <div>
      <label className="text-text-secondary mb-1.5 block text-sm font-medium">{label}</label>
      <input
        type="text"
        value={value}
        readOnly={readOnly}
        className="bg-muted text-text-primary border-border focus:ring-primary w-full rounded-lg border px-3 py-2.5 transition-all read-only:cursor-default read-only:opacity-70 focus:border-transparent focus:ring-2 focus:outline-none"
      />
    </div>
  );
}
