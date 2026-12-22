import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import ThinkingBlock from './ThinkingBlock';
import CompactedDivider from './CompactedDivider';
import AssistantActivity from './activity/AssistantActivity';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Message, MessageContent, MessageFooter } from '@/components/ui/message';
import type { ChatMessage as ChatMessageType, CompactInfo } from '../../types';

function readCompactInfo(metadata: Record<string, unknown> | null | undefined): CompactInfo | null {
  const value = metadata?.compact;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { inputTokens, outputTokens } = value as {
    inputTokens?: unknown;
    outputTokens?: unknown;
  };
  if (typeof inputTokens !== 'number' || typeof outputTokens !== 'number') return null;
  return { inputTokens, outputTokens };
}

interface ChatMessageProps {
  message: ChatMessageType;
  showTimestamp?: boolean;
  onDocumentClick?: (
    filename: string,
    pageStart: string | null,
    docId: string | null,
    pageEnd?: string | null,
  ) => void;
}

export default function ChatMessage({
  message,
  showTimestamp = true,
  onDocumentClick,
}: ChatMessageProps) {
  const isUser = message.role === 'user';
  const date = new Date(message.createdAt || message.timestamp || Date.now());
  const day = date.getDate().toString().padStart(2, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const year = date.getFullYear().toString();
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const timestamp = `${day}/${month}/${year} ${hours}:${minutes}`;

  function extractPages(attrs: string): { start: string | null; end: string | null } {
    const page = attrs.match(/\bpage=(['"])(.*?)\1/)?.[2];
    const pages = attrs.match(/\bpages=(['"])(.*?)\1/)?.[2];
    const pageStart = attrs.match(/\bpageStart=(['"])(.*?)\1/)?.[2];
    const pageEnd = attrs.match(/\bpageEnd=(['"])(.*?)\1/)?.[2];

    if (pages) {
      const m = pages.match(/^(\d+)(?:-(\d+))?$/);
      return m ? { start: m[1], end: m[2] || null } : { start: null, end: null };
    }
    if (pageStart) return { start: pageStart, end: pageEnd || null };
    if (page) return { start: page, end: null };
    return { start: null, end: null };
  }

  function buildChipLabel(file: string, start: string | null, end: string | null): string {
    if (!file) return '';
    if (start && end) return `${file} p.${start}–${end}`;
    if (start) return `${file} p.${start}`;
    return file;
  }

  function toDocLink(attrs: string): string {
    const file = attrs.match(/file=(['"])(.*?)\1/)?.[2] || '';
    const docId = attrs.match(/docId=(['"])(.*?)\1/)?.[2] || attrs.match(/\bid=(['"])(.*?)\1/)?.[2];
    const { start, end } = extractPages(attrs);

    const params = new URLSearchParams();
    if (start) params.append('pageStart', start);
    if (end) params.append('pageEnd', end);
    if (docId) params.append('docId', docId);
    const queryString = params.toString();

    const url = `#doc:${encodeURIComponent(file)}${queryString ? `?${queryString}` : ''}`;
    return `[${buildChipLabel(file, start, end)}](${url})`;
  }

  const processedContent = message.content
    ?.replace(/<docref\b[^>]*$/i, '')
    .replace(/<docref([^>]*?)>(.*?)<\/docref>/gi, (_match: string, attrs: string) =>
      toDocLink(attrs),
    )
    .replace(/<docref([^>]*?)\/>/gi, (_match: string, attrs: string) => toDocLink(attrs));
  const compactInfo = isUser ? null : readCompactInfo(message.metadata);

  return (
    <Message align={isUser ? 'end' : 'start'} className="mb-6 w-full">
      <MessageContent className={isUser ? 'max-w-[85%] items-end gap-1' : 'w-full gap-1'}>
        {!isUser && message.activities && message.activities.length > 0 ? (
          <AssistantActivity activities={message.activities} />
        ) : (
          !isUser &&
          typeof message.thinking === 'string' && (
            <ThinkingBlock content={message.thinking} duration={message.thinkingDuration ?? null} />
          )
        )}

        {isUser ? (
          <Bubble align="end" className="max-w-full">
            <BubbleContent className="rounded-3xl rounded-tr-md px-4 py-2 text-base leading-relaxed whitespace-pre-wrap">
              {message.content}
            </BubbleContent>
          </Bubble>
        ) : processedContent ? (
          <div
            className={
              'prose prose-sm text-text-primary max-w-none px-4 py-2 wrap-break-word [&>ol>li]:text-base! [&>ol>li]:leading-relaxed! [&>p]:text-base! [&>p]:leading-relaxed! [&>ul]:list-disc! [&>ul]:pl-5! [&>ul>li]:text-base! [&>ul>li]:leading-relaxed!'
            }
          >
            <ReactMarkdown
              remarkPlugins={[remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={{
                a({ className, children, href, ...props }) {
                  if (href?.startsWith('#doc:')) {
                    const rawDoc = href.replace('#doc:', '');
                    const [encodedFilename, queryString] = rawDoc.split('?');
                    const filename = decodeURIComponent(encodedFilename);

                    let pageStart: string | null = null,
                      pageEnd: string | null = null,
                      docId: string | null = null;
                    if (queryString) {
                      const params = new URLSearchParams(queryString);
                      pageStart = params.get('pageStart');
                      pageEnd = params.get('pageEnd');
                      docId = params.get('docId');
                    }

                    const ext = filename.split('.').pop()?.toLowerCase() ?? '';
                    const styleMap: Record<string, { btn: string; icon: string }> = {
                      pdf: {
                        btn: 'bg-white hover:bg-orange-100 text-orange-800 border-orange-300',
                        icon: 'text-orange-600',
                      },
                      docx: {
                        btn: 'bg-white hover:bg-blue-100 text-blue-800 border-blue-300',
                        icon: 'text-blue-600',
                      },
                      doc: {
                        btn: 'bg-white hover:bg-blue-100 text-blue-800 border-blue-300',
                        icon: 'text-blue-600',
                      },
                      xlsx: {
                        btn: 'bg-white hover:bg-green-100 text-green-800 border-green-300',
                        icon: 'text-green-600',
                      },
                      xls: {
                        btn: 'bg-white hover:bg-green-100 text-green-800 border-green-300',
                        icon: 'text-green-600',
                      },
                      csv: {
                        btn: 'bg-white hover:bg-green-100 text-green-800 border-green-300',
                        icon: 'text-green-600',
                      },
                      tsv: {
                        btn: 'bg-white hover:bg-green-100 text-green-800 border-green-300',
                        icon: 'text-green-600',
                      },
                      txt: {
                        btn: 'bg-white hover:bg-gray-100 text-gray-700 border-gray-300',
                        icon: 'text-gray-500',
                      },
                      md: {
                        btn: 'bg-white hover:bg-purple-100 text-purple-800 border-purple-300',
                        icon: 'text-purple-600',
                      },
                    };
                    const style = styleMap[ext] ?? {
                      btn: 'bg-white hover:bg-blue-200 text-blue-800 border-blue-300',
                      icon: 'text-blue-600',
                    };

                    return (
                      <button
                        type="button"
                        className={`mx-1 inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 align-middle text-xs font-medium transition-colors ${style.btn}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onDocumentClick?.(filename, pageStart, docId, pageEnd);
                        }}
                        title={`View document: ${filename}`}
                      >
                        <svg
                          className={`h-3.5 w-3.5 shrink-0 ${style.icon}`}
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                          />
                        </svg>
                        {children}
                      </button>
                    );
                  }
                  return (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-500 hover:underline"
                      {...props}
                    >
                      {children}
                    </a>
                  );
                },
                code({ className, children, ...props }) {
                  const match = /language-(\w+)/.exec(className || '');
                  return match ? (
                    <div className="my-2 overflow-x-auto rounded-md bg-gray-800 p-2 text-xs text-white">
                      <code className={className} {...props}>
                        {children}
                      </code>
                    </div>
                  ) : (
                    <code
                      className="rounded bg-gray-100 px-1 py-0.5 font-mono text-sm text-red-500"
                      {...props}
                    >
                      {children}
                    </code>
                  );
                },
              }}
            >
              {processedContent}
            </ReactMarkdown>
          </div>
        ) : null}

        {compactInfo !== null && <CompactedDivider info={compactInfo} />}

        {showTimestamp && (
          <MessageFooter className="px-4 opacity-0 transition-opacity group-hover/message:opacity-100">
            {timestamp}
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  );
}
