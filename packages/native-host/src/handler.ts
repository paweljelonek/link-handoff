import {
  PROTOCOL_VERSION,
  errorResponse,
  parseRequest,
  validateOpenableUrl,
  type HostInfo,
  type HostResponse,
} from '@link-handoff/core';
import type { Logger, UrlOpener } from './ports.ts';

export interface HandlerDependencies {
  readonly opener: UrlOpener;
  readonly hostInfo: HostInfo;
  readonly logger: Logger;
}

/**
 * Answers one request from the extension. The URL is validated again here:
 * the host is the trust boundary, whatever the extension checked before.
 */
export async function handleMessage(
  raw: unknown,
  deps: HandlerDependencies,
): Promise<HostResponse> {
  const { hostInfo, logger, opener } = deps;
  const parsed = parseRequest(raw);
  if (!parsed.ok) {
    const { id, ...error } = parsed.error;
    await logger.info('request rejected', { code: error.code });
    return errorResponse(id, error);
  }
  const request = parsed.value;
  const debug = request.debug === true;

  switch (request.type) {
    case 'ping':
      await logger.info('ping');
      return { v: PROTOCOL_VERSION, id: request.id, ok: true, type: 'pong', host: hostInfo };
    case 'open': {
      const url = validateOpenableUrl(request.url);
      if (!url.ok) {
        await logger.info('open rejected', {
          code: url.error.code,
          ...(debug ? { url: request.url } : {}),
        });
        return errorResponse(request.id, url.error);
      }
      const opened = await opener.open(url.value);
      if (!opened.ok) {
        await logger.error('open failed', {
          reason: opened.error.message,
          ...(debug ? { url: url.value } : {}),
        });
        return errorResponse(request.id, { code: 'OPEN_FAILED', message: opened.error.message });
      }
      await logger.info('opened', debug ? { url: url.value } : {});
      return { v: PROTOCOL_VERSION, id: request.id, ok: true, type: 'opened' };
    }
  }
}
