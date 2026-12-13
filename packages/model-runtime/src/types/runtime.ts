import type { ProviderId } from '@mera/model-catalog';
import type { ChatPayload, ChatStreamEvent } from './chat';
import type { RequestOptions } from './common';
import type { DecidePayload, DecideResult } from './decide';
import type { EmbedPayload, EmbedResult } from './embedding';
import type {
  GenerateImagePayload,
  GenerateImageResult,
  GenerateVideoPayload,
  GenerateVideoResult,
  TextToSpeechPayload,
  TextToSpeechResult,
  TranscribePayload,
  TranscribeResult,
} from './media';
import type { ModelInfo } from './models';
import type { GenerateObjectPayload, GenerateObjectResult } from './object';
import type { RerankPayload, RerankResult } from './rerank';

/** What one provider instance needs at construction time (BYOK). */
export interface RuntimeParams {
  apiKey?: string;
  baseUrl: string;
}

/** Capability names, used for hooks and typed "not supported" errors. */
export type RuntimeCapability =
  | 'chat'
  | 'decide'
  | 'embed'
  | 'generateImage'
  | 'generateObject'
  | 'generateVideo'
  | 'listModels'
  | 'rerank'
  | 'textToSpeech'
  | 'transcribe';

/**
 * One provider's implementation.
 *
 * Every capability is optional: a provider declares only what it serves, and
 * `ModelRuntime` turns a missing method into a typed `CapabilityNotSupported`
 * error. Providers stay stateless — no env, no DB, no caching.
 */
export interface AIModelRuntime {
  readonly provider: ProviderId;

  chat?(payload: ChatPayload, options?: RequestOptions): Promise<AsyncIterable<ChatStreamEvent>>;
  decide?(payload: DecidePayload, options?: RequestOptions): Promise<DecideResult>;
  embed?(payload: EmbedPayload, options?: RequestOptions): Promise<EmbedResult>;
  generateImage?(
    payload: GenerateImagePayload,
    options?: RequestOptions,
  ): Promise<GenerateImageResult>;
  generateObject?<T = unknown>(
    payload: GenerateObjectPayload,
    options?: RequestOptions,
  ): Promise<GenerateObjectResult<T>>;
  generateVideo?(
    payload: GenerateVideoPayload,
    options?: RequestOptions,
  ): Promise<GenerateVideoResult>;
  /**
   * The models this provider currently serves. Providers that publish a catalog
   * endpoint implement it; the caller caches, the runtime never does.
   */
  listModels?(options?: RequestOptions): Promise<ModelInfo[]>;
  rerank?(payload: RerankPayload, options?: RequestOptions): Promise<RerankResult>;
  textToSpeech?(
    payload: TextToSpeechPayload,
    options?: RequestOptions,
  ): Promise<TextToSpeechResult>;
  transcribe?(payload: TranscribePayload, options?: RequestOptions): Promise<TranscribeResult>;
}

/** Turns runtime params into a provider implementation. */
export type AIModelRuntimeFactory = (params: RuntimeParams) => AIModelRuntime;
