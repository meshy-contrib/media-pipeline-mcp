import type { ProviderInput } from '@reaatech/media-pipeline-mcp-provider-core';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { MeshyProvider } from './meshy-provider.js';

/**
 * Meshy provider tests.
 *
 * The provider now hits Meshy's v2 REST API (POST text-to-3d / image-to-3d, poll
 * status, download model). Untextured text and image generation use one task;
 * textured text generation refines a completed preview before downloading.
 *
 * Health check mocks a 200 from `/users/me`. apiKey-missing path short-circuits and
 * doesn't need a mock.
 */

function mockSuccessfulSequence(fetchSpy: MockInstance<typeof fetch>, formats: string[]): void {
  const modelUrls: Record<string, string> = {};
  for (const f of formats) modelUrls[f] = `https://meshy.example/${f}.bin`;
  fetchSpy
    .mockResolvedValueOnce(new Response(JSON.stringify({ result: 'task-1' }), { status: 200 }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'task-1',
          status: 'SUCCEEDED',
          model_urls: modelUrls,
        }),
        { status: 200 },
      ),
    )
    .mockResolvedValueOnce(new Response(Buffer.from([0x67, 0x6c, 0x54, 0x46]), { status: 200 }));
}

describe('MeshyProvider', () => {
  let fetchSpy: MockInstance<typeof fetch>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  describe('provider metadata', () => {
    it('should have correct name', () => {
      const provider = new MeshyProvider();
      expect(provider.name).toBe('meshy');
    });

    it('should support mesh.generate operation', () => {
      const provider = new MeshyProvider();
      expect(provider.supportedOperations).toContain('mesh.generate');
    });
  });

  describe('healthCheck', () => {
    it('should return healthy=true when apiKey is configured and probe succeeds', async () => {
      fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      const health = await provider.healthCheck();
      expect(health.healthy).toBe(true);
    });

    it('should return healthy=false when apiKey is not configured', async () => {
      const provider = new MeshyProvider({});
      const health = await provider.healthCheck();
      expect(health.healthy).toBe(false);
      expect(health.error).toBe('MESHY_API_KEY not configured');
    });
  });

  describe('estimateCost', () => {
    it('should return cost estimate with positive costUsd', async () => {
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      const cost = await provider.estimateCost({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'test' },
      });
      expect(cost.costUsd).toBeGreaterThan(0);
      expect(cost.currency).toBe('USD');
    });

    it('should price refine (textured) higher than preview', async () => {
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      const previewCost = await provider.estimateCost({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'test' },
      });
      const refineCost = await provider.estimateCost({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'test', texture: { enabled: true } },
      });
      expect(refineCost.costUsd).toBeGreaterThan(previewCost.costUsd);
      expect(previewCost).toEqual({ costUsd: 0.2, currency: 'USD' });
      expect(refineCost).toEqual({ costUsd: 0.3, currency: 'USD' });
    });

    it.each([
      [false, 0.2],
      [true, 0.3],
    ])('should price a single image task (textured: %s)', async (enabled, costUsd) => {
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      expect(
        await provider.estimateCost({
          operation: 'mesh.generate',
          config: {},
          params: { sourceArtifactId: 'image-123', texture: { enabled } },
        }),
      ).toEqual({ costUsd, currency: 'USD' });
    });
  });

  describe('execute', () => {
    it('should execute mesh.generate with prompt and default format (glb)', async () => {
      mockSuccessfulSequence(fetchSpy, ['glb']);
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const input: ProviderInput = {
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'A 3D model of a chair' },
      };
      const result = await provider.execute(input);
      expect(result.data).toBeDefined();
      expect(result.mimeType).toBe('model/gltf-binary');
      expect(result.metadata.format).toBe('glb');
      expect(result.metadata.prompt).toBe('A 3D model of a chair');
      expect(result.costUsd).toBe(0.2);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(fetchSpy).toHaveBeenNthCalledWith(1, 'https://api.meshy.ai/openapi/v2/text-to-3d', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-key',
          'Content-Type': 'application/json',
          'User-Agent': 'media-pipeline-mcp-meshy/0.4.0',
        },
        body: JSON.stringify({
          mode: 'preview',
          prompt: 'A 3D model of a chair',
          ai_model: 'latest',
        }),
      });
      expect(fetchSpy).toHaveBeenNthCalledWith(2, 'https://api.meshy.ai/openapi/v2/tasks/task-1', {
        headers: {
          Authorization: 'Bearer test-key',
          'User-Agent': 'media-pipeline-mcp-meshy/0.4.0',
        },
      });
    });

    it('should execute mesh.generate with fbx format', async () => {
      mockSuccessfulSequence(fetchSpy, ['glb', 'fbx']);
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const result = await provider.execute({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'A chair', format: 'fbx' },
      });
      expect(result.metadata.format).toBe('fbx');
    });

    it('should execute mesh.generate with obj format', async () => {
      mockSuccessfulSequence(fetchSpy, ['glb', 'obj']);
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const result = await provider.execute({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'A chair', format: 'obj' },
      });
      expect(result.metadata.format).toBe('obj');
    });

    it('should execute mesh.generate with usdz format', async () => {
      mockSuccessfulSequence(fetchSpy, ['glb', 'usdz']);
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const result = await provider.execute({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'A chair', format: 'usdz' },
      });
      expect(result.metadata.format).toBe('usdz');
    });

    it('should fall back to glb when requested format is not in model_urls (ply not produced by Meshy)', async () => {
      mockSuccessfulSequence(fetchSpy, ['glb']); // no ply
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const result = await provider.execute({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'A chair', format: 'ply' },
      });
      expect(result.metadata.format).toBe('glb');
      expect(result.metadata.requestedFormat).toBe('ply');
    });

    it('should accept sourceArtifactId for image-to-3d input', async () => {
      mockSuccessfulSequence(fetchSpy, ['glb']);
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const result = await provider.execute({
        operation: 'mesh.generate',
        config: {},
        params: { prompt: 'Recreate this in 3D', sourceArtifactId: 'image-123' },
      });
      expect(result.data).toBeDefined();
      expect(result.mimeType).toBe('model/gltf-binary');
      expect(result.metadata.sourceArtifactId).toBe('image-123');
      expect(result.costUsd).toBe(0.2);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        'https://api.meshy.ai/openapi/v2/image-to-3d',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(JSON.parse(fetchSpy.mock.calls[0]?.[1]?.body as string)).toEqual({
        image_url: 'image-123',
        ai_model: 'latest',
        should_texture: false,
      });
    });

    it('should generate a textured image in one v2 task', async () => {
      const imageUrl = 'https://example.com/reference.jpg';
      fetchSpy
        .mockResolvedValueOnce(Response.json({ id: 'image-task', status: 'PENDING' }))
        .mockResolvedValueOnce(
          Response.json({
            id: 'image-task',
            status: 'SUCCEEDED',
            output: { model_urls: { usdz: 'https://meshy.example/image.usdz' } },
          }),
        )
        .mockResolvedValueOnce(new Response('model output'));
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const result = await provider.execute({
        operation: 'mesh.generate',
        config: {},
        params: {
          sourceArtifactId: imageUrl,
          prompt: 'Not sent to Meshy for an image',
          model: 'meshy-7.1',
          format: 'usdz',
          polyBudget: 50000,
          texture: { enabled: true },
        },
      });

      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(JSON.parse(fetchSpy.mock.calls[0]?.[1]?.body as string)).toEqual({
        image_url: imageUrl,
        ai_model: 'meshy-7.1',
        should_texture: true,
        texture_model: 'meshy-7',
        enable_pbr: false,
        target_formats: ['usdz', 'glb'],
        target_polycount: 50000,
      });
      expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
        'https://api.meshy.ai/openapi/v2/image-to-3d',
        'https://api.meshy.ai/openapi/v2/tasks/image-task',
        'https://meshy.example/image.usdz',
      ]);
      expect(result.costUsd).toBe(0.3);
      expect(result.metadata).toMatchObject({
        taskId: 'image-task',
        hasTextures: true,
        format: 'usdz',
      });
    });
  });

  describe('config handling', () => {
    it('should accept apiKey and baseUrl from config', async () => {
      fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
      const provider = new MeshyProvider({
        apiKey: 'custom-key',
        baseUrl: 'https://custom.meshy.ai',
      });
      const health = await provider.healthCheck();
      expect(health.healthy).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('custom.meshy.ai'),
        expect.any(Object),
      );
    });
  });

  describe('error handling', () => {
    it('should reject a missing prompt and image before creating a task', async () => {
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      await expect(
        provider.execute({ operation: 'mesh.generate', config: {}, params: {} }),
      ).rejects.toThrow('Meshy text-to-3D requires a prompt');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('should throw when apiKey is not configured', async () => {
      const provider = new MeshyProvider({});
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test' },
        }),
      ).rejects.toThrow('MESHY_API_KEY not configured');
    });

    it('should throw when Meshy create fails', async () => {
      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'bad request' }), { status: 400 }),
      );
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test' },
        }),
      ).rejects.toThrow('Meshy create failed: 400');
    });

    it('should throw when Meshy returns no task id', async () => {
      fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test' },
        }),
      ).rejects.toThrow('no task id');
    });

    it('should throw when Meshy poll fails', async () => {
      fetchSpy
        .mockResolvedValueOnce(new Response(JSON.stringify({ result: 'task-1' }), { status: 200 }))
        .mockResolvedValueOnce(new Response(null, { status: 500 }));
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test' },
        }),
      ).rejects.toThrow('Meshy poll failed: 500');
    });

    it('should throw when task fails', async () => {
      fetchSpy
        .mockResolvedValueOnce(new Response(JSON.stringify({ result: 'task-1' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'task-1',
              status: 'FAILED',
              task_error: { message: 'content policy violation' },
            }),
            { status: 200 },
          ),
        );
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test' },
        }),
      ).rejects.toThrow('content policy violation');
    });

    it('should throw when no model URL available', async () => {
      fetchSpy
        .mockResolvedValueOnce(new Response(JSON.stringify({ result: 'task-1' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'task-1',
              status: 'SUCCEEDED',
              model_urls: {},
            }),
            { status: 200 },
          ),
        );
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test' },
        }),
      ).rejects.toThrow('no model URL');
    });

    it('should throw when model download fails', async () => {
      fetchSpy
        .mockResolvedValueOnce(new Response(JSON.stringify({ result: 'task-1' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'task-1',
              status: 'SUCCEEDED',
              model_urls: { glb: 'https://example.com/m.glb' },
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(null, { status: 404 }));
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test' },
        }),
      ).rejects.toThrow('Failed to download mesh');
    });

    it('should refine a completed text preview and download only the refined model', async () => {
      fetchSpy
        .mockResolvedValueOnce(Response.json({ result: 'preview-task' }))
        .mockResolvedValueOnce(
          Response.json({
            id: 'preview-task',
            status: 'SUCCEEDED',
            output: { model_urls: { glb: 'https://meshy.example/preview.glb' } },
          }),
        )
        .mockResolvedValueOnce(Response.json({ id: 'refine-task' }))
        .mockResolvedValueOnce(
          Response.json({
            id: 'refine-task',
            status: 'SUCCEEDED',
            output: { model_urls: { glb: 'https://meshy.example/refine.glb' } },
          }),
        )
        .mockResolvedValueOnce(
          new Response(Buffer.from([0x67, 0x6c, 0x54, 0x46]), { status: 200 }),
        );
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      const result = await provider.execute({
        operation: 'mesh.generate',
        config: {},
        params: {
          prompt: 'test',
          model: 'meshy-7.1',
          polyBudget: 50000,
          texture: { enabled: true, pbr: false, resolution: 2048 },
        },
      });
      expect(result.data).toBeDefined();
      expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
        'https://api.meshy.ai/openapi/v2/text-to-3d',
        'https://api.meshy.ai/openapi/v2/tasks/preview-task',
        'https://api.meshy.ai/openapi/v2/text-to-3d',
        'https://api.meshy.ai/openapi/v2/tasks/refine-task',
        'https://meshy.example/refine.glb',
      ]);
      expect(JSON.parse(fetchSpy.mock.calls[0]?.[1]?.body as string)).toEqual({
        mode: 'preview',
        prompt: 'test',
        ai_model: 'meshy-7.1',
        target_polycount: 50000,
      });
      expect(JSON.parse(fetchSpy.mock.calls[2]?.[1]?.body as string)).toEqual({
        mode: 'refine',
        preview_task_id: 'preview-task',
        ai_model: 'latest',
        enable_pbr: false,
      });
      expect(result.metadata).toMatchObject({
        taskId: 'refine-task',
        previewTaskId: 'preview-task',
        hasTextures: true,
      });
      expect(result.costUsd).toBe(0.3);
    });

    it('should not create a refine if the preview failed', async () => {
      fetchSpy
        .mockResolvedValueOnce(Response.json({ result: 'preview-task' }))
        .mockResolvedValueOnce(
          Response.json({ status: 'FAILED', task_error: { message: 'Preview failed' } }),
        );
      const provider = new MeshyProvider({ apiKey: 'test-key', pollIntervalMs: 1 });
      await expect(
        provider.execute({
          operation: 'mesh.generate',
          config: {},
          params: { prompt: 'test', texture: { enabled: true } },
        }),
      ).rejects.toThrow('Preview failed');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('health check returns unhealthy on network error', async () => {
      fetchSpy.mockRejectedValueOnce(new Error('Network timeout'));
      const provider = new MeshyProvider({ apiKey: 'test-key' });
      const health = await provider.healthCheck();
      expect(health.healthy).toBe(false);
      expect(health.error).toBe('Network timeout');
    });
  });
});

