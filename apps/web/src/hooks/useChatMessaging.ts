import { useState, useEffect, useRef, useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';
import { useCreateConversation } from '@/modules/chat';
import streamingService, { type ApprovalRequest } from '../services/streamingService';
import { toast } from 'sonner';
import { documentService } from '@/modules/knowledge';
import logger from '../utils/logger';
import {
  appendThoughtDelta,
  createAssistantMessage,
  EMPTY_STREAMING_TURN,
  interruptActivities,
  upsertActivity,
  type StreamingTurn,
} from '../utils/activity';
import type {
  AssistantActivity,
  ChatMessage as ChatMessageType,
  CompactInfo,
  DocumentItem,
  ModelSelection,
  QuotaStatus,
} from '../types';

const SCROLL_THRESHOLD = 120;

function isCompactCommand(text: string): boolean {
  return text.trim().toLowerCase() === '/compact';
}

export interface ViewingDocument {
  doc: DocumentItem | { filename?: string; id?: string };
  pageStart?: string | null;
  pageEnd?: string | null;
}

export interface ChatStreamError {
  message: string;
  request: {
    messageText: string;
    selection?: ModelSelection;
    agentId: string | null;
  };
}

export type SelectedDoc = DocumentItem & { active?: boolean };

interface UseChatMessagingParams {
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  loadConversations: () => Promise<void>;
}

export default function useChatMessaging({
  activeConversationId,
  setActiveConversationId,
  loadConversations,
}: UseChatMessagingParams) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const createConversation = useCreateConversation();

  const [messages, setMessages] = useState<ChatMessageType[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<ChatStreamError | null>(null);
  const [streamingTurn, setStreamingTurn] = useState<StreamingTurn>(EMPTY_STREAMING_TURN);
  // Kept for the upcoming quota service; not surfaced in the UI yet (docs/api.md).
  const [quotaStatus, setQuotaStatus] = useState<QuotaStatus | null>(null);
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  const [selectedDocs, setSelectedDocs] = useState<SelectedDoc[]>([]);
  const [viewingDocument, setViewingDocument] = useState<ViewingDocument | null>(null);
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);
  const resolveApprovalMutation = useMutation(trpc.chat.resolveApproval.mutationOptions());

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const justCreatedConversationId = useRef<string | null>(null);
  const draftDocsRef = useRef<Record<string, SelectedDoc[]>>({});
  const prevConvIdRef = useRef(activeConversationId);
  const streamingTurnRef = useRef<StreamingTurn>(EMPTY_STREAMING_TURN);
  const partialOnErrorRef = useRef(false);
  const compactInfoRef = useRef<CompactInfo | null>(null);
  const streamingMessage = streamingTurn.content;
  const streamingActivities = streamingTurn.activities;

  const updateStreamingTurn = useCallback((updater: (previous: StreamingTurn) => StreamingTurn) => {
    const next = updater(streamingTurnRef.current);
    streamingTurnRef.current = next;
    setStreamingTurn(next);
  }, []);

  const resetStreamingTurn = useCallback(() => {
    streamingTurnRef.current = EMPTY_STREAMING_TURN;
    setStreamingTurn(EMPTY_STREAMING_TURN);
  }, []);

  const handleChatScroll = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUp.current = distanceFromBottom > SCROLL_THRESHOLD;
  }, []);

  const scrollToBottom = useCallback(() => {
    if (!userScrolledUp.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping, streamingTurn, scrollToBottom]);

  useEffect(() => {
    if (activeConversationId) {
      if (activeConversationId === justCreatedConversationId.current) {
        justCreatedConversationId.current = null;
      } else {
        loadMessages(activeConversationId);
      }
    } else {
      setMessages([]);
      setMessagesLoading(false);
    }
    setStreamError(null);
    setPendingApproval(null);
    partialOnErrorRef.current = false;
    setViewingDocument(null);
  }, [activeConversationId]);

  // Save/restore doc selection per conversation
  useEffect(() => {
    if (prevConvIdRef.current !== activeConversationId) {
      draftDocsRef.current[prevConvIdRef.current ?? ''] = selectedDocs;
      setSelectedDocs(draftDocsRef.current[activeConversationId ?? ''] || []);
      prevConvIdRef.current = activeConversationId;
    }
  }, [activeConversationId, selectedDocs]);

  const loadMessages = async (conversationId: string) => {
    setMessagesLoading(true);
    try {
      const msgs = await queryClient.fetchQuery(trpc.chat.history.queryOptions({ conversationId }));
      setMessages(msgs);
    } catch (error) {
      logger.error('Error loading messages:', error);
    } finally {
      setMessagesLoading(false);
    }
  };

  const handleStop = () => {
    streamingService.cancel();
    setPendingApproval(null);
    const turn = streamingTurnRef.current;
    if (turn.content !== '' || turn.activities.length > 0) {
      setMessages((prev) => [
        ...prev,
        createAssistantMessage(turn.content, interruptActivities(turn.activities)),
      ]);
    }
    resetStreamingTurn();
    compactInfoRef.current = null;
    setIsTyping(false);
    setIsStreaming(false);
  };

  const recordStreamFailure = useCallback(
    (error: unknown, request: ChatStreamError['request']) => {
      const turn = streamingTurnRef.current;
      if (turn.content !== '' || turn.activities.length > 0) {
        setMessages((prev) => [
          ...prev,
          createAssistantMessage(turn.content, interruptActivities(turn.activities)),
        ]);
        partialOnErrorRef.current = true;
      }
      resetStreamingTurn();
      compactInfoRef.current = null;
      setIsTyping(false);
      setIsStreaming(false);
      const normalized = error instanceof Error ? error : new Error(String(error));
      if (normalized.name === 'AbortError') return;
      logger.error('Stream error:', normalized);
      const message = normalized.message || 'The assistant could not complete this response.';
      setStreamError({ message, request });
      toast.error(message);
    },
    [resetStreamingTurn],
  );

  const runTurn = async (
    messageText: string,
    selection: ModelSelection | undefined,
    agentId: string | null,
    isRetry: boolean,
  ) => {
    let currentId = activeConversationId;
    const request: ChatStreamError['request'] = { messageText, selection, agentId };

    if (!currentId) {
      if (isRetry) return;
      try {
        const title = 'New Conversation';
        const newConv = await createConversation.mutateAsync({ title });
        currentId = newConv.id;
        justCreatedConversationId.current = currentId;
        draftDocsRef.current[currentId] = [...selectedDocs];
        await loadConversations();
        setActiveConversationId(currentId);
      } catch (e) {
        logger.error('Failed to create chat on send', e);
        toast.error('Could not start a new conversation. Please try again.');
        return;
      }
    }

    if (isRetry && partialOnErrorRef.current) {
      setMessages((prev) => prev.slice(0, -1));
    }
    partialOnErrorRef.current = false;
    setStreamError(null);

    if (!isRetry && !isCompactCommand(messageText)) {
      const userMessage: ChatMessageType = {
        role: 'user',
        content: messageText,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMessage]);
    }
    setIsTyping(true);
    setIsStreaming(true);

    userScrolledUp.current = false;

    const docIds = selectedDocs.filter((d) => d.active !== false).map((d) => d.id);

    try {
      resetStreamingTurn();
      compactInfoRef.current = null;

      await streamingService.sendMessage(
        messageText,
        currentId,
        {
          onChunk: (chunk) => {
            updateStreamingTurn((prev) => ({ ...prev, content: prev.content + chunk }));
          },
          onActivity: (activity) => {
            updateStreamingTurn((prev) => ({
              ...prev,
              activities: upsertActivity(prev.activities, activity),
            }));
          },
          onThinking: (thinkingChunk, activityId) => {
            updateStreamingTurn((prev) => ({
              ...prev,
              activities: appendThoughtDelta(
                prev.activities,
                activityId ?? 'thought-live',
                thinkingChunk,
              ),
            }));
          },
          onCompacted: (compacted) => {
            compactInfoRef.current = compacted;
          },
          onComplete: (fullResponse, activities) => {
            const latest = streamingTurnRef.current;
            const finalActivities = activities.length > 0 ? activities : latest.activities;
            const compact = compactInfoRef.current;
            compactInfoRef.current = null;
            const aiMessage = createAssistantMessage(
              fullResponse || latest.content,
              finalActivities,
              new Date(),
              compact === null ? undefined : { compact },
            );
            setMessages((prev) => [...prev, aiMessage]);
            resetStreamingTurn();
            setPendingApproval(null);
            setIsTyping(false);
            setIsStreaming(false);
          },
          onApprovalRequired: (approval) => {
            setPendingApproval(approval);
            setIsTyping(false);
            setIsStreaming(false);
          },
          onError: (error) => {
            recordStreamFailure(error, request);
          },
          onQuota: (quota, exceeded) => {
            setQuotaStatus(quota);
            setQuotaWarning(quota.warning);
            setQuotaBlocked(!quota.allowed);
            if (exceeded) {
              setIsTyping(false);
              setIsStreaming(false);
            }
          },
          onSources: (sources) => {
            logger.info('RAG sources received:', sources);
          },
          onTitle: () => {
            loadConversations();
          },
        },
        docIds.length > 0 ? docIds : null,
        selection ?? null,
        agentId,
        isRetry,
      );
    } catch (error) {
      logger.error('handleSendMessage error:', error);
      recordStreamFailure(error, request);
    }
  };

  const handleSendMessage = async (
    messageText: string,
    selection?: ModelSelection,
    agentId: string | null = null,
  ) => {
    await runTurn(messageText, selection, agentId, false);
  };

  const handleRetry = () => {
    if (streamError === null || isTyping) return;
    const { messageText, selection, agentId } = streamError.request;
    void runTurn(messageText, selection, agentId, true);
  };

  const handleResolveApproval = async (approved: boolean, reason?: string) => {
    if (pendingApproval === null || resolveApprovalMutation.isPending) return;
    try {
      const result = await resolveApprovalMutation.mutateAsync({
        runId: pendingApproval.runId,
        approved,
        ...(reason === undefined ? {} : { reason }),
      });
      if (result.status === 'approval_required') {
        setPendingApproval(result.approval);
        return;
      }
      const latest = streamingTurnRef.current;
      const merged = result.activities.reduce<AssistantActivity[]>(
        (activities, activity) => upsertActivity(activities, activity),
        latest.activities,
      );
      const aiMessage = createAssistantMessage(result.content || latest.content, merged);
      setMessages((prev) => [...prev, aiMessage]);
      resetStreamingTurn();
      setPendingApproval(null);
      setIsTyping(false);
      setIsStreaming(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to resolve approval';
      toast.error(message);
      if (/expired|no longer pending|not found/i.test(message)) {
        const latest = streamingTurnRef.current;
        if (latest.content !== '' || latest.activities.length > 0) {
          setMessages((prev) => [
            ...prev,
            createAssistantMessage(latest.content, interruptActivities(latest.activities)),
          ]);
        }
        resetStreamingTurn();
        setPendingApproval(null);
      }
    }
  };

  const dismissStreamError = () => {
    setStreamError(null);
    partialOnErrorRef.current = false;
  };

  const handleCitationClick = async (
    filename: string,
    pageStart: string | null,
    docId: string | null,
    pageEnd: string | null = null,
  ) => {
    try {
      let docInfo: DocumentItem | undefined;

      if (docId) {
        docInfo = selectedDocs.find((d) => d.id === docId);
      }
      if (!docInfo && filename) {
        docInfo = selectedDocs.find((d) => d.filename === filename);
      }

      if (!docInfo) {
        const allDocs = await documentService.getDocuments();

        if (docId) {
          docInfo = allDocs.find((d) => d.id === docId);
        }
        if (!docInfo && filename) {
          docInfo = allDocs.find((d) => d.filename === filename);
        }
      }

      if (docInfo) {
        setViewingDocument({ doc: docInfo, pageStart, pageEnd });
      } else {
        setViewingDocument({ doc: { filename, id: docId ?? undefined }, pageStart, pageEnd });
      }
    } catch (error) {
      logger.error('Failed to open citation', error);
      setViewingDocument({ doc: { filename, id: docId ?? undefined }, pageStart, pageEnd });
    }
  };

  const handleDocumentsConfirm = (docs: DocumentItem[]) => {
    setSelectedDocs((prev) => {
      const prevMap = new Map(prev.map((d) => [d.id, d]));
      return docs.map((d) => {
        const existing = prevMap.get(d.id);
        return existing ? { ...existing, active: true } : { ...d, active: true };
      });
    });
  };

  const handleDocumentRemove = (docId: string) => {
    setSelectedDocs((prev) => prev.filter((d) => d.id !== docId));
  };

  const handleDocumentToggle = (docId: string) => {
    setSelectedDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, active: d.active === false } : d)),
    );
  };

  return {
    messages,
    messagesLoading,
    isTyping,
    isStreaming,
    streamError,
    streamingMessage,
    streamingActivities,
    quotaStatus,
    quotaWarning,
    quotaBlocked,
    selectedDocs,
    viewingDocument,
    setViewingDocument,
    pendingApproval,
    approvalResolving: resolveApprovalMutation.isPending,
    handleResolveApproval,
    chatScrollRef,
    messagesEndRef,
    handleChatScroll,
    handleSendMessage,
    handleRetry,
    dismissStreamError,
    handleCitationClick,
    handleStop,
    handleDocumentsConfirm,
    handleDocumentRemove,
    handleDocumentToggle,
  };
}
