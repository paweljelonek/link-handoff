import { err, ok, type Result } from '@link-handoff/core';

/**
 * Native messaging frames: a 32-bit unsigned length in native byte order,
 * followed by that many bytes of UTF-8 JSON. Every supported target
 * (x64, arm64) is little-endian.
 */
export const FRAME_HEADER_BYTES = 4;

export type FrameErrorCode = 'BAD_FRAME' | 'MESSAGE_TOO_LARGE' | 'BAD_JSON';

export interface FrameError {
  readonly code: FrameErrorCode;
  readonly message: string;
}

/** Encodes one message; fails when the JSON is larger than `maxBytes`. */
export function encodeFrame(message: unknown, maxBytes: number): Result<Buffer, FrameError> {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  if (body.length > maxBytes) {
    return err({
      code: 'MESSAGE_TOO_LARGE',
      message: `Message of ${String(body.length)} bytes exceeds ${String(maxBytes)} bytes`,
    });
  }
  const header = Buffer.alloc(FRAME_HEADER_BYTES);
  header.writeUInt32LE(body.length);
  return ok(Buffer.concat([header, body]));
}

type DecodeStep =
  | { readonly kind: 'need-more' }
  | { readonly kind: 'message'; readonly value: unknown }
  | { readonly kind: 'error'; readonly error: FrameError };

/**
 * Incremental decoder for frames arriving in arbitrary chunks. The declared
 * length is checked before the body is buffered, so an oversized frame is
 * rejected without reading it.
 */
export class FrameDecoder {
  readonly #maxBytes: number;
  #buffer: Buffer = Buffer.alloc(0);

  constructor(maxBytes: number) {
    this.#maxBytes = maxBytes;
  }

  /** Bytes received but not yet consumed by a complete frame. */
  get bufferedBytes(): number {
    return this.#buffer.length;
  }

  push(chunk: Buffer): DecodeStep {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    return this.next();
  }

  /** Decodes the next complete frame from the buffered bytes, if any. */
  next(): DecodeStep {
    if (this.#buffer.length < FRAME_HEADER_BYTES) {
      return { kind: 'need-more' };
    }
    const length = this.#buffer.readUInt32LE(0);
    if (length > this.#maxBytes) {
      return {
        kind: 'error',
        error: {
          code: 'MESSAGE_TOO_LARGE',
          message: `Frame of ${String(length)} bytes exceeds ${String(this.#maxBytes)} bytes`,
        },
      };
    }
    const end = FRAME_HEADER_BYTES + length;
    if (this.#buffer.length < end) {
      return { kind: 'need-more' };
    }
    const body = this.#buffer.subarray(FRAME_HEADER_BYTES, end).toString('utf8');
    this.#buffer = this.#buffer.subarray(end);
    try {
      return { kind: 'message', value: JSON.parse(body) as unknown };
    } catch {
      return { kind: 'error', error: { code: 'BAD_JSON', message: 'Message is not valid JSON' } };
    }
  }
}

/**
 * Reads the first complete message from a stream and stops reading. The
 * browser keeps stdin open while it waits for the reply, so end of input is
 * not awaited.
 */
export async function readFirstMessage(
  input: AsyncIterable<Buffer>,
  maxBytes: number,
): Promise<Result<unknown, FrameError>> {
  const decoder = new FrameDecoder(maxBytes);
  for await (const chunk of input) {
    const step = decoder.push(chunk);
    if (step.kind === 'message') {
      return ok(step.value);
    }
    if (step.kind === 'error') {
      return err(step.error);
    }
  }
  return err({
    code: 'BAD_FRAME',
    message:
      decoder.bufferedBytes === 0
        ? 'Input ended before a message arrived'
        : 'Input ended in the middle of a message',
  });
}
