import type { TokenUsage } from './common';

export interface GenerateImagePayload {
  count?: number;
  model: string;
  prompt: string;
  quality?: 'hd' | 'standard';
  /** Images the provider should condition on, as URLs or data URIs. */
  referenceImageUrls?: string[];
  size?: string;
}

export interface GeneratedImage {
  base64?: string;
  mimeType?: string;
  url?: string;
}

export interface GenerateImageResult {
  images: GeneratedImage[];
  usage?: TokenUsage;
}

export interface GenerateVideoPayload {
  aspectRatio?: string;
  durationSeconds?: number;
  model: string;
  prompt: string;
  referenceImageUrl?: string;
}

export interface GeneratedVideo {
  mimeType?: string;
  url?: string;
}

export interface GenerateVideoResult {
  /** Set by providers that render asynchronously; the caller polls the task. */
  taskId?: string;
  usage?: TokenUsage;
  videos: GeneratedVideo[];
}

export type SpeechFormat = 'mp3' | 'opus' | 'pcm' | 'wav';

export interface TextToSpeechPayload {
  format?: SpeechFormat;
  model: string;
  speed?: number;
  text: string;
  voice?: string;
}

export interface TextToSpeechResult {
  audio: Uint8Array;
  contentType: string;
  usage?: TokenUsage;
}

export interface TranscribePayload {
  audio: Uint8Array;
  fileName?: string;
  language?: string;
  model: string;
  prompt?: string;
}

export interface TranscribeResult {
  text: string;
  usage?: TokenUsage;
}
