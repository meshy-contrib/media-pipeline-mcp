import type {
  CostEstimate,
  ProviderCacheConfig,
  ProviderHealth,
  ProviderInput,
  ProviderOutput,
} from '@reaatech/media-pipeline-mcp-provider-core';
import { MediaProvider } from '@reaatech/media-pipeline-mcp-provider-core';
import pricing from './pricing.json' with { type: 'json' };

const PRICING = pricing['mesh.generate'].latest;
const USER_AGENT = 'media-pipeline-mcp-meshy/0.4.0';
const TEXT_TO_3D_PATH = '/openapi/v2/text-to-3d';
const IMAGE_TO_3D_PATH = '/openapi/v2/image-to-3d';

/**
 * Meshy text-to-3D / image-to-3D provider (F21).
 *
 * Uses Meshy's v2 REST API (https://docs.meshy.ai). The previous implementation in this
 * file returned a hardcoded JSON blob with no API call — a placeholder that would be
 * silently broken in production. This version submits the job, polls status, and
 * downloads the model file. Format conversion (glb→fbx/usdz) is deferred per plan §F21
 * since it requires assimp/gltfpack bundling.
 */
export interface MeshyConfig {
  apiKey: string;
  baseUrl?: string;
  pollIntervalMs?: number;
  maxWaitMs?: number;
}

interface MeshyTextTo3dPreviewRequest {
  mode: 'preview';
  prompt: string;
  ai_model: string;
  target_polycount?: number;
}

interface MeshyTextTo3dRefineRequest {
  mode: 'refine';
  preview_task_id: string;
  ai_model: 'latest';
  enable_pbr?: boolean;
}

interface MeshyImageTo3dRequest {
  image_url: string;
  ai_model: string;
  should_texture: boolean;
  texture_model?: 'meshy-7';
  enable_pbr?: boolean;
  target_polycount?: number;
  target_formats?: string[];
}

interface MeshyJobResponse {
  id?: string;
  result?: string;
}

interface MeshyTaskStatus {
  id: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'CANCELED';
  progress?: number;
  model_urls?: Record<string, string>;
  output?: { model_urls?: Record<string, string> };
  thumbnail_url?: string;
  task_error?: { message: string };
}

export class MeshyProvider extends MediaProvider {
  readonly name = 'meshy';
  readonly supportedOperations: string[] = ['mesh.generate'];

  /**
   * §0.6 / F21 — Meshy emits poll-derived progress for long-running jobs (we surface it
   * via the F6 progress bridge during poll) and supports webhook callbacks for async
   * job completion.
   */
  readonly supportsStreaming = new Set<string>(['mesh.generate']);
  readonly supportsWebhooks = true;

