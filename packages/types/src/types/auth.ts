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

export type AppSettings = Record<string, unknown>;
