import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from './config.js';
import { MCPServer } from './mcp-server.js';
import { SERVER_VERSION } from './version.js';

vi.mock('@reaatech/media-pipeline-mcp-storage', () => ({
  createStorage: () => ({
    put: vi.fn(),
    get: vi.fn(),
    getSignedUrl: vi.fn(),
    delete: vi.fn(),
    list: vi.fn().mockResolvedValue([]),
    healthCheck: vi.fn().mockResolvedValue(true),
  }),
}));

interface TestResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function post(
  port: number,
  payload: Record<string, unknown>,
  headers: Record<string, string> = {},
  path = '/',
): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

function getStatus(port: number, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    req.on('error', reject);
  });
}

interface JsonRpcResult {
  serverInfo?: { name: string; version: string };
  tools?: Array<{ name: string }>;
  success?: boolean;
  error?: string;
  summary?: { total_usd: number };
}

interface JsonRpcResponse {
  result: JsonRpcResult;
  error?: { code: number; message: string };
}

function parseJsonRpc(value: unknown): JsonRpcResponse {
  if (typeof value !== 'object' || value === null || !('result' in value)) {
    throw new Error('Expected a JSON-RPC response object with a result');
  }
  if (typeof value.result !== 'object' || value.result === null) {
    throw new Error('Expected a JSON-RPC result object');
  }
  return value as JsonRpcResponse;
}

function jsonRpcBody(response: TestResponse): JsonRpcResponse {
  if (response.headers['content-type']?.includes('text/event-stream')) {
    const data = response.body
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .at(-1);
    if (!data) throw new Error(`Missing SSE data in response: ${response.body}`);
    return parseJsonRpc(JSON.parse(data.slice(5).trim()));
  }
  return parseJsonRpc(JSON.parse(response.body));
}

function initialize(id = 1): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'security-regression-test', version: '1.0.0' },
    },
  };
}

async function openSession(
  port: number,
  headers: Record<string, string> = {},
): Promise<{ response: TestResponse; sessionId: string; headers: Record<string, string> }> {
  const response = await post(port, initialize(), headers);
  const sessionId = response.headers['mcp-session-id'];
  if (typeof sessionId !== 'string') throw new Error(`Initialize failed: ${response.body}`);
  const requestHeaders = { ...headers, 'mcp-session-id': sessionId };
  const initialized = await post(
    port,
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    requestHeaders,
  );
  expect(initialized.status).toBe(202);
  return { response, sessionId, headers: requestHeaders };
}

function config(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    logLevel: 'error',
    storage: { type: 'local', config: { basePath: './test-artifacts' } },
    providers: [],
    ...overrides,
  };
}

const webhookSecretKeys = [
  'REPLICATE_WEBHOOK_SECRET',
  'FAL_WEBHOOK_SECRET',
  'DEEPGRAM_WEBHOOK_SECRET',
] as const;

type WebhookSecretKey = (typeof webhookSecretKeys)[number];
type WebhookSecretSnapshot = Record<WebhookSecretKey, string | undefined>;

function snapshotWebhookSecrets(): WebhookSecretSnapshot {
  return {
    REPLICATE_WEBHOOK_SECRET: process.env.REPLICATE_WEBHOOK_SECRET,
    FAL_WEBHOOK_SECRET: process.env.FAL_WEBHOOK_SECRET,
    DEEPGRAM_WEBHOOK_SECRET: process.env.DEEPGRAM_WEBHOOK_SECRET,
  };
}

function restoreWebhookSecrets(snapshot: WebhookSecretSnapshot): void {
  for (const key of webhookSecretKeys) {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearWebhookSecrets(): void {
  for (const key of webhookSecretKeys) delete process.env[key];
}

function boundPort(server: MCPServer): number {
  const httpServer = server['httpServer'];
  if (!httpServer) throw new Error('Server is not listening');
  const address = httpServer.address();
  if (!address || typeof address !== 'object') throw new Error('Server has no bound TCP port');
  return address.port;
}

function rawRequestWithoutHost(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
      socket.end('GET / HTTP/1.0\r\n\r\n');
    });
    let response = '';
    socket.on('data', (chunk) => {
      response += chunk.toString();
    });
    socket.on('end', () => {
      const status = Number.parseInt(response.split(' ')[1] ?? '', 10);
      resolve(status);
    });
    socket.on('error', reject);
  });
}

