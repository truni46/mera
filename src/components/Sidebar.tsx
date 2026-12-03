import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import ConversationList from './chat/ConversationList';
import OverlayScrollArea from './OverlayScrollArea';
import UserMenu from './UserMenu';
import logo from '../assets/logo.svg';
import type { ConversationSummary, User } from '../types';

interface SidebarProps {
  conversations?: ConversationSummary[];
  activeConversationId?: string | null;
  onNewChat?: () => void;
  onSelectConversation?: (id: string) => void;
  onDeleteConversation?: (id: string) => void;
  user?: User | null;
  deletingId?: string | null;
}

export default function Sidebar({
  conversations = [],
  activeConversationId,
  onNewChat = () => {},
  onSelectConversation = () => {},
  onDeleteConversation = () => {},
  user,
  deletingId,
}: SidebarProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const location = useLocation();
  const isDocumentsPage = location.pathname === '/documents';

  return (
    <div
      className={`${isExpanded ? 'w-64' : 'w-16'} bg-sidebar m-2 flex flex-col overflow-hidden rounded-2xl border border-gray-200 whitespace-nowrap transition-all duration-300`}
    >
      {/* Header */}
      <div className="flex items-center justify-between p-3">
        {isExpanded ? (
          <>
            <div className="flex items-center space-x-2">
              <img src={logo} alt="Logo" className="h-8 w-10 object-contain" />
              <span className="text-text-primary text-sm font-semibold md:text-lg">Mera</span>
            </div>
            <button
              onClick={() => setIsExpanded(false)}
              className="hover:bg-bg-tertiary rounded-lg p-2 transition-colors"
              title="Collapse sidebar"
            >
              <svg
                className="text-text-secondary h-5 w-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v18" />
              </svg>
            </button>
          </>
        ) : (
          <button
            onClick={() => setIsExpanded(true)}
            className="group hover:bg-bg-tertiary flex w-full justify-center rounded-lg p-2 transition-colors"
            title="Expand sidebar"
          >
            <img src={logo} alt="Logo" className="h-5 w-10 object-contain group-hover:hidden" />
            <svg
              className="text-text-secondary hidden h-5 w-5 self-center p-0.5 group-hover:block"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 3v18" />
            </svg>
          </button>
        )}
      </div>

      {/* Sidebar Content */}
      <div className="flex flex-1 flex-col">
        {isExpanded ? (
          <>
            <div className="p-3">
              <button
                onClick={onNewChat}
                className="border-border hover:bg-bg-tertiary text-text-primary flex w-full items-center space-x-3 rounded-lg border px-2 py-2.5 transition-colors"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 4v16m8-8H4"
                  />
                </svg>
                <span className="text-sm font-medium md:text-sm">New chat</span>
              </button>
            </div>

            <nav className="space-y-1 px-3">
              <Link
                to="/documents"
                className={`flex w-full items-center space-x-3 rounded-lg px-2 py-2 transition-colors ${
                  isDocumentsPage
                    ? 'bg-bg-tertiary text-text-primary'
                    : 'hover:bg-bg-tertiary text-text-secondary'
                }`}
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
                <span className="text-sm md:text-sm">Documents</span>
              </Link>
              <button className="hover:bg-bg-tertiary text-text-secondary flex w-full items-center space-x-3 rounded-lg px-2 py-2 transition-colors">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                  />
                </svg>
                <span className="text-sm md:text-sm">Library</span>
              </button>
            </nav>

            <OverlayScrollArea className="mt-4 min-h-0 flex-1">
              <div className="mb-2 px-3">
                <button className="text-text-secondary hover:text-text-primary flex w-full items-center justify-between transition-colors">
                  <span className="text-xs font-medium tracking-wide text-gray-400 md:text-sm">
                    Chats
                  </span>
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </button>
              </div>
              <ConversationList
                conversations={conversations}
                activeId={isDocumentsPage ? null : activeConversationId}
                onSelect={onSelectConversation}
                onDelete={onDeleteConversation}
                deletingId={deletingId}
              />
            </OverlayScrollArea>
          </>
        ) : (
          <div className="mt-2 flex flex-col items-center space-y-2 p-2">
            <button
              onClick={onNewChat}
              className="hover:bg-bg-tertiary rounded-lg p-2.5 transition-colors"
              title="New chat"
            >
              <svg
                className="text-text-secondary h-5 w-5 rounded border-2 border-gray-500"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
            </button>
            <Link
              to="/documents"
              className={`rounded-lg p-2.5 transition-colors ${
                isDocumentsPage
                  ? 'bg-bg-tertiary text-text-primary'
                  : 'hover:bg-bg-tertiary text-text-secondary'
              }`}
              title="Documents"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
            </Link>
            <button
              className="hover:bg-bg-tertiary rounded-lg p-2.5 transition-colors"
              title="Library"
            >
              <svg
                className="text-text-secondary h-5 w-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                />
              </svg>
            </button>
          </div>
        )}
      </div>

      {isExpanded && (
        <div className="border-border border-t px-2 py-1">
          <UserMenu user={user} />
        </div>
      )}
    </div>
  );
}
