import type http from 'node:http';
import { isIPv6 } from 'node:net';
import type { ServerConfig } from './config.js';

function formatHostname(hostname: string): string {
  const normalized = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  return isIPv6(normalized) ? `[${normalized}]` : normalized;
}

export function normalizeHost(value: string): string | undefined {
  if (
    value.length === 0 ||
    value.trim() !== value ||
    /[\s\\/@?#,]/.test(value) ||
    value.includes(']') !== value.includes('[')
  ) {
    return undefined;
  }

  try {
    const url = new URL(`http://${value}`);
    if (
      !url.hostname ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    const hostname = formatHostname(url.hostname);
    return url.port ? `${hostname}:${url.port}` : hostname;
  } catch {
    return undefined;
  }
}

export function normalizeOrigin(value: string): string | undefined {
  if (value.length === 0 || value.trim() !== value || /[\s\\@#,]/.test(value)) {
    return undefined;
  }

  try {
    const url = new URL(value);
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    const hostname = formatHostname(url.hostname);
    return `${url.protocol}//${hostname}${url.port ? `:${url.port}` : ''}`;
  } catch {
    return undefined;
  }
}

function normalizeAllowedHosts(hosts: string[]): Set<string> {
  const normalized = new Set<string>();
  for (const host of hosts) {
    const value = normalizeHost(host);
    if (!value) throw new Error(`Invalid allowed host: ${host}`);
    normalized.add(value);
  }
  return normalized;
}

function normalizeAllowedOrigins(origins: string[]): Set<string> {
  const normalized = new Set<string>();
  for (const origin of origins) {
    const value = normalizeOrigin(origin);
    if (!value) throw new Error(`Invalid allowed origin: ${origin}`);
    normalized.add(value);
  }
  return normalized;
}

export function resolveAllowedHosts(config: ServerConfig, port: number): Set<string> {
  if (config.allowedHosts) return normalizeAllowedHosts(config.allowedHosts);
  const configuredHost = isIPv6(config.host.replace(/^\[|\]$/g, ''))
    ? `[${config.host.replace(/^\[|\]$/g, '')}]`
    : config.host;
  return normalizeAllowedHosts([`${configuredHost}:${port}`]);
}

export function resolveAllowedOrigins(
  config: ServerConfig,
  allowedHosts: Set<string>,
): Set<string> {
  if (config.allowedOrigins) return normalizeAllowedOrigins(config.allowedOrigins);
  return normalizeAllowedOrigins(Array.from(allowedHosts, (host) => `http://${host}`));
}

export function validateRequestHeaders(
  req: http.IncomingMessage,
  allowedHosts: Set<string>,
  allowedOrigins: Set<string>,
): boolean {
  const host = req.headers.host;
  if (typeof host !== 'string') return false;
  const normalizedHost = normalizeHost(host);
  if (!normalizedHost || !allowedHosts.has(normalizedHost)) return false;

  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (typeof origin !== 'string') return false;
  const normalizedOrigin = normalizeOrigin(origin);
  return normalizedOrigin !== undefined && allowedOrigins.has(normalizedOrigin);
}
