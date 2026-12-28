# Architecture

```
Browser ── Unifiarr (Go) ──┬── Sonarr   /api/v3 or /api/v5 + SignalR
MCP client ──┘             ├── Radarr   /api/v3 + SignalR
                           ├── Prowlarr /api/v1 + SignalR
                           ├── Bazarr   (optional)
                           └── Jellyfin (optional, watch history)
```

The Go server proxies and aggregates the upstream APIs and serves the React frontend, embedded in a single binary. API keys stay on the server.

The server keeps one SignalR connection per instance and reconnects with a growing delay, up to 30 seconds. An instance that is down does not affect the others. The API key is sent in the `X-Api-Key` header, never in a URL, and redirects are not followed.

Messages are sent again to the signed in browsers over a WebSocket. For each instance, Unifiarr reads `/api` to choose the API version: Sonarr v5 uses `/api/v5`. That API does not cover everything yet (host settings and notifications, for example, are only in `/api/v3`), so the v3 API is used for what v5 lacks.

| Path           | Content                             |
| -------------- | ----------------------------------- |
| `apps/web`     | React frontend (Vite+)              |
| `apps/server`  | Go backend                          |
| `apps/web-e2e` | Playwright tests                    |
| `libs`         | Shared code and generated API types |
| `docs`         | This site                           |
