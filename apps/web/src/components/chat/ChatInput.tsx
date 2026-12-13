import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type KeyboardEvent,
  type ClipboardEvent,
} from 'react';
import { ArrowUp, Check, ChevronDown, FileText, Plus, Square, X } from 'lucide-react';
import SlashCommandMenu from './SlashCommandMenu';
import { DocumentPickerModal } from '@/modules/knowledge';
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
  ChatModelCatalog,
  ChatModelOption,
  DocumentItem,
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
      label: parsed.label ?? `${parsed.provider} / ${parsed.model}`,
      model: parsed.model,
      provider: parsed.provider,
    };
  } catch {
    return null;
  }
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

/** Prefer the stored choice when the server still offers it, else the deployment default. */
function resolveSelection(
  previous: ModelSelection | null,
  catalog: ChatModelCatalog,
): ModelSelection | null {
  if (catalog.models.length === 0) return null;

  const stored = previous
    ? catalog.models.find(
        (option) => option.provider === previous.provider && option.model === previous.model,
      )
    : undefined;
  if (stored) {
    return { ...stored, effort: keepSupportedEffort(stored, previous) };
  }

  const current =
    catalog.models.find(
      (option) =>
        option.provider === catalog.current.provider && option.model === catalog.current.model,
    ) ?? catalog.models[0];

  return { ...current, effort: keepSupportedEffort(current, previous) };
}

interface ChatInputProps {
  conversationId: string | null;
  onSend: (message: string, selection?: ModelSelection) => void;
  disabled?: boolean;
  selectedDocs?: AttachedDoc[];
  onDocumentsConfirm: (docs: DocumentItem[]) => void;
  onDocumentRemove: (docId: string) => void;
  isStreaming?: boolean;
  onStop: () => void;
}

export default function ChatInput({
  conversationId,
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
  const [catalog, setCatalog] = useState<ChatModelCatalog | null>(null);
  const [selection, setSelection] = useState<ModelSelection | null>(readStoredSelection);

  useEffect(() => {
    let active = true;

    modelService
      .list()
      .then((data) => {
        if (!active) return;
        setCatalog(data);
        setSelection((previous) => resolveSelection(previous, data));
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
      onSend(toSend, selection ?? undefined);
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
              data-placeholder="Ask anything, / for commands, @ for context..."
              className="chat-editor text-text-primary empty:before:text-text-muted max-h-[200px] min-h-[24px] w-full resize-none overflow-y-auto bg-transparent text-[15px] wrap-break-word whitespace-pre-wrap empty:before:content-[attr(data-placeholder)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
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
                className="text-text-secondary hover:text-text-primary flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-gray-100"
              >
                <Plus className="size-[18px]" />
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    disabled={catalog === null || catalog.models.length === 0}
                    className="text-text-secondary hover:text-text-primary flex min-w-0 items-center gap-1 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-gray-100 disabled:cursor-default disabled:opacity-60"
                  >
                    <span className="max-w-[230px] truncate">
                      {selection?.label ?? 'Default model'}
                    </span>
                    <ChevronDown className="size-4 shrink-0" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-64">
                  {catalog?.models.map((option) => {
                    const active =
                      selection?.provider === option.provider && selection?.model === option.model;

                    return (
                      <DropdownMenuItem
                        key={`${option.provider}/${option.model}`}
                        onSelect={() => chooseModel(option)}
                      >
                        <span className="truncate">{option.label}</span>
                        {active && <Check className="ml-auto size-4" />}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>

              {effortAvailable && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="text-text-secondary hover:text-text-primary flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-gray-100"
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

            {isStreaming ? (
              <button
                type="button"
                aria-label="Stop response"
                title="Dừng phản hồi"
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
