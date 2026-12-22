import { useOutletContext } from 'react-router-dom';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ChatMessage from '../components/chat/ChatMessage';
import ApprovalCard from '../components/chat/ApprovalCard';
import ChatInput from '../components/chat/ChatInput';
import TypingIndicator from '../components/chat/TypingIndicator';
import { DocumentListPanel, DocumentSideViewer, useViewer } from '@/modules/knowledge';
import Topbar from '../components/Topbar';
import useChatMessaging from '../hooks/useChatMessaging';
import { useAuth } from '../context/AuthContext';
import logo from '../assets/logo.svg';
import type { ChatLayoutContext } from '../layouts/ChatLayout';

/** Morning before noon, afternoon before 18:00, evening after. */
function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function ChatPage() {
  const { user } = useAuth();
  const {
    activeConversationId,
    setActiveConversationId,
    settings,
    loadConversations,
    conversations,
  } = useOutletContext<ChatLayoutContext>();

  const {
    messages,
    messagesLoading,
    isTyping,
    isStreaming,
    streamError,
    streamingMessage,
    streamingActivities,
    selectedDocs,
    viewingDocument,
    setViewingDocument,
    pendingApproval,
    approvalResolving,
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
  } = useChatMessaging({
    activeConversationId,
    setActiveConversationId,
    loadConversations,
  });

  const { viewerWidth, splitPaneRef, viewerRef, startResizing } = useViewer({ viewingDocument });

  const recipient =
    user?.fullName?.trim() || user?.username?.trim() || user?.email?.split('@')[0] || 'there';
  const greeting = `${greetingFor(new Date().getHours())}, ${recipient}.`;

  // The composer sits under the greeting until the first message exists.
  const isEmpty = !messagesLoading && messages.length === 0 && !isTyping;
  const conversationAgentId =
    conversations?.find((conversation) => conversation.id === activeConversationId)?.agentId ??
    null;

  const composer = (
    <ChatInput
      conversationId={activeConversationId}
      conversationAgentId={conversationAgentId}
      onSend={(message, selection, agentId) => handleSendMessage(message, selection, agentId)}
      disabled={isTyping && !isStreaming}
      selectedDocs={selectedDocs}
      onDocumentsConfirm={handleDocumentsConfirm}
      onDocumentRemove={handleDocumentRemove}
      isStreaming={isStreaming}
      onStop={handleStop}
    />
  );

  return (
    <div className="relative flex h-full w-full flex-col pt-2 pr-2 pb-2">
      <Topbar
        title={conversations?.find((c) => c.id === activeConversationId)?.title || 'Chat'}
        isNew={!activeConversationId}
      />
      <div className="relative flex flex-1 flex-col overflow-hidden rounded-b-2xl border border-t-0 border-gray-200 bg-white">
        <div className="relative flex w-full flex-1 overflow-hidden" ref={splitPaneRef}>
          <div className="relative flex h-full min-w-0 flex-1 flex-col">
            <DocumentListPanel
              selectedDocs={selectedDocs}
              onToggle={handleDocumentToggle}
              onRemove={handleDocumentRemove}
            />
            {isEmpty ? (
              <div className="flex flex-1 flex-col justify-center overflow-y-auto px-4">
                <div className="mx-auto w-full max-w-3xl">
                  <div className="mb-3 flex items-center gap-2">
                    <img src={logo} alt="" className="h-7 w-7 object-contain" />
                  </div>
                  <h1 className="text-text-primary text-2xl font-semibold tracking-tight md:text-3xl">
                    {greeting}
                  </h1>
                </div>
                {composer}
              </div>
            ) : (
              <>
                <div
                  ref={chatScrollRef}
                  onScroll={handleChatScroll}
                  className="custom-scrollbar flex-1 overflow-y-auto px-6 py-6"
                >
                  {messagesLoading ? (
                    <div className="flex h-full items-center justify-center">
                      <div
                        className="border-primary inline-block h-8 w-8 animate-spin rounded-full border-2 border-t-transparent"
                        role="status"
                      ></div>
                    </div>
                  ) : (
                    <div className="mx-auto max-w-3xl pb-4">
                      {messages.map((msg, index) => (
                        <ChatMessage
                          key={index}
                          message={msg}
                          showTimestamp={settings.show_timestamps}
                          onDocumentClick={handleCitationClick}
                        />
                      ))}
                      {isTyping && !streamingMessage && streamingActivities.length === 0 && (
                        <TypingIndicator />
                      )}
                      {(streamingMessage || streamingActivities.length > 0) && (
                        <ChatMessage
                          message={{
                            role: 'assistant',
                            content: streamingMessage,
                            createdAt: new Date().toISOString(),
                            activities: streamingActivities,
                          }}
                          showTimestamp={false}
                        />
                      )}
                      {pendingApproval && (
                        <ApprovalCard
                          approval={pendingApproval}
                          resolving={approvalResolving}
                          onResolve={(approved, reason) => {
                            void handleResolveApproval(approved, reason);
                          }}
                        />
                      )}
                      {streamError && (
                        <div
                          role="alert"
                          className="mb-6 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-700"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="font-medium">
                              The assistant could not complete this response.
                            </p>
                            <p className="mt-0.5 break-words text-red-600/90">
                              {streamError.message}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleRetry}
                              disabled={isStreaming || isTyping}
                              className="border-red-200 bg-white text-red-700 hover:bg-red-50 hover:text-red-800"
                            >
                              <RefreshCw />
                              Retry
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={dismissStreamError}
                              disabled={isStreaming || isTyping}
                              className="text-red-600 hover:bg-red-100 hover:text-red-700"
                            >
                              Dismiss
                            </Button>
                          </div>
                        </div>
                      )}
                      <div ref={messagesEndRef} />
                    </div>
                  )}
                </div>

                {composer}
              </>
            )}
          </div>

          {viewingDocument && (
            <div
              className="group relative z-50 flex w-1 shrink-0 cursor-col-resize items-center justify-center select-none"
              onMouseDown={startResizing}
            >
              <div className="absolute inset-y-0 w-px transition-colors" />
              <div className="bg-page relative z-10 flex h-14 w-[6px] flex-col items-center justify-center gap-[3px] rounded-full shadow-sm transition-all duration-150 group-hover:bg-gray-400 group-active:bg-gray-500"></div>
            </div>
          )}

          {viewingDocument && (
            <div
              ref={viewerRef}
              className="bg-page flex h-full shrink-0 flex-col overflow-hidden"
              style={{ width: `${viewerWidth}px` }}
            >
              <DocumentSideViewer
                key={`${viewingDocument.doc?.id ?? viewingDocument.doc?.filename}-${viewingDocument.pageStart ?? 'top'}`}
                document={viewingDocument.doc}
                pageStart={viewingDocument.pageStart}
                pageEnd={viewingDocument.pageEnd}
                onClose={() => setViewingDocument(null)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
