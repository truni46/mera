import type { AssistantActivity, CompactInfo, ModelSelection, QuotaStatus } from '../types';

const API_BASE_URL: string = import.meta.env.VITE_WEBAPI_URL || '/webapi';

interface Source {
  filename: string;
  pageNumber?: number;
}

export interface ApprovalCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ApprovalRequest {
  runId: string;
  calls: ApprovalCall[];
  reason?: string;
  expiresAt: string;
}

export interface ChatStreamHandlers {
  onChunk: (chunk: string) => void;
  onComplete: (fullResponse: string, activities: AssistantActivity[]) => void;
  onError: (error: Error) => void;
  onQuota?: (quota: QuotaStatus, isExceeded: boolean) => void;
  onSources?: (sources: Source[]) => void;
  onTitle?: (title: string) => void;
  onThinking?: (chunk: string, activityId?: string) => void;
  onActivity?: (activity: AssistantActivity) => void;
  onCompacted?: (compacted: CompactInfo) => void;
  onApprovalRequired?: (approval: ApprovalRequest) => void;
}

interface ChatStreamFrame {
  quotaExceeded?: boolean;
  quota?: QuotaStatus;
  error?: string;
  thinking?: string;
  activityId?: string;
  activity?: AssistantActivity;
  compacted?: CompactInfo;
  chunk?: string;
  title?: string;
  done?: boolean;
  fullResponse?: string;
  sources?: Source[];
  activities?: AssistantActivity[];
  approval_required?: ApprovalRequest;
}

class StreamingService {
  private _abortController: AbortController | null = null;

  async sendMessage(
    message: string,
    conversationId: string | null,
    handlers: ChatStreamHandlers,
    documentIds: string[] | null = null,
    selection: ModelSelection | null = null,
    agentId: string | null = null,
    retry: boolean = false,
  ): Promise<void> {
    try {
      this._abortController = new AbortController();

      const payload: {
        message: string;
        conversationId: string | null;
        documentIds?: string[];
        effort?: string;
        model?: string;
        provider?: string;
        agentId?: string | null;
        retry?: boolean;
      } = {
        message,
        conversationId,
      };
      if (documentIds && documentIds.length > 0) {
        payload.documentIds = documentIds;
      }
      if (selection) {
        payload.provider = selection.provider;
        payload.model = selection.model;
        payload.effort = selection.effort;
      }
      payload.agentId = agentId;
      if (retry) {
        payload.retry = true;
      }

      const response = await fetch(`${API_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
        signal: this._abortController.signal,
      });

      if (!response.ok) {
        let message = `HTTP ${response.status}`;
        try {
          const body = (await response.json()) as { detail?: unknown };
          if (typeof body.detail === 'string' && body.detail !== '') message = body.detail;
        } catch (parseError) {
          console.error('Failed to parse error response:', parseError);
        }
        throw new Error(message);
      }
      if (!response.body) {
        throw new Error('No response body');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let settled = false;

      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const data = JSON.parse(line.slice(6)) as ChatStreamFrame;

            if (data.quotaExceeded) {
              settled = true;
              if (data.quota) handlers.onQuota?.(data.quota, true);
              return;
            }

            if (data.error) {
              settled = true;
              handlers.onError(new Error(data.error));
              return;
            }

            if (data.approval_required) {
              settled = true;
              handlers.onApprovalRequired?.(data.approval_required);
              return;
            }

            if (data.activity) {
              handlers.onActivity?.(data.activity);
            }

            if (data.compacted) {
              handlers.onCompacted?.(data.compacted);
            }

            if (typeof data.thinking === 'string' && data.thinking !== '') {
              handlers.onThinking?.(data.thinking, data.activityId);
            }

            if (typeof data.chunk === 'string' && data.chunk !== '') {
              handlers.onChunk(data.chunk);
            }

            if (data.title && handlers.onTitle) {
              handlers.onTitle(data.title);
            }

            if (data.done) {
              settled = true;
              if (data.quota) {
                handlers.onQuota?.(data.quota, false);
              }
              let finalResponse: string = data.fullResponse || '';
              if (data.sources && data.sources.length > 0) {
                handlers.onSources?.(data.sources);
                const seen = new Set<string>();
                const unique: Source[] = data.sources.filter((s: Source) => {
                  if (!s.filename) return false;
                  const key = `${s.filename}|${s.pageNumber ?? ''}`;
                  if (seen.has(key)) return false;
                  seen.add(key);
                  return true;
                });
                if (unique.length > 0) {
                  const refLines = unique.map((s) => {
                    const pageAttr = s.pageNumber ? ` page="${s.pageNumber}"` : '';
                    const label = s.pageNumber
                      ? `${s.filename} (page ${s.pageNumber})`
                      : s.filename;
                    return `<docref file="${s.filename}"${pageAttr}>${label}</docref>`;
                  });
                  finalResponse += '\n\n---\n**Sources:**\n' + refLines.join('\n');
                }
              }
              handlers.onComplete(
                finalResponse,
                Array.isArray(data.activities) ? data.activities : [],
              );
              return;
            }
          } catch (err) {
            console.error('Error parsing SSE data:', err);
          }
        }
      }

      if (!settled) {
        handlers.onError(new Error('The response stream ended before the assistant finished.'));
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        console.error('Streaming error:', error);
      }
      handlers.onError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this._abortController = null;
    }
  }

  cancel(): void {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
  }
}

export default new StreamingService();
