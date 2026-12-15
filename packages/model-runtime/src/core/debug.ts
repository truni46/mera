import debug from 'debug';
import type { Debugger } from 'debug';

/** Per-provider raw-content debug switches, mirroring LobeHub's `params.debug`. */
export interface RuntimeDebugConfig {
  /** Log raw chat request bodies and upstream stream chunks when it returns true. */
  chatCompletion?: () => boolean;
  /** Log raw generateObject request bodies and upstream stream chunks when it returns true. */
  generateObject?: () => boolean;
}

/**
 * Namespaced lifecycle logger, disabled unless `DEBUG` enables the namespace,
 * e.g. `DEBUG=mera-model-runtime:*` or `DEBUG=mera-model-runtime:openai:chat`.
 */
export const runtimeDebug = (provider: string, capability: string): Debugger =>
  debug(`mera-model-runtime:${provider}:${capability}`);

const rawDebugNamespace = (provider: string, capability: 'chat' | 'generateObject'): string =>
  `mera-model-runtime:${provider}:${capability}:raw`;

const isRawDebugEnabled = (provider: string, capability: 'chat' | 'generateObject'): boolean =>
  debug(rawDebugNamespace(provider, capability)).enabled;

/**
 * Provider `params.debug` helper. Raw payload/stream dumps stay off until the
 * `:raw` namespace is explicitly enabled in `DEBUG`.
 */
export const providerDebug = (provider: string): RuntimeDebugConfig => ({
  chatCompletion: () => isRawDebugEnabled(provider, 'chat'),
  generateObject: () => isRawDebugEnabled(provider, 'generateObject'),
});

const LOG_PREFIX = '[mera-model-runtime]';

/**
 * Logs a request body. Raw debug output contains prompts and model responses,
 * so callers must only invoke it behind an explicit opt-in debug flag.
 */
export const debugPayload = (label: string, payload: unknown): void => {
  console.log(`${LOG_PREFIX} ${label} request`, JSON.stringify(payload));
};

/**
 * Tees an upstream body and logs a copy as it streams, so debugging never
 * consumes or reorders chunks seen by the production consumer.
 */
export const debugResponseBody = (
  body: ReadableStream<Uint8Array>,
  label: string,
): ReadableStream<Uint8Array> => {
  const [production, copy] = body.tee();

  void consumeDebugStream(copy, label).catch((error) => {
    console.error(`${LOG_PREFIX} ${label} debug stream failed`, error);
  });

  return production;
};

const consumeDebugStream = async (
  body: ReadableStream<Uint8Array>,
  label: string,
): Promise<void> => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let index = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      console.log(
        `${LOG_PREFIX} ${label} chunk ${index}`,
        decoder.decode(value, { stream: true }),
      );
      index += 1;
    }
  } finally {
    reader.releaseLock();
  }
};