describe('index exports', () => {
  it('should export all expected symbols', async () => {
    const mod = await import('./index.js');
    const keys = Object.keys(mod);
    expect(keys.length).toBeGreaterThan(0);
  });
});

describe('F21 §0.6 capability flags + F2 cacheConfig', () => {
  it('declares supportsStreaming + supportsWebhooks per §0.6', () => {
    const p = new MeshyProvider({ apiKey: 'k' });
    expect(p.supportsStreaming?.has('mesh.generate')).toBe(true);
    expect(p.supportsWebhooks).toBe(true);
  });

  it('declares F2 cacheConfig with prompt and format in deterministicParams', () => {
    expect(MeshyProvider.cacheConfig.deterministicParams).toContain('prompt');
    expect(MeshyProvider.cacheConfig.deterministicParams).toContain('format');
    expect(MeshyProvider.cacheConfig.nonDeterministicParams).toContain('webhook_url');
  });

  it('normalize() drops webhook_url and trims strings', () => {
    const out = MeshyProvider.cacheConfig.normalize({
      prompt: '  a  prompt  ',
      format: 'glb',
      webhook_url: 'https://example.com/cb',
    });
    expect(out.prompt).toBe('a prompt');
    expect(out.format).toBe('glb');
    expect('webhook_url' in out).toBe(false);
  });
});
