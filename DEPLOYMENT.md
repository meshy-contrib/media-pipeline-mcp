# Deployment Guide

## Prerequisites

- Node.js 22.18 or newer (CI tests 22.18, 24, and 26; release artifacts and Docker use Node.js 26)
- pnpm 12.29
- Provider credentials for desired backends (OpenAI, Anthropic, Replicate, Google, etc.)

## Quick Start

```bash
# Install dependencies
pnpm install

# Build
pnpm build

# Run
pnpm --filter=@reaatech/media-pipeline-mcp-server start
```

## Environment Variables

### Server Configuration

| Variable              | Required    | Default                                      | Description                                                                     |
| --------------------- | ----------- | -------------------------------------------- | ------------------------------------------------------------------------------- |
| `PORT`                | No          | `8080`                                       | Server port                                                                     |
| `HOST`                | No          | `127.0.0.1`                                  | Listen address; unauthenticated MCP is allowed only on loopback                 |
| `MCP_ALLOWED_HOSTS`   | Conditional | `HOST:PORT` (`127.0.0.1:8080` by default)    | Comma-separated exact `Host` header values; required for `HOST=0.0.0.0` or `::` |
| `MCP_ALLOWED_ORIGINS` | No          | `http://` origins derived from allowed hosts | Comma-separated exact browser origins (scheme, host, and port)                  |
| `LOG_LEVEL`           | No          | `info`                                       | Log level (error/warn/info/debug)                                               |

### Storage

| Variable             | Required    | Default       | Description                             |
| -------------------- | ----------- | ------------- | --------------------------------------- |
| `STORAGE_TYPE`       | No          | `local`       | Storage backend (local/s3/gcs)          |
| `STORAGE_PATH`       | No          | `./artifacts` | Local storage path                      |
| `STORAGE_TTL`        | No          | -             | TTL in seconds for local storage        |
| `STORAGE_SERVE_HTTP` | No          | `false`       | Serve artifacts via HTTP                |
| `S3_BUCKET`          | Conditional | -             | S3 bucket name (when STORAGE_TYPE=s3)   |
| `S3_REGION`          | No          | `us-east-1`   | S3 region                               |
| `S3_PREFIX`          | No          | `artifacts/`  | S3 key prefix                           |
| `GCS_BUCKET`         | Conditional | -             | GCS bucket name (when STORAGE_TYPE=gcs) |
| `GCS_PREFIX`         | No          | `artifacts/`  | GCS key prefix                          |

### Authentication

| Variable       | Required    | Default | Description                                                                                  |
| -------------- | ----------- | ------- | -------------------------------------------------------------------------------------------- |
| `AUTH_ENABLED` | No          | `false` | Enable JWT/API key authentication; required for non-loopback binds                           |
| `JWT_SECRET`   | Conditional | -       | Operator-generated JWT signing secret, at least 32 characters                                |
| `API_KEYS`     | Conditional | -       | Comma-separated operator-supplied API keys; alternative to `JWT_SECRET` when auth is enabled |

### Rate Limiting

| Variable             | Required | Default | Description                     |
| -------------------- | -------- | ------- | ------------------------------- |
| `RATE_LIMIT_ENABLED` | No       | `true`  | Enable rate limiting            |
| `RATE_LIMIT_RPM`     | No       | `60`    | Requests per minute per client  |
| `RATE_LIMIT_BURST`   | No       | `10`    | Burst size                      |
| `EXPENSIVE_OPS_RPM`  | No       | `10`    | Expensive operations per minute |

### Budget

| Variable                    | Required | Default | Description                      |
| --------------------------- | -------- | ------- | -------------------------------- |
| `BUDGET_DAILY_LIMIT`        | No       | -       | Daily cost budget in USD         |
| `BUDGET_MONTHLY_LIMIT`      | No       | -       | Monthly cost budget in USD       |
| `BUDGET_PER_PIPELINE_LIMIT` | No       | -       | Per-pipeline budget limit in USD |
| `BUDGET_ALERT_THRESHOLD`    | No       | `0.9`   | Alert threshold (0-1)            |

### Provider Credentials

