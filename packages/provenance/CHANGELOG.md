# @reaatech/media-pipeline-mcp-provenance

## 0.4.0

### Minor Changes

- [#146](https://github.com/reaatech/media-pipeline-mcp/pull/146) [`ae42ec8`](https://github.com/reaatech/media-pipeline-mcp/commit/ae42ec8cdf955466816eec80ef55fa56391b767e) Thanks [@reaatech](https://github.com/reaatech)! - Release 0.4.0 with secure MCP network defaults, authenticated remote exposure, Host/Origin validation, supported Node.js runtimes, current dependencies, and strengthened type safety.

  The server now defaults to `127.0.0.1`. Non-loopback deployments must enable authentication, and wildcard binds require `MCP_ALLOWED_HOSTS`. Browser origins must be explicitly allowed with `MCP_ALLOWED_ORIGINS`.

### Patch Changes

- [#98](https://github.com/reaatech/media-pipeline-mcp/pull/98) [`06b600b`](https://github.com/reaatech/media-pipeline-mcp/commit/06b600b16c2da5bff198c6b7edacbd5b529b553f) Thanks [@reaatech](https://github.com/reaatech)! - Fix: CI failing on main: Test (Node 22), Test (Node 20)

  Closes [#97](https://github.com/reaatech/media-pipeline-mcp/issues/97)
- Updated dependencies [[`ae42ec8`](https://github.com/reaatech/media-pipeline-mcp/commit/ae42ec8cdf955466816eec80ef55fa56391b767e)]:
  - @reaatech/media-pipeline-mcp-core@0.4.0
