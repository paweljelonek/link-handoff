import { describe, expect, it } from 'vitest';
import { handleMessage } from '../src/handler.ts';
import { FakeOpener, MemoryLogger } from './fakes.ts';

const ID = 'request-1';
const hostInfo = { version: '1.2.3', platform: 'linux', protocol: { min: 1, max: 1 } };

function setup() {
  const opener = new FakeOpener();
  const logger = new MemoryLogger();
  return { opener, logger, deps: { opener, logger, hostInfo } };
}

describe('handleMessage', () => {
  it('answers a ping with host details', async () => {
    const { deps, logger } = setup();
    expect(await handleMessage({ v: 1, id: ID, type: 'ping' }, deps)).toEqual({
      v: 1,
      id: ID,
      ok: true,
      type: 'pong',
      host: hostInfo,
    });
    expect(logger.lines).toEqual(['INFO ping {}']);
  });

  it('opens a valid URL in its normalised form and logs no URL by default', async () => {
    const { deps, opener, logger } = setup();
    const response = await handleMessage(
      { v: 1, id: ID, type: 'open', url: 'HTTPS://Example.com' },
      deps,
    );
    expect(response).toEqual({ v: 1, id: ID, ok: true, type: 'opened' });
    expect(opener.opened).toEqual(['https://example.com/']);
    expect(logger.lines).toEqual(['INFO opened {}']);
  });

  it('logs the URL only when debug logging is requested', async () => {
    const { deps, logger } = setup();
    await handleMessage(
      { v: 1, id: ID, type: 'open', url: 'https://example.com/', debug: true },
      deps,
    );
    expect(logger.lines).toEqual(['INFO opened {"url":"https://example.com/"}']);
  });

  it.each([
    ['javascript:alert(1)', 'UNSUPPORTED_SCHEME'],
    ['file:///etc/passwd', 'UNSUPPORTED_SCHEME'],
    ['https://example.com/\r\n', 'URL_FORBIDDEN_CHARS'],
    ['https://a@example.com/', 'URL_HAS_CREDENTIALS'],
    [`https://example.com/${'a'.repeat(9000)}`, 'URL_TOO_LONG'],
    ['nonsense', 'INVALID_URL'],
  ])('refuses %j with %s without opening anything', async (url, code) => {
    const { deps, opener } = setup();
    const response = await handleMessage({ v: 1, id: ID, type: 'open', url }, deps);
    expect(response).toEqual({
      v: 1,
      id: ID,
      ok: false,
      error: expect.objectContaining({ code }) as unknown,
    });
    expect(opener.opened).toEqual([]);
  });

  it('logs a refused URL only in debug mode', async () => {
    const quiet = setup();
    await handleMessage({ v: 1, id: ID, type: 'open', url: 'file:///x' }, quiet.deps);
    const verbose = setup();
    await handleMessage(
      { v: 1, id: ID, type: 'open', url: 'file:///x', debug: true },
      verbose.deps,
    );

    expect(quiet.logger.lines).toEqual(['INFO open rejected {"code":"UNSUPPORTED_SCHEME"}']);
    expect(verbose.logger.lines).toEqual([
      'INFO open rejected {"code":"UNSUPPORTED_SCHEME","url":"file:///x"}',
    ]);
  });

  it('reports an opener failure', async () => {
    const { deps, opener, logger } = setup();
    opener.failure = 'Could not start xdg-open: ENOENT';

    const response = await handleMessage(
      { v: 1, id: ID, type: 'open', url: 'https://example.com/', debug: true },
      deps,
    );

    expect(response).toEqual({
      v: 1,
      id: ID,
      ok: false,
      error: { code: 'OPEN_FAILED', message: 'Could not start xdg-open: ENOENT' },
    });
    expect(logger.lines).toEqual([
      'ERROR open failed {"reason":"Could not start xdg-open: ENOENT","url":"https://example.com/"}',
    ]);
  });

  it('logs an opener failure without the URL by default', async () => {
    const { deps, opener, logger } = setup();
    opener.failure = 'boom';
    await handleMessage({ v: 1, id: ID, type: 'open', url: 'https://example.com/' }, deps);
    expect(logger.lines).toEqual(['ERROR open failed {"reason":"boom"}']);
  });

  it('rejects malformed requests', async () => {
    const { deps, logger } = setup();
    expect(await handleMessage({ v: 1, type: 'ping' }, deps)).toEqual({
      v: 1,
      id: null,
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'Request id is missing or invalid' },
    });
    expect(logger.lines).toEqual(['INFO request rejected {"code":"BAD_REQUEST"}']);
  });

  it('reports an unsupported protocol version with the supported range', async () => {
    const { deps } = setup();
    expect(await handleMessage({ v: 7, id: ID, type: 'ping' }, deps)).toEqual({
      v: 1,
      id: ID,
      ok: false,
      error: {
        code: 'UNSUPPORTED_VERSION',
        message: 'Protocol version 7 is not supported',
        protocol: { min: 1, max: 1 },
      },
    });
  });
});
