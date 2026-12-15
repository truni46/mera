import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type KeyboardEvent,
  type ClipboardEvent,
} from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  FileText,
  KeyRound,
  Plus,
  Search,
  Square,
  X,
} from 'lucide-react';
import ProviderIcon from '../ProviderIcon';
import SlashCommandMenu from './SlashCommandMenu';
import ModelHoverCard from './ModelHoverCard';
import { DocumentPickerModal } from '@/modules/knowledge';
import { useAgents } from '@/modules/agent';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import modelService from '../../services/modelService';
import type {
  ChatModelOption,
  DocumentItem,
  ModelCatalog,
  ModelSelection,
  ReasoningEffort,
} from '../../types';

interface SlashCommand {
  [key: string]: unknown;
  id: string;
  label: string;
  description: string;
  command: string;
}

const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: '/agents:research',
    label: '/agents:research',
    description: 'Search and gather information',
    command: '/agents:research',
  },
  {
    id: '/agents:plan',
    label: '/agents:plan',
    description: 'Create an execution plan',
    command: '/agents:plan',
  },
  {
    id: '/agents:implement',
    label: '/agents:implement',
    description: 'Write code or documents',
    command: '/agents:implement',
  },
  {
    id: '/agents:report',
    label: '/agents:report',
    description: 'Generate a summary report',
    command: '/agents:report',
  },
  {
    id: '/agents:browser',
    label: '/agents:browser',
    description: 'Automate browser actions',
    command: '/agents:browser',
  },
];

function matchCommand(query: string): SlashCommand | undefined {
  const q = query.toLowerCase();
  return SLASH_COMMANDS.find((c) => {
    const full = c.command.slice(1);
    const short = full.split(':')[1] || full;
    return full === q || short === q;
  });
}

function filterCommands(query: string): SlashCommand[] {
  const q = query.toLowerCase();
  return SLASH_COMMANDS.filter((c) => {
    const full = c.command.slice(1);
    const short = full.split(':')[1] || full;
    return full.startsWith(q) || short.startsWith(q);
  });
}

function getSlashCommand(text: string): { resolved: string; raw: string } | null {
  const match = text.match(/^(\/[\w:]+)/);
  if (!match) return null;
  const raw = match[1].slice(1);
  const found = matchCommand(raw);
  if (!found) return null;
  return { resolved: found.command, raw: match[1] };
}

function getFileColorConfig(filename?: string): { bg: string; icon: string } {
  const ext = filename?.split('.').pop()?.toLowerCase();
  if (ext === 'doc' || ext === 'docx')
    return { bg: 'bg-blue-50 border-blue-100', icon: 'bg-[#0084FF]' };
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv')
    return { bg: 'bg-green-50 border-green-200', icon: 'bg-green-500' };
  if (ext === 'pdf') return { bg: 'bg-orange-50 border-orange-200', icon: 'bg-[#ff6b00]' };
  return { bg: 'bg-gray-100 border-gray-200', icon: 'bg-gray-500' };
}

type AttachedDoc = DocumentItem & { active?: boolean };

const STORAGE_KEY = 'mera:model-selection';

const EFFORT_OPTIONS: { label: string; value: ReasoningEffort }[] = [
  { label: 'Low', value: 'low' },
  { label: 'Medium', value: 'medium' },
  { label: 'High', value: 'high' },
];

function readStoredSelection(): ModelSelection | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<ModelSelection>;
    if (typeof parsed.provider !== 'string' || typeof parsed.model !== 'string') return null;

    return {
      ...(parsed.effort === undefined ? {} : { effort: parsed.effort }),
      model: parsed.model,
      name: parsed.name ?? parsed.model,
      provider: parsed.provider,
      providerLabel: parsed.providerLabel ?? parsed.provider,
    };
  } catch {
    return null;
  }
}