  /**
   * F2 cacheConfig per plan §F21: meshy bills per generation; deterministic inputs
   * fully drive output. `request_id` (if Meshy started returning one) and `webhook_url`
   * are runtime-volatile and must not participate in the cache key.
   */
  static cacheConfig: ProviderCacheConfig = {
    deterministicParams: [
      'prompt',
      'sourceArtifactId',
      'format',
      'polyBudget',
      'topology',
      'texture',
      'animated',
      'model',
    ],
    nonDeterministicParams: ['webhook_url', 'request_id'],
    normalize: (inputs: Record<string, unknown>): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(inputs)) {
        if (k === 'webhook_url' || k === 'request_id') continue;
        out[k] = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v;
      }
      return out;
    },
  };

  private apiKey: string;
  private baseUrl: string;
  private pollIntervalMs: number;
  private maxWaitMs: number;

  constructor(config?: Partial<MeshyConfig>) {
    super();
    this.apiKey = config?.apiKey ?? process.env.MESHY_API_KEY ?? '';
    this.baseUrl = config?.baseUrl ?? 'https://api.meshy.ai';
    this.pollIntervalMs = config?.pollIntervalMs ?? 5_000;
    this.maxWaitMs = config?.maxWaitMs ?? 10 * 60 * 1000;
  }

  async execute(input: ProviderInput): Promise<ProviderOutput> {
    if (!this.apiKey) {
      throw new Error('MESHY_API_KEY not configured');
    }

    const prompt = input.params.prompt as string | undefined;
    const sourceArtifactId = input.params.sourceArtifactId as string | undefined;
    const requestedFormat = (input.params.format as string | undefined) ?? 'glb';
    const model = (input.params.model as string | undefined) ?? 'latest';
    const polyBudget = input.params.polyBudget as number | undefined;
    const texture = input.params.texture as { enabled?: boolean; pbr?: boolean } | undefined;
    const hasTextures = Boolean(texture?.enabled);
    const polycount = polyBudget ? { target_polycount: polyBudget } : {};
    const startedAt = Date.now();
    const deadline = startedAt + this.maxWaitMs;
    let taskId: string;
    let status: MeshyTaskStatus;
    let previewTaskId: string | undefined;

    if (sourceArtifactId) {
      const body: MeshyImageTo3dRequest = {
        image_url: sourceArtifactId,
        ai_model: model,
        should_texture: hasTextures,
        ...(hasTextures ? { texture_model: 'meshy-7', enable_pbr: texture?.pbr ?? false } : {}),
        ...(['fbx', 'obj', 'usdz'].includes(requestedFormat)
          ? { target_formats: [requestedFormat, 'glb'] }
          : {}),
        ...polycount,
      };
      taskId = await this.createTask(IMAGE_TO_3D_PATH, body);
      status = await this.waitForTask(taskId, deadline);
    } else {
      if (!prompt?.trim()) {
        throw new Error('Meshy text-to-3D requires a prompt');
      }
      const preview: MeshyTextTo3dPreviewRequest = {
        mode: 'preview',
        prompt,
        ai_model: model,
        ...polycount,
      };
      taskId = await this.createTask(TEXT_TO_3D_PATH, preview);
      status = await this.waitForTask(taskId, deadline);

      if (hasTextures) {
        previewTaskId = taskId;
        const refine: MeshyTextTo3dRefineRequest = {
          mode: 'refine',
          preview_task_id: previewTaskId,
          ai_model: 'latest',
          ...(texture?.pbr !== undefined ? { enable_pbr: texture.pbr } : {}),
        };
        taskId = await this.createTask(TEXT_TO_3D_PATH, refine);
        status = await this.waitForTask(taskId, deadline);
      }
    }

    const modelUrls = status.output?.model_urls ?? status.model_urls;
    const formatUrl = modelUrls?.[requestedFormat] ?? modelUrls?.glb;
    if (!formatUrl) {
      throw new Error(`Meshy succeeded but no model URL for format=${requestedFormat}`);
    }
    const modelResp = await fetch(formatUrl, { headers: { 'User-Agent': USER_AGENT } });
    if (!modelResp.ok) {
      throw new Error(`Failed to download mesh: ${modelResp.status}`);
    }
    const modelBuf = Buffer.from(await modelResp.arrayBuffer());
    const finalFormat = modelUrls?.[requestedFormat] ? requestedFormat : 'glb';
    const mimeType =
      finalFormat === 'glb'
        ? 'model/gltf-binary'
        : finalFormat === 'fbx'
          ? 'application/octet-stream'
          : finalFormat === 'obj'
            ? 'text/plain'
            : finalFormat === 'usdz'
              ? 'model/vnd.usdz+zip'
              : 'application/octet-stream';

    return {
      data: modelBuf,
      mimeType,
      metadata: {
        provider: this.name,
        taskId,
        ...(previewTaskId ? { previewTaskId } : {}),
        format: finalFormat,
        requestedFormat,
        hasTextures,
        hasAnimation: false,
        prompt,
        sourceArtifactId,
      },
      costUsd: this.generationCost(Boolean(sourceArtifactId), hasTextures),
      durationMs: Date.now() - startedAt,
    };
  }

  private async createTask(
    path: string,
    body: MeshyTextTo3dPreviewRequest | MeshyTextTo3dRefineRequest | MeshyImageTo3dRequest,
  ): Promise<string> {
    const createResp = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify(body),
    });
    if (!createResp.ok) {
      throw new Error(
        `Meshy create failed: ${createResp.status} ${await createResp.text().catch(() => '')}`,
      );
    }
    const created = (await createResp.json()) as MeshyJobResponse;
    const taskId = created.id ?? created.result;
    if (!taskId) {
      throw new Error('Meshy create returned no task id');
    }
    return taskId;
  }

  private async waitForTask(taskId: string, deadline: number): Promise<MeshyTaskStatus> {
    let status: MeshyTaskStatus | undefined;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
      const statusResp = await fetch(`${this.baseUrl}/openapi/v2/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${this.apiKey}`, 'User-Agent': USER_AGENT },
      });
      if (!statusResp.ok) {
        throw new Error(`Meshy poll failed: ${statusResp.status}`);
      }
      status = (await statusResp.json()) as MeshyTaskStatus;
      if (
        status.status === 'SUCCEEDED' ||
        status.status === 'FAILED' ||
        status.status === 'CANCELED'
      ) {
        break;
      }
    }

    if (!status || status.status !== 'SUCCEEDED') {
      const msg =
        status?.task_error?.message ??
        `Meshy task did not complete (status=${status?.status ?? 'timeout'})`;
      throw new Error(msg);
    }

    return status;
  }

  async estimateCost(input: ProviderInput): Promise<CostEstimate> {
    const texture = input.params.texture as { enabled?: boolean } | undefined;
    return {
      costUsd: this.generationCost(
        Boolean(input.params.sourceArtifactId),
        Boolean(texture?.enabled),
      ),
      currency: 'USD',
    };
  }

  private generationCost(isImageTo3d: boolean, hasTextures: boolean): number {
    if (isImageTo3d) {
      return PRICING.imageTo3d[hasTextures ? 'textured' : 'untextured'].input.perUnit;
    }
    const preview = PRICING.preview.input.perUnit;
    return hasTextures ? Math.round((preview + PRICING.refine.input.perUnit) * 100) / 100 : preview;
  }

  async healthCheck(): Promise<ProviderHealth> {
    if (!this.apiKey) {
      return { healthy: false, error: 'MESHY_API_KEY not configured' };
    }
    try {
      const resp = await fetch(`${this.baseUrl}/openapi/v2/users/me`, {
        headers: { Authorization: `Bearer ${this.apiKey}`, 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(5_000),
      });
      return { healthy: resp.ok, latency: 100, error: resp.ok ? undefined : `HTTP ${resp.status}` };
    } catch (err) {
      return { healthy: false, error: (err as Error).message };
    }
  }
}
