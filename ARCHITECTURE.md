# Architecture — media-pipeline-mcp

## System Overview

media-pipeline-mcp is an MCP server that provides chainable media processing pipelines with quality gates. It consists of three main packages:

```
┌─────────────────────────────────────────────────────────────────┐
│                        MCP Server                                │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │
│  │   Provider  │  │    Cost     │  │   Tool Handlers         │  │
│  │  Registry   │  │   Tracker   │  │  (pipeline, artifact,   │  │
│  │             │  │             │  │   provider, cost)       │  │
│  └──────┬──────┘  └─────────────┘  └─────────────────────────┘  │
│         │                                                         │
│         ▼                                                         │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                   Pipeline Executor                          ││
│  │  ┌───────────┐    ┌──────────────┐    ┌──────────────────┐  ││
│  │  │   Step    │───▶│ Quality Gate │───▶│ Artifact Registry│  ││
│  │  │ Executor  │    │  Evaluators  │    │                  │  ││
│  │  └───────────┘    └──────────────┘    └──────────────────┘  ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Storage Layer                               │
│  ┌───────────┐    ┌───────────┐    ┌───────────┐               │
│  │   Local   │    │    S3     │    │    GCS    │               │
│  │ Filesystem│    │           │    │           │               │
│  └───────────┘    └───────────┘    └───────────┘               │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                        Providers                                 │
│  ┌───────────┐    ┌───────────┐    ┌───────────┐    ┌────────┐ │
│  │   Mock    │    │  OpenAI   │    │ Stability │    │Replicate││
│  │ (testing) │    │           │    │    AI     │    │         ││
│  └───────────┘    └───────────┘    └───────────┘    └────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

## Package Structure

### `@reaatech/media-pipeline-mcp`

The core pipeline engine with:

- **Types**: Zod-validated schemas for Pipeline, Step, Artifact, QualityGate
- **PipelineExecutor**: Sequential step execution with artifact passing
- **QualityGates**: Threshold, dimension-check, LLM-judge evaluators
- **ArtifactRegistry**: In-memory artifact tracking during execution
- **PipelineValidator**: Validates pipeline definitions before execution
- **MockProvider**: For testing without real API calls

### `@reaatech/media-pipeline-mcp-storage`

Storage abstraction with adapters:

- **LocalStorage**: Filesystem storage with TTL cleanup
- **S3Storage**: AWS S3 with presigned URLs
- **GCSStorage**: Google Cloud Storage with signed URLs

### `@reaatech/media-pipeline-mcp-server`

MCP server implementation:

- **MCPServer**: Main server with tool handlers
- **ProviderRegistry**: Provider registration and health checks
- **CostTracker**: Per-call cost recording and aggregation
- **Config**: Zod-validated configuration with env var support

## Data Flow

1. **Pipeline Definition**: Client sends a pipeline definition via MCP tool call
2. **Validation**: PipelineValidator checks step graph, references, and provider availability
3. **Execution**: PipelineExecutor runs steps sequentially:
   - Resolve inputs (literal values or `{{step.output}}` references)
   - Find provider for operation
   - Execute via provider
   - Register artifact
   - Evaluate quality gate (if configured)
   - Handle retry/fail/warn based on gate result
4. **Storage**: Artifacts stored via storage layer
5. **Response**: Return pipeline status, artifacts, cost, and duration

## Quality Gates

Quality gates run between steps to validate output:

| Type              | Description                                 | Use Case                        |
| ----------------- | ------------------------------------------- | ------------------------------- |
| `threshold`       | Numeric checks on metadata fields           | Min dimensions, max file size   |
| `dimension-check` | Verify output dimensions match expectations | Ensure 1024x1024 output         |
| `llm-judge`       | LLM evaluates output quality                | Check image relevance to prompt |
| `custom`          | User-provided function                      | Programmatic validation         |

Actions: `fail` (halt), `retry` (re-execute up to maxRetries), `warn` (log and continue)

## Provider Interface

```typescript
interface Provider {
  readonly name: string;
  readonly supportedOperations: string[];
  execute(
    operation: string,
    inputs: Record<string, unknown>,
    config: Record<string, unknown>,
  ): Promise<{
    artifact: Omit<Artifact, 'id' | 'createdAt'>;
    cost_usd?: number;
    duration_ms?: number;
  }>;
  healthCheck(): Promise<boolean>;
}
```

Providers self-register their supported operations. The executor routes operations to the registered provider.

## Configuration

Configuration is loaded from environment variables:

| Variable                  | Default                                      | Description                                                             |
| ------------------------- | -------------------------------------------- | ----------------------------------------------------------------------- |
| `PORT`                    | 8080                                         | HTTP listen port                                                        |
| `HOST`                    | 127.0.0.1                                    | Listen address; only loopback permits unauthenticated MCP               |
| `MCP_ALLOWED_HOSTS`       | `HOST:PORT` (`127.0.0.1:8080` by default)    | Exact comma-separated `Host` values; required for wildcard binds        |
| `MCP_ALLOWED_ORIGINS`     | `http://` origins derived from allowed hosts | Exact comma-separated browser origins                                   |
| `AUTH_ENABLED`            | false                                        | Must be true for non-loopback binds                                     |
| `JWT_SECRET` / `API_KEYS` | —                                            | Operator-supplied auth credential; one is required when auth is enabled |
| `LOG_LEVEL`               | info                                         | Log level (error/warn/info/debug)                                       |
| `STORAGE_TYPE`            | local                                        | Storage backend (local/s3/gcs)                                          |
| `STORAGE_PATH`            | ./artifacts                                  | Local storage path                                                      |
| `STORAGE_TTL`             | —                                            | TTL in seconds for local storage                                        |
| `S3_BUCKET`               | media-artifacts                              | S3 bucket name                                                          |
| `S3_REGION`               | us-east-1                                    | S3 region                                                               |
| `GCS_BUCKET`              | media-artifacts                              | GCS bucket name                                                         |

The minimum runtime is Node.js 22.18. CI tests Node.js 22.18, 24, and 26; release artifacts and the Docker image run Node.js 26.

## Security

- **Startup exposure guard**: Unauthenticated MCP is limited to loopback listeners. Non-loopback listeners require `AUTH_ENABLED=true` and a valid `JWT_SECRET` (at least 32 characters) or non-empty `API_KEYS`; wildcard listeners (`0.0.0.0` and `::`) also require `MCP_ALLOWED_HOSTS`.
- **Exact Host validation**: The complete `Host` header must match an allowlist entry. The default is the configured `HOST:PORT`: `127.0.0.1:8080` with default settings, `localhost:<PORT>` for `HOST=localhost`, or `[::1]:<PORT>` for `HOST=::1`.
- **Origin validation**: Allowed hosts produce corresponding default `http://` origins. Setting `MCP_ALLOWED_ORIGINS` replaces that list. CLI requests without `Origin` are accepted; browser origins must exactly match an allowed origin, including scheme, hostname, and port.
- **Health checks**: `/health` remains public for container and load-balancer checks; MCP and webhook routes retain Host and Origin validation.
- **Authorization**: Per-tool permissions are enforced only for authenticated requests.
- API keys via environment variables only (never hardcoded)
- Input validation with Zod schemas
- Non-root container user
- Structured logging (no binary data in logs)

## Observability

- Structured JSON logging
- Pipeline events emitted during execution
- Cost tracking per operation/provider/pipeline
- Provider health checks on startup
