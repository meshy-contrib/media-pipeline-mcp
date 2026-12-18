---

"@reaatech/media-pipeline-mcp-anthropic": minor
"@reaatech/media-pipeline-mcp-audio-gen": minor
"@reaatech/media-pipeline-mcp-comfyui": minor
"@reaatech/media-pipeline-mcp-core": minor
"@reaatech/media-pipeline-mcp-cost": minor
"@reaatech/media-pipeline-mcp-deepgram": minor
"@reaatech/media-pipeline-mcp-doc-extraction": minor
"@reaatech/media-pipeline-mcp-elevenlabs": minor
"@reaatech/media-pipeline-mcp-fal": minor
"@reaatech/media-pipeline-mcp-google": minor
"@reaatech/media-pipeline-mcp-image-edit": minor
"@reaatech/media-pipeline-mcp-keyvault": minor
"@reaatech/media-pipeline-mcp-luma": minor
"@reaatech/media-pipeline-mcp-meshy": minor
"@reaatech/media-pipeline-mcp-observability": minor
"@reaatech/media-pipeline-mcp-ollama": minor
"@reaatech/media-pipeline-mcp-openai": minor
"@reaatech/media-pipeline-mcp-persistence": minor
"@reaatech/media-pipeline-mcp-pipeline": minor
"@reaatech/media-pipeline-mcp-provenance": minor
"@reaatech/media-pipeline-mcp-provider-core": minor
"@reaatech/media-pipeline-mcp-replicate": minor
"@reaatech/media-pipeline-mcp-resilience": minor
"@reaatech/media-pipeline-mcp-security": minor
"@reaatech/media-pipeline-mcp-server": minor
"@reaatech/media-pipeline-mcp-stability": minor
"@reaatech/media-pipeline-mcp-storage": minor
"@reaatech/media-pipeline-mcp-video-gen": minor
---

Release 0.4.0 with secure MCP network defaults, authenticated remote exposure, Host/Origin validation, supported Node.js runtimes, current dependencies, and strengthened type safety.

The server now defaults to `127.0.0.1`. Non-loopback deployments must enable authentication, and wildcard binds require `MCP_ALLOWED_HOSTS`. Browser origins must be explicitly allowed with `MCP_ALLOWED_ORIGINS`.
