# @reaatech/media-pipeline-mcp-server

## 0.4.0

### Minor Changes

- [#146](https://github.com/reaatech/media-pipeline-mcp/pull/146) [`ae42ec8`](https://github.com/reaatech/media-pipeline-mcp/commit/ae42ec8cdf955466816eec80ef55fa56391b767e) Thanks [@reaatech](https://github.com/reaatech)! - Release 0.4.0 with secure MCP network defaults, authenticated remote exposure, Host/Origin validation, supported Node.js runtimes, current dependencies, and strengthened type safety.

  The server now defaults to `127.0.0.1`. Non-loopback deployments must enable authentication, and wildcard binds require `MCP_ALLOWED_HOSTS`. Browser origins must be explicitly allowed with `MCP_ALLOWED_ORIGINS`.

### Patch Changes

- Updated dependencies [[`06b600b`](https://github.com/reaatech/media-pipeline-mcp/commit/06b600b16c2da5bff198c6b7edacbd5b529b553f), [`ae42ec8`](https://github.com/reaatech/media-pipeline-mcp/commit/ae42ec8cdf955466816eec80ef55fa56391b767e)]:
  - @reaatech/media-pipeline-mcp-provenance@0.4.0
  - @reaatech/media-pipeline-mcp-anthropic@0.4.0
  - @reaatech/media-pipeline-mcp-audio-gen@0.4.0
  - @reaatech/media-pipeline-mcp-comfyui@0.4.0
  - @reaatech/media-pipeline-mcp-core@0.4.0
  - @reaatech/media-pipeline-mcp-cost@0.4.0
  - @reaatech/media-pipeline-mcp-deepgram@0.5.0
  - @reaatech/media-pipeline-mcp-elevenlabs@0.4.0
  - @reaatech/media-pipeline-mcp-fal@0.4.0
  - @reaatech/media-pipeline-mcp-google@0.5.0
  - @reaatech/media-pipeline-mcp-keyvault@0.4.0
  - @reaatech/media-pipeline-mcp-luma@0.4.0
  - @reaatech/media-pipeline-mcp-meshy@0.4.0
  - @reaatech/media-pipeline-mcp-ollama@0.4.0
  - @reaatech/media-pipeline-mcp-openai@0.4.0
  - @reaatech/media-pipeline-mcp-persistence@0.4.0
  - @reaatech/media-pipeline-mcp-pipeline@0.4.0
  - @reaatech/media-pipeline-mcp-provider-core@0.4.0
  - @reaatech/media-pipeline-mcp-replicate@0.5.0
  - @reaatech/media-pipeline-mcp-security@0.4.0
  - @reaatech/media-pipeline-mcp-stability@0.4.0
  - @reaatech/media-pipeline-mcp-storage@0.4.0
  - @reaatech/media-pipeline-mcp-video-gen@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`397859a`](https://github.com/reaatech/media-pipeline-mcp/commit/397859a9a150e565fec21a40dee77a91c539f53d)]:
  - @reaatech/media-pipeline-mcp-deepgram@0.4.0
  - @reaatech/media-pipeline-mcp-google@0.4.0
  - @reaatech/media-pipeline-mcp-replicate@0.4.0
