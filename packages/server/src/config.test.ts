import { describe, expect, it } from 'vitest';
import { loadConfig, ServerConfigSchema, validateConfig } from './config.js';

describe('config', () => {
  describe('loadConfig', () => {
    it('should load default config with local storage', () => {
      const config = loadConfig({});

      expect(config.port).toBe(8080);
      expect(config.host).toBe('127.0.0.1');
      expect(config.logLevel).toBe('info');
      expect(config.storage.type).toBe('local');
      if (config.storage.type === 'local') {
        expect(config.storage.config.basePath).toBe('./artifacts');
      }
    });

    it('should load S3 config from environment', () => {
      const config = loadConfig({
        STORAGE_TYPE: 's3',
        S3_BUCKET: 'my-bucket',
        S3_REGION: 'us-west-2',
        S3_PREFIX: 'custom-prefix/',
      });

      expect(config.storage.type).toBe('s3');
      if (config.storage.type === 's3') {
        expect(config.storage.config.bucket).toBe('my-bucket');
        expect(config.storage.config.region).toBe('us-west-2');
        expect(config.storage.config.prefix).toBe('custom-prefix/');
      }
    });

    it('should load GCS config from environment', () => {
      const config = loadConfig({
        STORAGE_TYPE: 'gcs',
        GCS_BUCKET: 'gcs-bucket',
        GCS_PREFIX: 'gcs-prefix/',
      });

      expect(config.storage.type).toBe('gcs');
      if (config.storage.type === 'gcs') {
        expect(config.storage.config.bucket).toBe('gcs-bucket');
        expect(config.storage.config.prefix).toBe('gcs-prefix/');
      }
    });

    it('should load Google provider config from environment', () => {
      const config = loadConfig({
        GOOGLE_PROJECT_ID: 'test-project',
        GOOGLE_LOCATION: 'us-central1',
        GOOGLE_DOCUMENT_AI_PROCESSOR_ID: 'processor-123',
        GOOGLE_GEMINI_MODEL: 'gemini-2.5-pro',
        GOOGLE_KEY_FILE: '/tmp/google.json',
      });

      expect(config.providers).toHaveLength(1);
      expect(config.providers[0]).toEqual({
        name: 'google',
        operations: [
          'document.ocr',
          'document.extract_tables',
          'document.extract_fields',
          'image.describe',
        ],
        config: {
          projectId: 'test-project',
          location: 'us-central1',
          documentAiProcessorId: 'processor-123',
          geminiModel: 'gemini-2.5-pro',
          keyFile: '/tmp/google.json',
        },
      });
    });

    it('should load config with custom port and host', () => {
      const config = loadConfig({
        PORT: '3000',
        HOST: 'localhost',
      });

      expect(config.port).toBe(3000);
      expect(config.host).toBe('localhost');
    });

    it('should load config with custom log level', () => {
      const config = loadConfig({
        LOG_LEVEL: 'debug',
      });

      expect(config.logLevel).toBe('debug');
    });

    it('should load local config with TTL', () => {
      const config = loadConfig({
        STORAGE_TTL: '3600',
      });

      expect(config.storage.type).toBe('local');
      if (config.storage.type === 'local') {
        expect(config.storage.config.ttl).toBe(3600000);
      }
    });

    it('should load local config with HTTP serve enabled', () => {
      const config = loadConfig({
        STORAGE_SERVE_HTTP: 'true',
        STORAGE_TYPE: 'local',
      });

      expect(config.storage.type).toBe('local');
      if (config.storage.type === 'local') {
        expect(config.storage.config.serveHttp).toBe(true);
      }
    });

    it('should parse allowed hosts and origins from comma-separated environment values', () => {
      const config = loadConfig({
        MCP_ALLOWED_HOSTS: ' localhost:8080, 127.0.0.1:8080 ,',
        MCP_ALLOWED_ORIGINS: 'http://localhost:8080, http://127.0.0.1:8080',
      });

      expect(config.allowedHosts).toEqual(['localhost:8080', '127.0.0.1:8080']);
      expect(config.allowedOrigins).toEqual(['http://localhost:8080', 'http://127.0.0.1:8080']);
    });

    it('should reject unauthenticated non-loopback environment config', () => {
      expect(() => loadConfig({ HOST: '0.0.0.0' })).toThrow(/authentication/);
      expect(() => loadConfig({ HOST: '192.168.1.10' })).toThrow(/authentication/);
    });

    it.each(['', ',', ' , ,  '])(
      'should reject empty API_KEYS on non-loopback host: %j',
      (apiKeys) => {
        expect(() =>
          loadConfig({
            HOST: '0.0.0.0',
            MCP_ALLOWED_HOSTS: '127.0.0.1',
            AUTH_ENABLED: 'true',
            API_KEYS: apiKeys,
          }),
        ).toThrow();
      },
    );

    it('should trim and filter valid environment API keys before constructing identities', () => {
      const result = loadConfig({
        HOST: '0.0.0.0',
        MCP_ALLOWED_HOSTS: '127.0.0.1',
        AUTH_ENABLED: 'true',
        API_KEYS: ' first-key, , second-key ',
      });

      expect(result.auth?.apiKeys).toMatchObject([
        { key: 'first-key', userId: 'user-first-ke' },
        { key: 'second-key', userId: 'user-second-k' },
      ]);
    });
  });

  describe('validateConfig', () => {
    it('should validate a valid config object', () => {
      const config = {
        port: 8080,
        host: '127.0.0.1',
        logLevel: 'info' as const,
        storage: {
          type: 'local' as const,
          config: {
            basePath: './artifacts',
          },
        },
      };

      const validated = validateConfig(config);
      expect(validated.port).toBe(8080);
    });

    it('should throw on invalid config', () => {
      const invalidConfig = {
        port: 'not-a-number',
        storage: {
          type: 'local',
        },
      };

      expect(() => validateConfig(invalidConfig)).toThrow();
    });

    it('should validate config with S3 storage', () => {
      const config = {
        storage: {
          type: 's3',
          config: {
            bucket: 'my-bucket',
            region: 'us-east-1',
          },
        },
      };

      const validated = validateConfig(config);
      expect(validated.storage.type).toBe('s3');
    });

    it('should validate config with GCS storage', () => {
      const config = {
        storage: {
          type: 'gcs',
          config: {
            bucket: 'my-bucket',
            projectId: 'my-project',
          },
        },
      };

      const validated = validateConfig(config);
      expect(validated.storage.type).toBe('gcs');
    });
  });

  describe('ServerConfigSchema', () => {
    it('should have correct default values', () => {
      const config = {
        storage: {
          type: 'local',
          config: { basePath: './artifacts' },
        },
      };

      const result = ServerConfigSchema.parse(config);

      expect(result.port).toBe(8080);
      expect(result.host).toBe('127.0.0.1');
      expect(result.logLevel).toBe('info');
      expect(result.providers).toEqual([]);
    });

    it('should preserve omitted optional objects and apply defaults to supplied objects with Zod 4', () => {
      const base = {
        storage: { type: 'local', config: { basePath: './artifacts' } },
      } as const;
      const omitted = ServerConfigSchema.parse(base);

      expect(omitted.auth).toBeUndefined();
      expect(omitted.rateLimit).toBeUndefined();
      expect(omitted.budget).toBeUndefined();
      expect(omitted.features).toBeUndefined();

      const result = ServerConfigSchema.parse({
        ...base,
        auth: {},
        rateLimit: {},
        budget: {},
        features: {},
      });

      expect(result.auth).toEqual({ enabled: false });
      expect(result.rateLimit).toEqual({
        enabled: true,
        clientRequestsPerMinute: 60,
        clientBurstSize: 10,
        expensiveOperationsPerMinute: 10,
      });
      expect(result.budget).toEqual({ alertThreshold: 0.9 });
      expect(result.features).toMatchObject({
        idempotency: true,
        budgetCaps: true,
        dryRun: true,
        runContext: true,
        safetyGate: false,
      });
    });

    it('should reject invalid log level', () => {
      const config = {
        storage: {
          type: 'local',
          config: { basePath: './artifacts' },
        },
        logLevel: 'invalid',
      };

      expect(() => ServerConfigSchema.parse(config)).toThrow();
    });

    it('should reject missing required storage', () => {
      const config = {
        port: 8080,
      };

      expect(() => ServerConfigSchema.parse(config)).toThrow();
    });

    it.each([
      'localhost',
      '127.0.0.1',
      '127.1',
      '127.000.000.001',
      '0x7f.0.0.1',
      '2130706433',
      '127.255.255.254',
      '::1',
      '0:0:0:0:0:0:0:1',
    ])('should allow unauthenticated loopback host %s', (host) => {
      expect(() =>
        ServerConfigSchema.parse({
          host,
          storage: { type: 'local', config: { basePath: './artifacts' } },
        }),
      ).not.toThrow();
    });

    it('should require authentication for every non-loopback host', () => {
      for (const host of ['0.0.0.0', '::', '0:0:0:0:0:0:0:0', 'example.com', '192.168.1.10']) {
        expect(() =>
          ServerConfigSchema.parse({
            host,
            storage: { type: 'local', config: { basePath: './artifacts' } },
          }),
        ).toThrow(/authentication/);
      }
    });

    it.each([
      '0.0.0.0',
      '0',
      '00.0.0.0',
      '0x0.0.0.0',
      '0x00000000',
      '0.0.0',
      '::',
      '0:0:0:0:0:0:0:0',
    ])('should require explicit allowed hosts for authenticated wildcard binding to %s', (host) => {
      const config = {
        host,
        auth: { enabled: true, jwtSecret: 'a'.repeat(32) },
        storage: { type: 'local', config: { basePath: './artifacts' } },
      };
      expect(() => ServerConfigSchema.parse(config)).toThrow(/allowedHosts/);
      expect(() =>
        ServerConfigSchema.parse({ ...config, allowedHosts: ['media.example.com:8080'] }),
      ).not.toThrow();
    });

    it.each(['', '   '])('should reject an empty direct API key: %j', (key) => {
      expect(() =>
        ServerConfigSchema.parse({
          host: 'example.com',
          auth: {
            enabled: true,
            apiKeys: [{ key, userId: 'user-1', permissions: ['cost:read'] }],
          },
          storage: { type: 'local', config: { basePath: './artifacts' } },
        }),
      ).toThrow();
    });

    it('should trim a valid direct API key', () => {
      const result = ServerConfigSchema.parse({
        host: 'example.com',
        auth: {
          enabled: true,
          apiKeys: [{ key: ' valid-key ', userId: 'user-1', permissions: ['cost:read'] }],
        },
        storage: { type: 'local', config: { basePath: './artifacts' } },
      });

      expect(result.auth?.apiKeys?.[0]?.key).toBe('valid-key');
    });

    it('should reject invalid credentials on a non-loopback host', () => {
      expect(() =>
        ServerConfigSchema.parse({
          host: 'example.com',
          auth: { enabled: true, jwtSecret: 'too-short' },
          storage: { type: 'local', config: { basePath: './artifacts' } },
        }),
      ).toThrow(/32/);
    });
  });
});
