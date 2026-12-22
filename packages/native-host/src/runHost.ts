import {
  MAX_REQUEST_BYTES,
  MAX_RESPONSE_BYTES,
  errorResponse,
  type HostResponse,
} from '@link-handoff/core';
import { encodeFrame, readFirstMessage } from './codec.ts';
import { handleMessage, type HandlerDependencies } from './handler.ts';

export interface HostIo {
  readonly input: AsyncIterable<Buffer>;
  write(frame: Buffer): Promise<void>;
}

/** Fallback reply when the real one cannot be encoded; always far below the size limit. */
const INTERNAL_ERROR = errorResponse(null, {
  code: 'INTERNAL',
  message: 'Response could not be encoded',
});

/**
 * One native messaging exchange, as `runtime.sendNativeMessage` performs it:
 * read the first request, write exactly one response.
 */
export async function runHost(io: HostIo, deps: HandlerDependencies): Promise<HostResponse> {
  const message = await readFirstMessage(io.input, MAX_REQUEST_BYTES);
  let response: HostResponse;
  if (!message.ok) {
    await deps.logger.info('request rejected', { code: message.error.code });
    response = errorResponse(null, message.error);
  } else {
    try {
      response = await handleMessage(message.value, deps);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      await deps.logger.error('internal error', { reason });
      response = errorResponse(null, { code: 'INTERNAL', message: 'Unexpected host error' });
    }
  }
  const frame = encodeFrame(response, MAX_RESPONSE_BYTES);
  if (frame.ok) {
    await io.write(frame.value);
    return response;
  }
  await deps.logger.error('response too large', { code: frame.error.code });
  const fallback = encodeFrame(INTERNAL_ERROR, MAX_RESPONSE_BYTES);
  if (fallback.ok) {
    await io.write(fallback.value);
  }
  return INTERNAL_ERROR;
}
