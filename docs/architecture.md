# Architecture

```
Browser ── Unifiarr (Go) ──┬── Sonarr   /api/v3 + SignalR
                           ├── Radarr   /api/v3 + SignalR
                           └── Prowlarr /api/v1 + SignalR
```

The Go server proxies and aggregates the upstream APIs and serves the React frontend, embedded in a single binary. API keys stay on the server.

The server keeps one SignalR connection per instance and reconnects with a growing delay, up to 30 seconds. An instance that is down does not affect the others. The API key is sent in the `X-Api-Key` header, never in a URL, and redirects are not followed.

| Path           | Content                             |
| -------------- | ----------------------------------- |
| `apps/web`     | React frontend (Vite+)              |
| `apps/server`  | Go backend                          |
| `apps/web-e2e` | Playwright tests                    |
| `libs`         | Shared code and generated API types |
| `docs`         | This site                           |
