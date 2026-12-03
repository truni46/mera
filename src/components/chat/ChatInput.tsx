import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type KeyboardEvent,
  type ClipboardEvent,
} from 'react';
import { ArrowUp, FileText, Mic, Plus, Square, X } from 'lucide-react';
import SlashCommandMenu from './SlashCommandMenu';
import QuotaWidget from '../QuotaWidget';
import DocumentPickerModal from '../document/DocumentPickerModal';
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment';
import { InputGroup, InputGroupButton } from '@/components/ui/input-group';
import type { DocumentItem, QuotaStatus } from '../../types';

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

interface ChatInputProps {
  conversationId: string | null;
  onSend: (message: string) => void;
  disabled?: boolean;
  quotaBlocked?: boolean;
  quota?: QuotaStatus | null;
  quotaWarning?: boolean;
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
  quotaBlocked = false,
  quota = null,
  quotaWarning = false,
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
      onSend(toSend);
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
        <InputGroup className="border-border has-[[data-slot=input-group-control]:focus-visible]:border-border h-auto flex-col items-stretch gap-0 rounded-3xl bg-white py-0 shadow-lg transition-shadow hover:shadow-xl has-[[data-slot=input-group-control]:focus-visible]:ring-0">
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

          <div className="flex items-end gap-1 p-2">
            <div className="flex shrink-0 items-center gap-0.5">
              <InputGroupButton
                size="icon-sm"
                className="rounded-full"
                aria-label="Add documents"
                onClick={() => setShowDocPicker(true)}
              >
                <Plus />
              </InputGroupButton>
              {quota && <QuotaWidget quota={quota} warning={quotaWarning} inline />}
            </div>

            <div className="relative min-w-0 flex-1 pt-2">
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
                data-slot="input-group-control"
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
                data-placeholder="Say something..."
                className="chat-editor text-text-primary empty:before:text-text-muted mb-1 ml-1 max-h-[200px] w-full resize-none overflow-y-auto bg-transparent text-sm leading-normal wrap-break-word whitespace-pre-wrap empty:before:content-[attr(data-placeholder)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-base"
                role="textbox"
                style={{ minHeight: '24px', lineHeight: 1.5 }}
              />
            </div>

            {isStreaming ? (
              <InputGroupButton
                size="icon-sm"
                variant="destructive"
                className="rounded-full"
                aria-label="Stop response"
                title="Dừng phản hồi"
                onClick={onStop}
              >
                <Square className="fill-current" />
              </InputGroupButton>
            ) : (
              <InputGroupButton
                size="icon-sm"
                variant={canSend ? 'default' : 'ghost'}
                className="rounded-full"
                aria-label={canSend ? 'Send message' : 'Record'}
                title={canSend ? 'Send message' : 'Record'}
                disabled={!canSend}
                onClick={handleSend}
              >
                {canSend ? <ArrowUp /> : <Mic />}
              </InputGroupButton>
            )}
          </div>

          {quotaBlocked && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-3xl bg-white/80">
              <span className="text-destructive text-sm font-medium">
                Quota exceeded. Please wait for reset.
              </span>
            </div>
          )}
        </InputGroup>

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
