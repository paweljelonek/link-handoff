import {
  PROTOCOL_VERSION,
  classifyNativeMessagingError,
  err,
  ok,
  parseResponse,
  type HostInfo,
  type HostRequest,
  type HostResponse,
  type Result,
} from '@link-handoff/core';
import type { HandoffError, Scheduler, UrlOpener } from './ports.ts';

/**
 * How long to wait for the host, in milliseconds. A cold start of the
 * executable can take a few seconds on Windows with antivirus scanning.
 */
export const HOST_RESPONSE_TIMEOUT_MS = 10_000;

/** Sends one message to the native host and resolves to its reply (`runtime.sendNativeMessage`). */
export type NativeSend = (message: HostRequest) => Promise<unknown>;

type SuccessResponse = Extract<HostResponse, { ok: true }>;

const TIMED_OUT = Symbol('timed out');

/** Talks to the native host with protocol v1: one request, one response, one host process. */
export class NativeHostClient implements UrlOpener {
  readonly #send: NativeSend;
  readonly #newId: () => string;
  readonly #schedule: Scheduler;
  readonly #timeoutMs: number;

  constructor(
    send: NativeSend,
    newId: () => string,
    schedule: Scheduler,
    timeoutMs: number = HOST_RESPONSE_TIMEOUT_MS,
  ) {
    this.#send = send;
    this.#newId = newId;
    this.#schedule = schedule;
    this.#timeoutMs = timeoutMs;
  }

  async open(url: string, debug: boolean): Promise<Result<void, HandoffError>> {
    const request: HostRequest = {
      v: PROTOCOL_VERSION,
      id: this.#newId(),
      type: 'open',
      url,
      debug,
    };
    const response = await this.#exchange(request);
    if (!response.ok) {
      return response;
    }
    return response.value.type === 'opened' ? ok(undefined) : unexpected(response.value.type);
  }

  async ping(): Promise<Result<HostInfo, HandoffError>> {
    const request: HostRequest = { v: PROTOCOL_VERSION, id: this.#newId(), type: 'ping' };
    const response = await this.#exchange(request);
    if (!response.ok) {
      return response;
    }
    return response.value.type === 'pong'
      ? ok(response.value.host)
      : unexpected(response.value.type);
  }

  async #exchange(request: HostRequest): Promise<Result<SuccessResponse, HandoffError>> {
    let cancelTimer = (): void => undefined;
    const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
      cancelTimer = this.#schedule(() => {
        resolve(TIMED_OUT);
      }, this.#timeoutMs);
    });

    let reply: unknown;
    try {
      reply = await Promise.race([this.#send(request), timeout]);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return err({ origin: 'client', code: classifyNativeMessagingError(message), message });
    } finally {
      cancelTimer();
    }
    if (reply === TIMED_OUT) {
      return err({
        origin: 'client',
        code: 'HOST_TIMEOUT',
        message: `No answer from the native host within ${String(this.#timeoutMs)} ms`,
      });
    }

    const parsed = parseResponse(reply, request.id);
    if (!parsed.ok) {
      return err({ origin: 'client', ...parsed.error });
    }
    const response = parsed.value;
    if (!response.ok) {
      return err({ origin: 'host', code: response.error.code, message: response.error.message });
    }
    return ok(response);
  }
}

function unexpected(type: string): Result<never, HandoffError> {
  return err({
    origin: 'client',
    code: 'HOST_PROTOCOL_MISMATCH',
    message: `Unexpected response type: ${type}`,
  });
}
