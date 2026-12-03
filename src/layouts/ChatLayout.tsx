import { useState, useEffect } from 'react';
import { Navigate, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import conversationService from '../services/conversationService';
import apiService from '../services/apiService';
import Sidebar from '../components/Sidebar';
import logger from '../utils/logger';
import type { ConversationSummary } from '../types';

export interface AppSettings {
  communication_mode: string;
  show_timestamps: boolean;
  theme: string;
  welcome_message: string;
}

export interface ChatLayoutContext {
  activeConversationId: string | null;
  settings: AppSettings;
  loadConversations: () => Promise<void>;
  setActiveConversationId: (id: string | null) => void;
  conversations: ConversationSummary[];
}

export default function ChatLayout() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Derive activeConversationId from URL — source of truth for which conversation is open
  const pathMatch = location.pathname.match(/^\/c\/(.+)/);
  const activeConversationId = pathMatch ? pathMatch[1] : null;

  const setActiveConversationId = (id: string | null) => navigate(id ? `/c/${id}` : '/');

  // Lifted State
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    communication_mode: 'streaming',
    show_timestamps: true,
    theme: 'light-green',
    welcome_message: '',
  });

  // Delete Confirmation State
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null); // For animation

  // Load initial data
  useEffect(() => {
    if (isAuthenticated) {
      loadConversations();
      loadSettings();
    }
  }, [isAuthenticated]);

  const loadConversations = async () => {
    try {
      const convs = await conversationService.getAllConversations();
      setConversations(convs);
    } catch (error) {
      logger.error('Error loading conversations:', error);
    }
  };

  const loadSettings = async () => {
    try {
      const settingsData = await apiService.get<AppSettings>('/settings');
      setSettings(settingsData);
    } catch (error) {
      logger.error('Error loading settings:', error);
    }
  };

  const handleNewChat = () => {
    navigate('/');
  };

  const handleSelectConversation = (id: string) => {
    navigate(`/c/${id}`);
  };

  const handleDeleteRequest = (id: string) => {
    setItemToDelete(id);
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    if (!itemToDelete) return;

    const id = itemToDelete;
    setShowDeleteConfirm(false);
    setDeletingId(id); // Start animation

    // Wait for animation
    setTimeout(async () => {
      // Optimistic update: Remove immediately from UI
      setConversations((prev) => prev.filter((c) => c.id !== id));
      setDeletingId(null);
      setItemToDelete(null);

      // Navigate away if deleted conversation was active
      if (activeConversationId === id) {
        const remaining = conversations.filter((c) => c.id !== id);
        navigate(remaining.length > 0 ? `/c/${remaining[0].id}` : '/');
      }

      // Perform actual API deletion
      try {
        await conversationService.deleteConversation(id);
      } catch (error) {
        logger.error('Error deleting chat:', error);
        // On error, reload to restore correct state
        loadConversations();
      }
    }, 300); // 300ms match transition duration
  };

  // Legacy method replacement needed for prop compatibility if not updating all
  const handleDeleteConversation = handleDeleteRequest;

  const handleSaveSettings = async (newSettings: AppSettings) => {
    try {
      await apiService.put('/settings', newSettings);
      setSettings(newSettings);
    } catch (error) {
      logger.error('Error saving settings:', error);
    }
  };

  if (isLoading) {
    return (
      <div className="bg-app-bg flex h-screen items-center justify-center">
        <div className="text-center">
          <h2 className="text-primary text-xl font-semibold">Loading...</h2>
        </div>
      </div>
    );
  }

  if (!isAuthenticated && !localStorage.getItem('accessToken')) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="bg-app-bg text-text-primary flex h-screen">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        user={user}
        deletingId={deletingId}
      />

      <div className="relative flex h-full flex-1 flex-col overflow-hidden">
        <Outlet
          context={
            {
              activeConversationId,
              settings,
              loadConversations,
              setActiveConversationId,
              conversations,
            } satisfies ChatLayoutContext
          }
        />
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="bg-opacity-40 animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black backdrop-blur-sm">
          <div className="border-border mx-4 w-full max-w-sm rounded-xl border bg-white p-6 shadow-2xl">
            <h3 className="mb-2 text-lg font-semibold text-gray-900">Delete Conversation?</h3>
            <p className="text-text-secondary mb-6">
              This action cannot be undone. The conversation will be permanently removed.
            </p>
            <div className="flex space-x-3">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="border-border text-text-secondary hover:bg-bg-secondary flex-1 rounded-lg border bg-white px-4 py-2 font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                className="flex-1 rounded-lg bg-red-600 px-4 py-2 font-medium text-white shadow-sm transition-colors hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
