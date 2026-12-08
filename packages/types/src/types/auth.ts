export interface User {
  id: string;
  email: string;
  username?: string | null;
  fullName?: string | null;
  role?: string | null;
  preferences?: Record<string, unknown> | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface Token {
  access_token: string;
  token_type: string;
  user: User;
}

export interface RegisterRequest {
  email: string;
  password: string;
  username?: string;
  fullName?: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export type AppSettings = {
  theme: string;
  show_timestamps: boolean;
  ai_response_speed: string;
  welcome_message: string;
};

/** Server defaults, merged under any stored preferences; also the client fallback. */
export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light-green',
  show_timestamps: true,
  ai_response_speed: 'medium',
  welcome_message: 'Hello! How can I help you today?',
};