| Variable                          | Required    | Description                                             |
| --------------------------------- | ----------- | ------------------------------------------------------- |
| `OPENAI_API_KEY`                  | Conditional | OpenAI API key                                          |
| `ANTHROPIC_API_KEY`               | Conditional | Anthropic API key                                       |
| `STABILITY_API_KEY`               | Conditional | Stability AI API key                                    |
| `REPLICATE_API_KEY`               | Conditional | Replicate API key                                       |
| `ELEVENLABS_API_KEY`              | Conditional | ElevenLabs API key                                      |
| `DEEPGRAM_API_KEY`                | Conditional | Deepgram API key                                        |
| `FAL_API_KEY`                     | Conditional | Fal API key                                             |
| `GOOGLE_PROJECT_ID`               | Conditional | Google Cloud project ID for Google provider             |
| `GOOGLE_LOCATION`                 | No          | Google Cloud location for Document AI / Vertex AI       |
| `GOOGLE_DOCUMENT_AI_PROCESSOR_ID` | No          | Document AI processor ID for OCR/table/field extraction |
| `GOOGLE_GEMINI_MODEL`             | No          | Gemini model name for `image.describe`                  |
| `GOOGLE_KEY_FILE`                 | No          | Service account JSON path for Google SDK authentication |
| `GOOGLE_APPLICATION_CREDENTIALS`  | No          | Standard Google credentials env var, used as fallback   |

## Authentication

The server supports JWT-based authentication and API key validation. Configure via environment variables or pass headers through an API gateway.

Unauthenticated MCP is allowed only when `HOST` is a loopback address. Every non-loopback deployment requires `AUTH_ENABLED=true` and either a valid operator-generated `JWT_SECRET` (at least 32 characters) or a non-empty operator-supplied `API_KEYS` list. `HOST=0.0.0.0` and `HOST=::` additionally require `MCP_ALLOWED_HOSTS`; the server rejects an unsafe configuration at startup.

### Network Exposure and Request Validation

`MCP_ALLOWED_HOSTS` contains comma-separated, exact `Host` header values. The default is the configured `HOST:PORT`: `127.0.0.1:8080` with the default settings, `localhost:<PORT>` for `HOST=localhost`, or `[::1]:<PORT>` for `HOST=::1`. List every complete public `Host` value clients send, including values forwarded by a reverse proxy.

`MCP_ALLOWED_ORIGINS` contains comma-separated, exact browser origins including scheme, hostname, and port. By default, each allowed host produces a corresponding `http://` origin; setting this variable replaces that list. CLI requests without an `Origin` header are allowed; browser origins must be allowlisted.

The public `/health` endpoint remains available for container and load-balancer health checks. Host and Origin validation protects MCP and webhook routes.

Unsigned provider callbacks are allowed only for loopback development. Non-loopback deployments with `FEATURE_WEBHOOKS=true` must configure at least one of `REPLICATE_WEBHOOK_SECRET`, `FAL_WEBHOOK_SECRET`, or `DEEPGRAM_WEBHOOK_SECRET` before startup. Each provider route requires its own signature secret; missing provider configuration returns 503 and never resumes a pipeline.

Example public deployment through a TLS proxy (set the secrets in the operator environment first):

```bash
HOST=0.0.0.0
AUTH_ENABLED=true
JWT_SECRET=${JWT_SECRET}
# API_KEYS=${API_KEYS}  # Alternative to JWT_SECRET
MCP_ALLOWED_HOSTS=mcp.example.com
MCP_ALLOWED_ORIGINS=https://app.example.com
```

### Using Authentication

Include credentials in request headers:

```bash
# JWT Token
curl -H "Authorization: Bearer <jwt_token>" http://127.0.0.1:8080/...

# API Key
curl -H "X-API-Key: <api_key>" http://127.0.0.1:8080/...
```

### API Gateway (Recommended for Production)

For production deployments, an API gateway is still recommended for centralized auth, IP filtering, and edge rate limiting:

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   AI Client     │────▶│  API Gateway    │────▶│  MCP Server     │
│  (Claude, etc)  │     │  (Auth + Rate)  │     │                 │
└─────────────────┘     └─────────────────┘     └─────────────────┘
```

Configure your gateway to forward the original auth headers or pass user context:

```bash
# Headers forwarded to MCP server
X-User-Id: user-123
X-User-Roles: admin,operator
```

## Storage Configuration

### Local Storage (Development)

```bash
STORAGE_TYPE=local
STORAGE_PATH=./artifacts
```

### S3 Storage (Production)

```bash
STORAGE_TYPE=s3
S3_BUCKET=my-media-artifacts
S3_REGION=us-east-1
S3_PREFIX=artifacts/
AWS_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID}
AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY}
```

### GCS Storage (Production)

```bash
STORAGE_TYPE=gcs
GCS_BUCKET=my-media-artifacts
GCS_PREFIX=artifacts/
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

### Google Provider (Document AI / Vertex AI)