/** Chat models are the only choices the composer can send a turn with. */
function chatOptionsFrom(catalog: ModelCatalog): ChatModelOption[] {
  return catalog.providers.flatMap((entry) =>
    entry.models
      .filter((model) => model.type === 'chat')
      .map((model) => ({
        model: model.id,
        name: model.name,
        provider: entry.provider,
        providerLabel: entry.label,
        ...(model.reasoningEfforts === undefined
          ? {}
          : { reasoningEfforts: model.reasoningEfforts }),
        ...(model.contextWindowTokens === undefined
          ? {}
          : { contextWindowTokens: model.contextWindowTokens }),
        ...(model.maxOutput === undefined ? {} : { maxOutput: model.maxOutput }),
        ...(model.modalities === undefined ? {} : { modalities: model.modalities }),
        ...(model.pricing === undefined ? {} : { pricing: model.pricing }),
        ...(model.releasedAt === undefined ? {} : { releasedAt: model.releasedAt }),
      })),
  );
}

/** Keeps the effort only while the selected model accepts it. */
function keepSupportedEffort(
  option: { reasoningEfforts?: ReasoningEffort[] },
  previous: ModelSelection | null,
): ReasoningEffort | undefined {
  const efforts = option.reasoningEfforts;
  if (efforts === undefined || efforts.length === 0) return undefined;
  if (previous?.effort !== undefined && efforts.includes(previous.effort)) return previous.effort;

  return efforts.includes('high') ? 'high' : efforts[0];
}

/** Prefer the stored choice when the server still offers it, else the default. */
function resolveSelection(
  previous: ModelSelection | null,
  options: ChatModelOption[],
  current: ModelCatalog['current'],
): ModelSelection | null {
  if (options.length === 0) return null;

  const stored = previous
    ? options.find(
        (option) => option.provider === previous.provider && option.model === previous.model,
      )
    : undefined;
  if (stored) {
    return { ...stored, effort: keepSupportedEffort(stored, previous) };
  }

  const preferred =
    current === null
      ? undefined
      : options.find(
          (option) => option.provider === current.provider && option.model === current.model,
        );

  const first = preferred ?? options[0];
  return { ...first, effort: keepSupportedEffort(first, previous) };
}

interface ChatInputProps {
  conversationId: string | null;
  /** Agent bound to the open conversation, so the picker shows it again. */
  conversationAgentId?: string | null;
  onSend: (message: string, selection?: ModelSelection, agentId?: string | null) => void;
  disabled?: boolean;
  selectedDocs?: AttachedDoc[];
  onDocumentsConfirm: (docs: DocumentItem[]) => void;
  onDocumentRemove: (docId: string) => void;
  isStreaming?: boolean;
  onStop: () => void;
}

