import { useState, useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';
import { useCreateConversation } from '@/modules/chat';
import streamingService from '../services/streamingService';
import { documentService } from '@/modules/knowledge';
import logger from '../utils/logger';
import type {
  ChatMessage as ChatMessageType,
  DocumentItem,
  ModelSelection,
  QuotaStatus,
} from '../types';

const SCROLL_THRESHOLD = 120;

export interface ViewingDocument {
  doc: DocumentItem | { filename?: string; id?: string };
  pageStart?: string | null;
  pageEnd?: string | null;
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
  const [streamingMessage, setStreamingMessage] = useState('');
  const [streamingThinking, setStreamingThinking] = useState<string | null>(null);
  const [thinkingDuration, setThinkingDuration] = useState<number | null>(null);
  // Kept for the upcoming quota service; not surfaced in the UI yet (docs/api.md).
  const [quotaStatus, setQuotaStatus] = useState<QuotaStatus | null>(null);
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  const [selectedDocs, setSelectedDocs] = useState<SelectedDoc[]>([]);
  const [viewingDocument, setViewingDocument] = useState<ViewingDocument | null>(null);

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const justCreatedConversationId = useRef<string | null>(null);
  const draftDocsRef = useRef<Record<string, SelectedDoc[]>>({});
  const prevConvIdRef = useRef(activeConversationId);
  const thinkingTextRef = useRef('');
  const thinkingStartRef = useRef<number | null>(null);
  const thinkingDurationRef = useRef<number | null>(null);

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
  }, [messages, isTyping, streamingMessage, scrollToBottom]);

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
    if (streamingMessage) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: streamingMessage,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    setStreamingMessage('');
    setIsTyping(false);
    setIsStreaming(false);
  };

  const handleSendMessage = async (
    messageText: string,
    selection?: ModelSelection,
    agentId: string | null = null,
  ) => {
    let currentId = activeConversationId;

    if (!currentId) {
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
        return;
      }
    }

    const userMessage: ChatMessageType = {
      role: 'user',
      content: messageText,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setIsTyping(true);
    setIsStreaming(true);

    userScrolledUp.current = false;

    const docIds = selectedDocs.filter((d) => d.active !== false).map((d) => d.id);

    try {
      setStreamingMessage('');
      setStreamingThinking(null);
      setThinkingDuration(null);
      thinkingTextRef.current = '';
      thinkingStartRef.current = null;
      thinkingDurationRef.current = null;

      await streamingService.sendMessage(
        messageText,
        currentId,
        (chunk) => {
          if (thinkingStartRef.current !== null && thinkingDurationRef.current === null) {
            thinkingDurationRef.current = Date.now() - thinkingStartRef.current;
            setThinkingDuration(thinkingDurationRef.current);
          }
          setStreamingMessage((prev) => prev + chunk);
        },
        (fullResponse) => {
          const aiMessage: ChatMessageType = {
            role: 'assistant',
            content: fullResponse,
            createdAt: new Date().toISOString(),
            thinking: thinkingTextRef.current || null,
            thinkingDuration: thinkingDurationRef.current,
          };
          setMessages((prev) => [...prev, aiMessage]);
          setStreamingMessage('');
          setStreamingThinking(null);
          setThinkingDuration(null);
          thinkingTextRef.current = '';
          thinkingStartRef.current = null;
          thinkingDurationRef.current = null;
          setIsTyping(false);
          setIsStreaming(false);
        },
        (error) => {
          if (error.name !== 'AbortError') {
            logger.error('Stream error:', error);
            setStreamingMessage('');
          }
          setStreamingThinking(null);
          setThinkingDuration(null);
          setIsTyping(false);
          setIsStreaming(false);
        },
        (quota, exceeded) => {
          setQuotaStatus(quota);
          setQuotaWarning(quota.warning);
          setQuotaBlocked(!quota.allowed);
          if (exceeded) {
            setIsTyping(false);
            setIsStreaming(false);
          }
        },
        docIds.length > 0 ? docIds : null,
        (sources) => {
          logger.info('RAG sources received:', sources);
        },
        () => {
          loadConversations();
        },
        (thinkingChunk) => {
          if (thinkingStartRef.current === null) {
            thinkingStartRef.current = Date.now();
          }
          thinkingTextRef.current += thinkingChunk;
          setStreamingThinking(thinkingTextRef.current);
        },
        selection ?? null,
        agentId,
      );
    } catch (error) {
      logger.error('handleSendMessage error:', error);
      setIsTyping(false);
      setIsStreaming(false);
    }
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
    streamingMessage,
    streamingThinking,
    thinkingDuration,
    quotaStatus,
    quotaWarning,
    quotaBlocked,
    selectedDocs,
    viewingDocument,
    setViewingDocument,
    chatScrollRef,
    messagesEndRef,
    handleChatScroll,
    handleSendMessage,
    handleCitationClick,
    handleStop,
    handleDocumentsConfirm,
    handleDocumentRemove,
    handleDocumentToggle,
  };
}
