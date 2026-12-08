import { z } from 'zod';

export const settingsBody = z.record(z.string(), z.unknown());

/** Default user settings, merged under any stored preferences. */
export const DEFAULT_SETTINGS: Record<string, unknown> = {
  theme: 'light-green',
  show_timestamps: true,
  ai_response_speed: 'medium',
  welcome_message: 'Hello! How can I help you today?',
};

export type SettingsPayload = z.infer<typeof settingsBody>;
