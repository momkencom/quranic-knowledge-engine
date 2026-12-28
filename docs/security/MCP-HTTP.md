# MCP HTTP security configuration

The HTTP MCP transport and its OAuth endpoints reject browser requests whose `Origin` is not explicitly trusted. Requests without an `Origin` header remain supported for non-browser MCP clients.

Set `QKE_MCP_ALLOWED_ORIGINS` to a comma-separated list of exact origins (scheme, hostname, and optional port), for example:

```dotenv
QKE_MCP_ALLOWED_ORIGINS=https://chatgpt.com,https://claude.ai
QKE_MCP_MAX_BODY_BYTES=1048576
```

The server always permits its own request origin. Configured entries are normalized to URL origins; malformed entries are ignored. Do not include paths or wildcard origins. Use only the origins required by the MCP clients you actually support.

The standalone HTTP listener caps request bodies at 1 MiB by default. `QKE_MCP_MAX_BODY_BYTES` may be set between 1 KiB and 10 MiB. Requests above the effective limit receive HTTP 413 before JSON parsing. Keep the limit as low as your supported tool-call payloads allow.

These controls complement, but do not replace, authentication, OAuth scope checks, per-tool authorization, confirmation challenges, and rate limiting.
