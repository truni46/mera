import { useState } from 'react';
import SimpleMDE from 'react-simplemde-editor';
import 'easymde/dist/easymde.min.css';
import ModeSelector from './chat/ModeSelector';
import ConnectionStatus from './ConnectionStatus';

interface PanelSettings {
  communication_mode: string;
  show_timestamps: boolean;
  welcome_message: string;
  theme: string;
}

interface SettingsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  settings: PanelSettings;
  onSave: (settings: PanelSettings) => void;
  connectionStatus: string;
}

export default function SettingsPanel({
  isOpen,
  onClose,
  settings,
  onSave,
  connectionStatus,
}: SettingsPanelProps) {
  const [localSettings, setLocalSettings] = useState<PanelSettings>(settings);

  const handleSave = () => {
    onSave(localSettings);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="bg-opacity-40 fixed inset-0 z-50 flex items-center justify-center bg-black backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-fade-in mx-4 flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-primary text-xl font-bold">Settings</h2>
          <button
            onClick={onClose}
            className="text-text-muted hover:text-text-primary hover:bg-muted rounded-full p-1 transition-colors"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Settings Content */}
        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto pr-2">
          {/* Communication Mode */}
          <div>
            <label className="text-text-secondary mb-2 block text-sm font-medium">
              Communication Mode
            </label>
            <ModeSelector
              mode={localSettings.communication_mode}
              onChange={(mode) => setLocalSettings({ ...localSettings, communication_mode: mode })}
            />
            <p className="text-text-muted mt-2 text-xs">
              Streaming: SSE-based (default) • WebSocket: Real-time bidirectional
            </p>
          </div>

          {/* Show Timestamps */}
          <div>
            <label className="group flex cursor-pointer items-center justify-between">
              <span className="text-text-primary group-hover:text-primary text-sm font-medium transition-colors">
                Show Timestamps
              </span>
              <div className="relative inline-flex cursor-pointer items-center">
                <input
                  type="checkbox"
                  checked={localSettings.show_timestamps}
                  onChange={(e) =>
                    setLocalSettings({ ...localSettings, show_timestamps: e.target.checked })
                  }
                  className="peer sr-only"
                />
                <div className="peer peer-checked:bg-primary h-6 w-11 rounded-full bg-gray-200 peer-focus:outline-none after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white"></div>
              </div>
            </label>
          </div>

          {/* Welcome Message */}
          <div>
            <label className="text-text-secondary mb-2 block text-sm font-medium">
              Welcome Message
            </label>
            <div className="prose prose-sm max-w-none overflow-hidden rounded-lg border">
              <SimpleMDE
                value={localSettings.welcome_message || ''}
                onChange={(value) => setLocalSettings({ ...localSettings, welcome_message: value })}
                options={{
                  spellChecker: false,
                  maxHeight: '150px',
                  status: false,
                  toolbar: [
                    'bold',
                    'italic',
                    'heading',
                    '|',
                    'quote',
                    'code',
                    'unordered-list',
                    'ordered-list',
                    '|',
                    'preview',
                    'guide',
                  ],
                }}
              />
            </div>
            <p className="text-text-muted mt-1 text-xs">Customize the initial greeting message.</p>
          </div>

          {/* Theme */}
          <div>
            <label className="text-text-secondary mb-2 block text-sm font-medium">Theme</label>
            <select
              value={localSettings.theme}
              onChange={(e) => setLocalSettings({ ...localSettings, theme: e.target.value })}
              className="bg-muted text-text-primary border-border focus:ring-primary w-full rounded-lg border px-3 py-2 transition-all focus:border-transparent focus:ring-2 focus:outline-none"
            >
              <option value="light-green">Light Green (Default)</option>
              <option value="dark">Dark (Coming Soon)</option>
            </select>
          </div>

          {/* Connection Status */}
          <div>
            <label className="text-text-secondary mb-2 block text-sm font-medium">
              Connection Status
            </label>
            <div className="bg-muted border-border rounded-lg border p-3">
              <ConnectionStatus status={connectionStatus} />
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-8 flex space-x-3">
          <button
            onClick={onClose}
            className="border-border text-text-secondary hover:bg-muted flex-1 rounded-lg border bg-white px-4 py-2 font-medium transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="bg-primary hover:bg-primary-dark flex-1 rounded-lg px-4 py-2 font-medium text-white shadow-sm transition-colors hover:shadow-md"
          >
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
}
