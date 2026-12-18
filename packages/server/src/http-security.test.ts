import type http from 'node:http';
import { describe, expect, it } from 'vitest';
import { normalizeHost, normalizeOrigin, validateRequestHeaders } from './http-security.js';

function request(headers: Record<string, string | string[] | undefined>): http.IncomingMessage {
  return { headers } as http.IncomingMessage;
}

describe('HTTP request security', () => {
  it('normalizes hostname case, trailing dots, ports, and IPv6 authorities', () => {
    expect(normalizeHost('LOCALHOST.:8080')).toBe('localhost:8080');
    expect(normalizeHost('127.0.0.1:8080')).toBe('127.0.0.1:8080');
    expect(normalizeHost('[0:0:0:0:0:0:0:1]:8080')).toBe('[::1]:8080');
    expect(normalizeOrigin('HTTP://LOCALHOST.:8080')).toBe('http://localhost:8080');
    expect(normalizeOrigin('https://[0:0:0:0:0:0:0:1]:443')).toBe('https://[::1]');
  });

  it.each([
    'localhost:8080/path',
    'user@localhost:8080',
    'localhost:8080, evil.example',
    'localhost:not-a-port',
    '[::1:8080',
    'https://localhost:8080',
  ])('rejects malformed Host value %s', (host) => {
    expect(normalizeHost(host)).toBeUndefined();
  });

  it.each(['not-a-url', 'https://localhost:8080/path', 'null', 'localhost:8080'])(
    'rejects malformed Origin value %s',
    (origin) => {
      expect(normalizeOrigin(origin)).toBeUndefined();
    },
  );

  it('requires an approved Host and accepts a missing Origin', () => {
    const hosts = new Set(['localhost:8080']);
    const origins = new Set(['http://localhost:8080']);

    expect(validateRequestHeaders(request({ host: 'LOCALHOST.:8080' }), hosts, origins)).toBe(true);
    expect(validateRequestHeaders(request({}), hosts, origins)).toBe(false);
    expect(validateRequestHeaders(request({ host: 'localhost:8081' }), hosts, origins)).toBe(false);
    expect(validateRequestHeaders(request({ host: ['localhost:8080'] }), hosts, origins)).toBe(
      false,
    );
  });

  it('rejects every supplied unapproved Origin', () => {
    const hosts = new Set(['localhost:8080']);
    const origins = new Set(['http://localhost:8080']);

    expect(
      validateRequestHeaders(
        request({ host: 'localhost:8080', origin: 'http://localhost:8080' }),
        hosts,
        origins,
      ),
    ).toBe(true);
    expect(
      validateRequestHeaders(
        request({ host: 'localhost:8080', origin: 'http://evil.example' }),
        hosts,
        origins,
      ),
    ).toBe(false);
    expect(
      validateRequestHeaders(request({ host: 'localhost:8080', origin: '' }), hosts, origins),
    ).toBe(false);
  });
});
