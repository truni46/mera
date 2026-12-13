import type { ProviderId } from '@mera/model-catalog';
import { RuntimeError, RuntimeErrorType } from '../errors';
import type {
  AIModelRuntime,
  ChatFinish,
  ChatPayload,
  ChatStreamEvent,
  DecidePayload,
  DecideResult,
  EmbedPayload,
  EmbedResult,
  GenerateImagePayload,
  GenerateImageResult,
  GenerateObjectPayload,
  GenerateObjectResult,
  GenerateVideoPayload,
  GenerateVideoResult,
  ModelInfo,
  RerankPayload,
  RerankResult,
  RequestOptions,
  RuntimeCapability,
  RuntimeParams,
  TextToSpeechPayload,
  TextToSpeechResult,
  TranscribePayload,
  TranscribeResult,
} from '../types';
import { providerRuntimeFactories } from '../providers';

export interface ModelRuntimeHooks {
  /** Runs before the upstream call for any capability. Throw to abort. */
  beforeRequest?: (capability: RuntimeCapability, payload: unknown) => Promise<void> | void;
  /** Fires after a chat stream ends on its own. Failures here never fail the call. */
  onFinish?: (finish: ChatFinish) => Promise<void> | void;
  /** Fires when a chat call fails, before the error is rethrown. */
  onError?: (error: RuntimeError, payload: ChatPayload) => Promise<void> | void;
}

export interface CreateRuntimeParams extends RuntimeParams {
  hooks?: ModelRuntimeHooks;
  provider: ProviderId;
}

/**
 * The wrapper every caller uses. It adds lifecycle hooks and turns a missing
 * capability into a typed error; the provider implementation stays untouched.
 */
export class ModelRuntime {
  private readonly hooks: ModelRuntimeHooks;
  private readonly runtime: AIModelRuntime;

  constructor(runtime: AIModelRuntime, hooks: ModelRuntimeHooks = {}) {
    this.runtime = runtime;
    this.hooks = hooks;
  }

  /** Resolves the provider factory from the catalog id (BYOK: key + endpoint). */
  static create({ hooks, provider, ...params }: CreateRuntimeParams): ModelRuntime {
    const factory = providerRuntimeFactories[provider];
    if (!factory) {
      throw RuntimeError.create(
        RuntimeErrorType.UnknownProvider,
        `Unknown provider "${provider}"`,
        { provider },
      );
    }

    return new ModelRuntime(factory(params), hooks);
  }

  get provider(): ProviderId {
    return this.runtime.provider;
  }

  async chat(
    payload: ChatPayload,
    options?: RequestOptions,
  ): Promise<AsyncIterable<ChatStreamEvent>> {
    if (!this.runtime.chat) throw RuntimeError.unsupported('chat', this.provider);
    await this.hooks.beforeRequest?.('chat', payload);

    try {
      return this.withChatHooks(payload, await this.runtime.chat(payload, options));
    } catch (error) {
      throw await this.reportError(error, payload);
    }
  }

  async generateObject<T = unknown>(
    payload: GenerateObjectPayload,
    options?: RequestOptions,
  ): Promise<GenerateObjectResult<T>> {
    if (!this.runtime.generateObject) {
      throw RuntimeError.unsupported('generateObject', this.provider);
    }
    await this.hooks.beforeRequest?.('generateObject', payload);
    return this.runtime.generateObject<T>(payload, options);
  }

  async generateImage(
    payload: GenerateImagePayload,
    options?: RequestOptions,
  ): Promise<GenerateImageResult> {
    if (!this.runtime.generateImage) {
      throw RuntimeError.unsupported('generateImage', this.provider);
    }
    await this.hooks.beforeRequest?.('generateImage', payload);
    return this.runtime.generateImage(payload, options);
  }

