import type { ProviderInput } from '@reaatech/media-pipeline-mcp-provider-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ctorSpy = vi.fn();
const executeSpy = vi.fn();
const estimateSpy = vi.fn();

vi.mock('@reaatech/media-pipeline-mcp-openai', () => ({
  OpenAIProvider: class {
    name = 'openai';
    supportedOperations = ['image.generate'];
    constructor(config: Record<string, unknown>) {
      ctorSpy(config);
    }
    execute(input: ProviderInput) {
      executeSpy(this, input);
      return Promise.resolve({
        data: Buffer.from('image'),
        mimeType: 'image/png',
        metadata: {},
        costUsd: 0.01,
      });
    }
    estimateCost(input: ProviderInput) {
      estimateSpy(this, input);
      return Promise.resolve({ costUsd: 0.01, currency: 'USD', estimatedDurationMs: 100 });
    }
    healthCheck = vi.fn().mockResolvedValue({ healthy: true });
  },
}));

vi.mock('@reaatech/media-pipeline-mcp-google', () => ({
  GoogleProvider: class {
    name = 'google';
    supportedOperations = ['document.ocr'];
    constructor(config: Record<string, unknown>) {
      ctorSpy(config);
    }
    execute = vi.fn();
    healthCheck = vi.fn().mockResolvedValue({ healthy: true });
  },
}));

vi.mock('@reaatech/media-pipeline-mcp-stability', () => ({ StabilityProvider: class {} }));
vi.mock('@reaatech/media-pipeline-mcp-replicate', () => ({ ReplicateProvider: class {} }));
vi.mock('@reaatech/media-pipeline-mcp-fal', () => ({ FalProvider: class {} }));
vi.mock('@reaatech/media-pipeline-mcp-elevenlabs', () => ({ ElevenLabsProvider: class {} }));
vi.mock('@reaatech/media-pipeline-mcp-deepgram', () => ({ DeepgramProvider: class {} }));
vi.mock('@reaatech/media-pipeline-mcp-anthropic', () => ({ AnthropicProvider: class {} }));

import { createProvider } from './provider-factory.js';

describe('createProvider', () => {
  beforeEach(() => {
    ctorSpy.mockReset();
    executeSpy.mockReset();
    estimateSpy.mockReset();
  });

  it('should inject API keys for providers that require them', async () => {
    process.env.OPENAI_API_KEY = 'openai-key';

    const provider = await createProvider({
      name: 'openai',
      operations: ['image.generate'],
    });

    expect(provider).toBeTruthy();
    expect(ctorSpy).toHaveBeenCalledWith({ apiKey: 'openai-key' });

    process.env.OPENAI_API_KEY = undefined;
  });

  it('should preserve provider input shape and estimateCost receiver', async () => {
    process.env.OPENAI_API_KEY = 'openai-key';
    const provider = await createProvider({ name: 'openai', operations: ['image.generate'] });
    if (!provider) throw new Error('Expected OpenAI provider');

    const input = {
      operation: 'image.generate',
      params: { prompt: 'test' },
      config: { model: 'test-model' },
    };
    await provider.execute(input.operation, input.params, input.config);
    if (!provider.estimateCost) throw new Error('Expected cost estimator');
    await provider.estimateCost(input);

    expect(executeSpy).toHaveBeenCalledWith(expect.anything(), input);
    expect(estimateSpy).toHaveBeenCalledWith(expect.anything(), input);
    expect(estimateSpy.mock.calls[0][0]).toBe(executeSpy.mock.calls[0][0]);
    process.env.OPENAI_API_KEY = undefined;
  });

  it('should create google provider without requiring GOOGLE_API_KEY', async () => {
    const provider = await createProvider({
      name: 'google',
      operations: ['document.ocr'],
      config: { projectId: 'test-project' },
    });

    expect(provider).toBeTruthy();
    expect(ctorSpy).toHaveBeenCalledWith({ projectId: 'test-project' });
  });
});