export default function ChatInput({
  conversationId,
  conversationAgentId = null,
  onSend,
  disabled = false,
  selectedDocs = [],
  onDocumentsConfirm,
  onDocumentRemove,
  isStreaming = false,
  onStop,
}: ChatInputProps) {
  const [message, setMessage] = useState('');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDoc[]>([]);
  const draftsRef = useRef<Record<string, string>>({});
  const prevConvIdRef = useRef(conversationId);

  // If a doc is removed from the parent selectedDocs (e.g. via DocumentListPanel),
  // remove it from the input chips too
  useEffect(() => {
    setAttachedDocs((prev) => prev.filter((d) => selectedDocs.some((sd) => sd.id === d.id)));
  }, [selectedDocs]);

  useEffect(() => {
    if (prevConvIdRef.current !== conversationId) {
      draftsRef.current[prevConvIdRef.current ?? ''] = message;

      const nextMessage = draftsRef.current[conversationId ?? ''] || '';
      setMessage(nextMessage);
      setAttachedDocs([]);

      if (editorRef.current) {
        editorRef.current.textContent = nextMessage;
      }

      prevConvIdRef.current = conversationId;
    }
  }, [conversationId, message]);

  const [showCommands, setShowCommands] = useState(false);
  const [filteredCommands, setFilteredCommands] = useState<SlashCommand[]>(SLASH_COMMANDS);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showDocPicker, setShowDocPicker] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const isComposing = useRef(false);
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [selection, setSelection] = useState<ModelSelection | null>(readStoredSelection);
  const [modelOpen, setModelOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [agentId, setAgentId] = useState<string | null>(conversationAgentId);
  const agents = useAgents();

  // A conversation remembers its agent; the picker follows the open thread.
  useEffect(() => {
    setAgentId(conversationAgentId);
  }, [conversationId, conversationAgentId]);

  useEffect(() => {
    let active = true;

    modelService
      .list()
      .then((data) => {
        if (!active) return;
        setCatalog(data);
        setSelection((previous) => resolveSelection(previous, chatOptionsFrom(data), data.current));
      })
      .catch((error: unknown) => {
        // The composer still sends with the deployment default when this fails.
        console.warn('[ChatInput] failed to load chat models:', error);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (selection === null) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
    } catch (error) {
      console.warn('[ChatInput] failed to persist model selection:', error);
    }
  }, [selection]);

  const chooseModel = (option: ChatModelOption) => {
    setSelection((previous) => ({ ...option, effort: keepSupportedEffort(option, previous) }));
  };

  const chooseEffort = (effort: ReasoningEffort) => {
    setSelection((previous) => (previous === null ? previous : { ...previous, effort }));
  };

  const effortAvailable = (selection?.reasoningEfforts?.length ?? 0) > 0;
  const activeAgent = agents.data?.find((agent) => agent.id === agentId) ?? null;

  // The picker searches display names, raw ids and provider names.
  const modelOptions = catalog === null ? [] : chatOptionsFrom(catalog);
  const modelQueryTrimmed = modelQuery.trim().toLowerCase();
  const filteredModels =
    modelQueryTrimmed === ''
      ? modelOptions
      : modelOptions.filter(
          (option) =>
            option.name.toLowerCase().includes(modelQueryTrimmed) ||
            option.model.toLowerCase().includes(modelQueryTrimmed) ||
            option.providerLabel.toLowerCase().includes(modelQueryTrimmed) ||
            option.provider.toLowerCase().includes(modelQueryTrimmed),
        );

  useEffect(() => {
    if (message.startsWith('/')) {
      const query = message.slice(1).toLowerCase().split(' ')[0];
      const hasSpace = message.includes(' ');
      if (hasSpace && matchCommand(query)) {
        setShowCommands(false);
        return;
      }
      const filtered = filterCommands(query);
      setFilteredCommands(filtered);
      setShowCommands(filtered.length > 0);
      setSelectedIndex(0);
    } else {
      setShowCommands(false);
    }
  }, [message]);

  const renderHighlighted = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;

    const cmd = getSlashCommand(message);
    if (cmd) {
      const rest = message.slice(cmd.raw.length);
      const html = `<span class="slash-cmd" style="color:#007E6E;font-weight:600;">${cmd.raw}</span>${escapeHtml(rest)}`;
      if (el.innerHTML !== html) {
        const offset = getCaretOffset(el);
        el.innerHTML = html;
        restoreCaret(el, offset);
      }
    } else {
      const text = el.textContent || '';
      if (text !== message) {
        const offset = getCaretOffset(el);
        el.textContent = message;
        restoreCaret(el, offset);
      }
    }
  }, [message]);

  useEffect(() => {
    renderHighlighted();
  }, [message, renderHighlighted]);

  const selectCommand = (cmd: SlashCommand) => {
    const newMsg = cmd.command + ' ';
    setMessage(newMsg);
    setShowCommands(false);
    requestAnimationFrame(() => {
      const el = editorRef.current;
      if (!el) return;
      el.focus();
      const totalLen = newMsg.length;
      restoreCaret(el, totalLen);
    });
  };

  const handleSend = () => {
    if (message.trim() && !disabled) {
      let toSend = message.trim();
      const cmd = getSlashCommand(toSend);
      if (cmd && cmd.resolved !== cmd.raw) {
        toSend = cmd.resolved + toSend.slice(cmd.raw.length);
      }
      onSend(toSend, selection ?? undefined, agentId);
      setMessage('');
      setAttachedDocs([]);
      if (editorRef.current) {
        editorRef.current.textContent = '';
      }
      setShowCommands(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isComposing.current) return;

    if (showCommands) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredCommands.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        selectCommand(filteredCommands[selectedIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowCommands(false);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        selectCommand(filteredCommands[selectedIndex]);
        return;
      }
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInput = () => {
    const text = editorRef.current?.textContent || '';
    setMessage(text);
  };

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, text);
  };

  const canSend = Boolean(message.trim()) && !disabled;
  const visibleDocs = attachedDocs.filter((d) => d.active !== false);

  return (
    <div className="bg-transparent p-4">
      <div className="mx-auto max-w-3xl">
        <div className="border-border rounded-2xl border bg-white shadow-sm transition-shadow focus-within:shadow-md">
          {visibleDocs.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3 pt-3 pb-1">
              {visibleDocs.map((doc) => {
                const colors = getFileColorConfig(doc.filename);
                return (
                  <Attachment key={doc.id} size="sm" className={colors.bg}>
                    <AttachmentMedia className={colors.icon}>
                      <FileText className="text-white" />
                    </AttachmentMedia>
                    <AttachmentContent>
                      <AttachmentTitle className="text-gray-800">{doc.filename}</AttachmentTitle>
                    </AttachmentContent>
                    <AttachmentActions>
                      <AttachmentAction
                        aria-label={`Remove ${doc.filename}`}
                        onClick={() => onDocumentRemove(doc.id)}
                      >
                        <X />
                      </AttachmentAction>
                    </AttachmentActions>
                  </Attachment>
                );
              })}
            </div>
          )}

          <div className="relative px-4 pt-4">
            <SlashCommandMenu<SlashCommand>
              items={filteredCommands}
              selectedIndex={selectedIndex}
              visible={showCommands}
              position="top"
              onSelect={(item) => selectCommand(item)}
              onHover={(index) => setSelectedIndex(index)}
            />

            <div
              ref={editorRef}
              contentEditable={!disabled}
              onInput={handleInput}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              onCompositionStart={() => {
                isComposing.current = true;
              }}
              onCompositionEnd={() => {
                isComposing.current = false;
                handleInput();
              }}
              data-placeholder="Ask something ..."
              className="chat-editor text-text-primary empty:before:text-text-muted max-h-[200px] min-h-[24px] w-full resize-none overflow-y-auto bg-transparent text-sm wrap-break-word whitespace-pre-wrap empty:before:content-[attr(data-placeholder)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              role="textbox"
              style={{ lineHeight: 1.5 }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-2 pt-2 pb-2">
            <div className="flex min-w-0 items-center">
              <button
                type="button"
                aria-label="Add documents"
                title="Add documents"
                onClick={() => setShowDocPicker(true)}
                className="text-text-secondary hover:text-text-primary flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors hover:bg-gray-100"
              >
                <Plus className="size-[18px]" />
              </button>

              {catalog !== null && modelOptions.length === 0 ? (
                <a
                  href="/settings"
                  className="text-text-secondary hover:text-text-primary flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm transition-colors hover:bg-gray-100"
                >
                  <KeyRound className="size-4 shrink-0" />
                  Add an API key
                </a>
              ) : (
                <Popover
                  open={modelOpen}
                  onOpenChange={(open) => {
                    setModelOpen(open);
                    if (!open) setModelQuery('');
                  }}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      disabled={catalog === null || modelOptions.length === 0}
                      className="text-text-secondary hover:text-text-primary flex h-9 min-w-0 items-center gap-1.5 rounded-xl px-2.5 text-sm transition-colors hover:bg-gray-100 disabled:cursor-default disabled:opacity-60"
                    >
                      {selection !== null && <ProviderIcon provider={selection.provider} />}
                      <span className="max-w-[230px] truncate">
                        {selection?.name ?? 'Select model'}
                      </span>
                      <ChevronDown className="size-4 shrink-0" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[340px] p-0">
                    <div className="border-border flex items-center gap-2 border-b px-3 py-2">
                      <Search className="text-text-muted size-4 shrink-0" />
                      <input
                        autoFocus
                        value={modelQuery}
                        onChange={(event) => setModelQuery(event.target.value)}
                        placeholder="Search model or provider"
                        aria-label="Search model or provider"
                        className="text-text-primary placeholder:text-text-muted w-full bg-transparent text-sm outline-none"
                      />
                    </div>
                    <div className="custom-scrollbar max-h-72 overflow-y-auto p-1">
                      {filteredModels.length === 0 ? (
                        <p className="text-text-muted px-2 py-3 text-sm">
                          No model matches “{modelQuery.trim()}”
                        </p>
                      ) : (
                        filteredModels.map((option) => {
                          const active =
                            selection?.provider === option.provider &&
                            selection?.model === option.model;

                          return (
                            <ModelHoverCard
                              key={`${option.provider}/${option.model}`}
                              model={option}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  chooseModel(option);
                                  setModelOpen(false);
                                  setModelQuery('');
                                }}
                                className={`hover:bg-muted flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${
                                  active ? 'bg-muted font-medium' : ''
                                }`}
                              >
                                <ProviderIcon provider={option.provider} />
                                <span className="truncate">{option.name}</span>
                                {active && (
                                  <Check className="text-primary ml-auto size-4 shrink-0" />
                                )}
                              </button>
                            </ModelHoverCard>
                          );
                        })
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
              )}

              {effortAvailable && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="text-text-secondary hover:text-text-primary flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm transition-colors hover:bg-gray-100"
                    >
                      <span>
                        {EFFORT_OPTIONS.find((option) => option.value === selection?.effort)
                          ?.label ?? 'High'}
                      </span>
                      <ChevronDown className="size-4 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {EFFORT_OPTIONS.map((option) => (
                      <DropdownMenuItem
                        key={option.value}
                        onSelect={() => chooseEffort(option.value)}
                      >
                        {option.label}
                        {selection?.effort === option.value && <Check className="ml-auto size-4" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Select agent"
                    title="Select agent"
                    className="text-text-secondary hover:text-text-primary flex h-9 min-w-0 items-center gap-1.5 rounded-xl px-2.5 text-sm transition-colors hover:bg-gray-100"
                  >
                    <Bot className="size-4 shrink-0" />
                    <span className="max-w-[140px] truncate">{activeAgent?.name ?? 'Agent'}</span>
                    <ChevronDown className="size-4 shrink-0" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-56">
                  <DropdownMenuItem onSelect={() => setAgentId(null)}>
                    <span>Default assistant</span>
                    {agentId === null && <Check className="ml-auto size-4" />}
                  </DropdownMenuItem>
                  {(agents.data ?? []).map((agent) => (
                    <DropdownMenuItem key={agent.id} onSelect={() => setAgentId(agent.id)}>
                      <span className="max-w-[200px] truncate">{agent.name}</span>
                      {agentId === agent.id && <Check className="ml-auto size-4" />}
                    </DropdownMenuItem>
                  ))}
                  {agents.data !== undefined && agents.data.length === 0 && (
                    <div className="text-text-muted px-2 py-1.5 text-xs">No agents yet</div>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              {isStreaming ? (
                <button
                  type="button"
                  aria-label="Stop response"
                  title="Stop response"
                  onClick={onStop}
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white transition-colors hover:bg-red-700"
                >
                  <Square className="size-4 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Send message"
                  title="Send message"
                  disabled={!canSend}
                  onClick={handleSend}
                  className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-white transition-colors ${
                    canSend ? 'bg-gray-900 hover:bg-gray-800' : 'cursor-not-allowed bg-gray-300'
                  }`}
                >
                  <ArrowUp className="size-[18px]" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="text-text-muted mt-3 text-center text-xs font-medium opacity-80 md:text-sm">
          Mera can make mistakes, please check the response.
        </div>
      </div>

      {showDocPicker && (
        <DocumentPickerModal
          onConfirm={(docs) => {
            onDocumentsConfirm(docs);
            setAttachedDocs(docs);
            setShowDocPicker(false);
          }}
          onClose={() => setShowDocPicker(false)}
          selectedIds={attachedDocs.map((d) => d.id)}
        />
      )}
    </div>
  );
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function getCaretOffset(el: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return 0;
  const range = sel.getRangeAt(0).cloneRange();
  range.selectNodeContents(el);
  range.setEnd(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
  return range.toString().length;
}

function restoreCaret(el: HTMLElement, offset: number): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  let current = 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const len = node.textContent?.length ?? 0;
    if (current + len >= offset) {
      range.setStart(node, offset - current);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    current += len;
  }
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}
