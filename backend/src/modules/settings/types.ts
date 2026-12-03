import { z } from 'zod';

export const settingsBody = z.record(z.string(), z.unknown());

/**
 * Mirrors `SettingsService.DEFAULT_SETTINGS`. `communication_mode` is still
 * `'websocket'` because the socket removal has not landed yet; it goes away
 * with that change.
 */
export const DEFAULT_SETTINGS: Record<string, unknown> = {
  communication_mode: 'websocket',
  theme: 'light-green',
  show_timestamps: true,
  ai_response_speed: 'medium',
  welcome_message: 'Hello! How can I help you today?',
};

export type SettingsPayload = z.infer<typeof settingsBody>;