const webhookFeatures: NonNullable<ServerConfig['features']> = {
  idempotency: false,
  contentCache: false,
  resumablePipelines: false,
  budgetCaps: false,
  dryRun: false,
  streaming: false,
  webhooks: true,
  routing: false,
  variants: false,
  subtitles: false,
  runContext: false,
  batch: false,
  safetyGate: false,
  provenance: false,
  multiTenant: false,
  mcpResources: false,
  sttStream: false,
};

describe('HTTP security integration', () => {
  let localServer: MCPServer;
  let localPort: number;
  let localSession: Awaited<ReturnType<typeof openSession>>;
  let remoteServer: MCPServer;
  let remotePort: number;
  let remoteSession: Awaited<ReturnType<typeof openSession>>;
  let originalWebhookSecrets: WebhookSecretSnapshot;

  beforeAll(async () => {
    originalWebhookSecrets = snapshotWebhookSecrets();
    clearWebhookSecrets();
    process.env.REPLICATE_WEBHOOK_SECRET = 'integration-secret';

    localServer = new MCPServer(config());
    await localServer.start();
    localPort = boundPort(localServer);

    remoteServer = new MCPServer(
      config({
        host: '0.0.0.0',
        allowedHosts: ['127.0.0.1'],
        features: webhookFeatures,
        auth: {
          enabled: true,
          apiKeys: [
            { key: 'cost-key', userId: 'cost-user', permissions: ['cost:read'] },
            { key: 'read-key', userId: 'read-user', permissions: ['artifact:read'] },
          ],
        },
      }),
    );
    await remoteServer.start();
    remotePort = boundPort(remoteServer);

    localSession = await openSession(localPort);
    remoteSession = await openSession(remotePort, {
      Host: '127.0.0.1',
      'X-API-Key': 'cost-key',
    });
  });

  afterAll(async () => {
    await localServer.stop();
    await remoteServer.stop();
    restoreWebhookSecrets(originalWebhookSecrets);
  });

  it('serves initialize, tools/list, and costs.summary to local no-Origin CLI requests', async () => {
    const initialized = jsonRpcBody(localSession.response);
    expect(initialized.result.serverInfo).toEqual({
      name: 'media-pipeline-mcp',
      version: SERVER_VERSION,
    });

    const tools = jsonRpcBody(
      await post(
        localPort,
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        localSession.headers,
      ),
    );
    expect((tools.result.tools ?? []).map((tool) => tool.name)).toContain('media.costs.summary');

    const costs = jsonRpcBody(
      await post(
        localPort,
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'media.costs.summary', arguments: {} },
        },
        localSession.headers,
      ),
    );
    expect(costs.result.success).toBe(true);
    expect(costs.result.summary?.total_usd).toBe(0);
  });

  it('accepts an approved Origin and rejects forged Host, Origin, port, and malformed values', async () => {
    const approved = await post(
      localPort,
      { jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} },
      { ...localSession.headers, Origin: `http://127.0.0.1:${localPort}` },
    );
    expect(approved.status).toBe(200);
    expect(jsonRpcBody(approved).result.tools?.length).toBeGreaterThan(0);

    const forgedHeaders: Array<Record<string, string>> = [
      { Host: 'evil.example' },
      { Host: `127.0.0.1:${localPort + 1}` },
      { Host: 'evil.example/path' },
      { Origin: 'http://evil.example' },
      { Origin: 'not-a-url' },
    ];
    for (const headers of forgedHeaders) {
      const response = await post(localPort, initialize(11), headers);
      expect(response.status).toBe(403);
      expect(JSON.parse(response.body)).toEqual({ error: 'Forbidden' });
    }
  });

  it('rejects a missing Host before MCP dispatch', async () => {
    await expect(rawRequestWithoutHost(localPort)).resolves.toBe(403);
  });

  it('allows infrastructure health checks outside the MCP Host allowlist', async () => {
    await expect(getStatus(remotePort, '/health', { Host: 'health-check.invalid' })).resolves.toBe(
      200,
    );
  });

  it('returns 401 for unauthenticated remote requests and accepts valid credentials', async () => {
    const host = { Host: '127.0.0.1' };
    const unauthorized = await post(remotePort, initialize(20), host);
    expect(unauthorized.status).toBe(401);

    const costs = jsonRpcBody(
      await post(
        remotePort,
        {
          jsonrpc: '2.0',
          id: 21,
          method: 'tools/call',
          params: { name: 'media.costs.summary', arguments: {} },
        },
        remoteSession.headers,
      ),
    );
    expect(costs.result.success).toBe(true);
  });

  it('denies a valid credential with insufficient permissions', async () => {
    const result = jsonRpcBody(
      await post(
        remotePort,
        {
          jsonrpc: '2.0',
          id: 22,
          method: 'tools/call',
          params: { name: 'media.artifact.delete', arguments: { artifact_id: 'artifact-1' } },
        },
        remoteSession.headers,
      ),
    );
    expect(result.result.success).toBe(false);
    expect(result.result.error).toBe('Forbidden');
  });

  it('applies Host and Origin validation before remote webhook dispatch', async () => {
    const forgedHeaders: Array<Record<string, string>> = [
      { Host: 'evil.example' },
      { Host: '127.0.0.1', Origin: 'http://evil.example' },
    ];
    for (const headers of forgedHeaders) {
      const response = await post(remotePort, {}, headers, '/webhooks/replicate/run-1');
      expect(response.status).toBe(403);
      expect(JSON.parse(response.body)).toEqual({ error: 'Forbidden' });
    }
  });

  it('returns 503 for a remote webhook provider without a configured secret', async () => {
    const response = await post(remotePort, {}, { Host: '127.0.0.1' }, '/webhooks/fal/run-1');
    expect(response.status).toBe(503);
    expect(JSON.parse(response.body).error).toMatch(/signature verification is not configured/i);
  });

  it('returns 401 for an invalid signature on a configured remote webhook provider', async () => {
    const response = await post(
      remotePort,
      {},
      { Host: '127.0.0.1', 'webhook-signature': 'invalid' },
      '/webhooks/replicate/run-1',
    );
    expect(response.status).toBe(401);
    expect(JSON.parse(response.body)).toEqual({ error: 'Invalid signature' });
  });

  it('rejects remote webhook startup without any provider secret before binding', async () => {
    const activeSecrets = snapshotWebhookSecrets();
    clearWebhookSecrets();
    try {
      const noSecretServer = new MCPServer(
        config({
          host: '0.0.0.0',
          allowedHosts: ['127.0.0.1'],
          features: webhookFeatures,
          auth: { enabled: true, jwtSecret: 'a'.repeat(32) },
        }),
      );
      await expect(noSecretServer.start()).rejects.toThrow(/webhook secret/i);
      expect(noSecretServer['httpServer']).toBeNull();
    } finally {
      restoreWebhookSecrets(activeSecrets);
    }
  });

  it('rejects unsafe direct programmatic configs before initialization or binding', () => {
    expect(() => new MCPServer(config({ host: '192.168.1.20' }))).toThrow(/authentication/);
    expect(
      () =>
        new MCPServer(
          config({
            host: '::',
            auth: { enabled: true, jwtSecret: 'a'.repeat(32) },
          }),
        ),
    ).toThrow(/allowedHosts/);
    expect(
      () =>
        new MCPServer(
          config({
            host: 'example.com',
            auth: { enabled: true, jwtSecret: 'short' },
          }),
        ),
    ).toThrow(/32/);
  });
});