```bash
GOOGLE_PROJECT_ID=my-gcp-project
GOOGLE_LOCATION=us-central1
GOOGLE_DOCUMENT_AI_PROCESSOR_ID=processor-id
GOOGLE_GEMINI_MODEL=gemini-1.5-pro
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

## Provider Configuration

Register provider credentials in your configuration:

```typescript
// config.ts
providers: [
  {
    name: 'openai',
    operations: ['image.generate', 'audio.tts'],
    config: { apiKey: process.env.OPENAI_API_KEY },
  },
  {
    name: 'replicate',
    operations: ['image.upscale', 'image.remove_background'],
    config: { apiKey: process.env.REPLICATE_API_KEY },
  },
  {
    name: 'google',
    operations: [
      'document.ocr',
      'document.extract_tables',
      'document.extract_fields',
      'image.describe',
    ],
    config: {
      projectId: process.env.GOOGLE_PROJECT_ID,
      location: process.env.GOOGLE_LOCATION,
      documentAiProcessorId: process.env.GOOGLE_DOCUMENT_AI_PROCESSOR_ID,
      geminiModel: process.env.GOOGLE_GEMINI_MODEL,
      keyFile: process.env.GOOGLE_KEY_FILE ?? process.env.GOOGLE_APPLICATION_CREDENTIALS,
    },
  },
];
```

## Health Checks

Provider health is monitored via MCP tools:

```bash
# Check all providers via MCP tool
# POST to http://127.0.0.1:8080/tools/call with:
{
  "name": "media.providers.list",
  "arguments": {}
}

# Check specific provider via MCP tool
{
  "name": "media.providers.health",
  "arguments": { "provider_id": "openai" }
}
```

Note: Health checks are performed via MCP tool calls, not HTTP REST endpoints.

## Monitoring

### Metrics

The server exposes Prometheus metrics at `/metrics`:

- `media_pipeline_requests_total` - Total requests by operation
- `media_pipeline_request_duration_ms` - Request latency
- `media_pipeline_cost_usd` - Cumulative cost by operation
- `media_pipeline_artifacts_total` - Total artifacts stored

### Logging

Structured JSON logs are written to stdout. Configure your log aggregator:

```json
{
  "timestamp": "2026-04-18T10:30:00Z",
  "level": "info",
  "service": "media-pipeline-mcp",
  "operation": "image.generate",
  "provider": "openai",
  "artifact_id": "artifact-123",
  "cost_usd": 0.04,
  "duration_ms": 2345,
  "request_id": "req-789"
}
```

## Upgrading from 0.3.x to 0.4.0

1. Upgrade the runtime to Node.js 22.18 or newer; Node.js 26 matches the release and Docker runtime.
2. Keep local development on the new `HOST=127.0.0.1` default. No authentication is required on loopback.
3. Before exposing an existing `0.0.0.0`, `::`, or other non-loopback listener, configure `AUTH_ENABLED=true` with `JWT_SECRET` or `API_KEYS`. Wildcard binds also require an explicit `MCP_ALLOWED_HOSTS` list.
4. Update client and proxy configuration so the exact `Host` header is allowlisted. Add browser origins to `MCP_ALLOWED_ORIGINS`; CLI clients without `Origin` need no origin entry.

See [Network Exposure and Request Validation](#network-exposure-and-request-validation) for the configuration example.

## Security Checklist

- [ ] Deploy behind API gateway with authentication
- [ ] Enable server authentication for every non-loopback listener
- [ ] Set exact `MCP_ALLOWED_HOSTS` and required browser `MCP_ALLOWED_ORIGINS` values
- [ ] Use HTTPS in production
- [ ] Set daily/monthly budget limits
- [ ] Rotate API keys regularly
- [ ] Enable audit logging
- [ ] Monitor for unusual activity
- [ ] Keep dependencies updated

## Troubleshooting

### Server won't start

1. Check port is not in use: `lsof -i :8080`
2. Verify storage directory exists and is writable
3. For non-loopback `HOST`, verify `AUTH_ENABLED=true` and a valid `JWT_SECRET` or `API_KEYS`
4. For `HOST=0.0.0.0` or `::`, verify `MCP_ALLOWED_HOSTS` is non-empty
5. Check environment variables are set correctly

### Authentication or request validation not working

1. Verify the API gateway forwards `Authorization` or `X-API-Key`
2. Check that the complete `Host` header exactly matches `MCP_ALLOWED_HOSTS`
3. For browser clients, check that the complete `Origin` exactly matches `MCP_ALLOWED_ORIGINS`
4. Review server logs for auth and request-validation errors

### Cost overages

1. Enable budget limits: `BUDGET_DAILY_LIMIT=100`
2. Check cost tracker via MCP tool:
```json
{
  "name": "media.costs.summary",
  "arguments": {}
}
```

3. Review operation costs in provider documentation

## Support

For issues and security concerns, please contact security@reaatech.com