  async generateVideo(
    payload: GenerateVideoPayload,
    options?: RequestOptions,
  ): Promise<GenerateVideoResult> {
    if (!this.runtime.generateVideo) {
      throw RuntimeError.unsupported('generateVideo', this.provider);
    }
    await this.hooks.beforeRequest?.('generateVideo', payload);
    return this.runtime.generateVideo(payload, options);
  }

  async textToSpeech(
    payload: TextToSpeechPayload,
    options?: RequestOptions,
  ): Promise<TextToSpeechResult> {
    if (!this.runtime.textToSpeech) {
      throw RuntimeError.unsupported('textToSpeech', this.provider);
    }
    await this.hooks.beforeRequest?.('textToSpeech', payload);
    return this.runtime.textToSpeech(payload, options);
  }

  async transcribe(
    payload: TranscribePayload,
    options?: RequestOptions,
  ): Promise<TranscribeResult> {
    if (!this.runtime.transcribe) {
      throw RuntimeError.unsupported('transcribe', this.provider);
    }
    await this.hooks.beforeRequest?.('transcribe', payload);
    return this.runtime.transcribe(payload, options);
  }

  async decide(payload: DecidePayload, options?: RequestOptions): Promise<DecideResult> {
    if (!this.runtime.decide) throw RuntimeError.unsupported('decide', this.provider);
    await this.hooks.beforeRequest?.('decide', payload);
    return this.runtime.decide(payload, options);
  }

  async listModels(options?: RequestOptions): Promise<ModelInfo[]> {
    if (!this.runtime.listModels) throw RuntimeError.unsupported('listModels', this.provider);
    await this.hooks.beforeRequest?.('listModels', undefined);
    return this.runtime.listModels(options);
  }

  async embed(payload: EmbedPayload, options?: RequestOptions): Promise<EmbedResult> {
    if (!this.runtime.embed) throw RuntimeError.unsupported('embed', this.provider);
    await this.hooks.beforeRequest?.('embed', payload);
    return this.runtime.embed(payload, options);
  }

  async rerank(payload: RerankPayload, options?: RequestOptions): Promise<RerankResult> {
    if (!this.runtime.rerank) throw RuntimeError.unsupported('rerank', this.provider);
    await this.hooks.beforeRequest?.('rerank', payload);
    return this.runtime.rerank(payload, options);
  }

  /** Forwards chat events, then reports the aggregated result to `onFinish`. */
  private async *withChatHooks(
    payload: ChatPayload,
    events: AsyncIterable<ChatStreamEvent>,
  ): AsyncGenerator<ChatStreamEvent> {
    let text = '';
    let reasoning = '';
    let usage: ChatFinish['usage'];
    let finishReason: string | null = null;

    try {
      for await (const event of events) {
        switch (event.type) {
          case 'text':
            text += event.data;
            break;
          case 'reasoning':
            reasoning += event.data;
            break;
          case 'usage':
            usage = event.data;
            break;
          case 'stop':
            finishReason = event.data;
            break;
          default:
            break;
        }

        yield event;
      }
    } catch (error) {
      throw await this.reportError(error, payload);
    }

    await this.reportFinish({
      finishReason,
      reasoning: reasoning || undefined,
      text,
      usage,
    });
  }

  private async reportFinish(finish: ChatFinish) {
    try {
      await this.hooks.onFinish?.(finish);
    } catch (error) {
      // Billing/tracing must never break a completed response.
      console.error('[ModelRuntime] onFinish hook failed:', error);
    }
  }

  private async reportError(error: unknown, payload: ChatPayload): Promise<RuntimeError> {
    const normalized =
      error instanceof RuntimeError
        ? error
        : RuntimeError.create(RuntimeErrorType.ProviderError, 'Unexpected runtime error', {
            cause: error,
            provider: this.provider,
          });

    try {
      await this.hooks.onError?.(normalized, payload);
    } catch (hookError) {
      console.error('[ModelRuntime] onError hook failed:', hookError);
    }

    return normalized;
  }
}
