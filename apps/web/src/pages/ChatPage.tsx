import { useOutletContext } from 'react-router-dom';
import ChatMessage from '../components/chat/ChatMessage';
import ChatInput from '../components/chat/ChatInput';
import TypingIndicator from '../components/chat/TypingIndicator';
import AgentTaskList from '../components/chat/AgentTaskList';
import DocumentSideViewer from '../components/document/DocumentSideViewer';
import DocumentListPanel from '../components/document/DocumentListPanel';
import Topbar from '../components/Topbar';
import useChatMessaging from '../hooks/useChatMessaging';
import useViewer from '../hooks/useViewer';
import type { ChatLayoutContext } from '../layouts/ChatLayout';

export default function ChatPage() {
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
    streamingMessage,
    streamingThinking,
    thinkingDuration,
    agentGroups,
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
  } = useChatMessaging({
    activeConversationId,
    setActiveConversationId,
    settings,
    loadConversations,
  });

  const { viewerWidth, splitPaneRef, viewerRef, startResizing } = useViewer({ viewingDocument });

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
              ) : messages.length === 0 && !isTyping && !agentGroups ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                  <div className="bg-primary mb-3 flex h-12 w-12 items-center justify-center rounded-full text-lg font-bold text-white">
                    AI
                  </div>
                  <h3 className="text-text-primary mb-1 text-lg font-semibold">
                    How can I help you today?
                  </h3>
                  <p className="text-text-secondary max-w-md text-sm">
                    Start a conversation by typing a message below.
                  </p>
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
                  {agentGroups && agentGroups.length > 0 && (
                    <div className="mb-6">
                      {agentGroups.map((group) => (
                        <AgentTaskList
                          key={group.id}
                          steps={group.steps}
                          agentName={group.agentName}
                        />
                      ))}
                    </div>
                  )}
                  {isTyping && !streamingMessage && !streamingThinking && <TypingIndicator />}
                  {(streamingMessage || streamingThinking !== null) && (
                    <ChatMessage
                      message={{
                        role: 'assistant',
                        content: streamingMessage,
                        createdAt: new Date().toISOString(),
                        thinking: streamingThinking,
                        thinkingDuration: thinkingDuration,
                      }}
                      showTimestamp={false}
                    />
                  )}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            <ChatInput
              conversationId={activeConversationId}
              onSend={handleSendMessage}
              disabled={(isTyping && !isStreaming) || quotaBlocked}
              quotaBlocked={quotaBlocked}
              quota={quotaStatus}
              quotaWarning={quotaWarning}
              selectedDocs={selectedDocs}
              onDocumentsConfirm={handleDocumentsConfirm}
              onDocumentRemove={handleDocumentRemove}
              isStreaming={isStreaming}
              onStop={handleStop}
            />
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
