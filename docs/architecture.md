# Architecture

```
Browser ── Unifiarr (Go) ──┬── Sonarr   /api/v3 + SignalR
                           ├── Radarr   /api/v3 + SignalR
                           └── Prowlarr /api/v1 + SignalR
```

The Go server proxies and aggregates the upstream APIs and serves the React frontend, embedded in a single binary. API keys stay on the server.

Today only the skeleton exists: the server serves the frontend and a health route. The upstream connections arrive in phase 1.

| Path           | Content                             |
| -------------- | ----------------------------------- |
| `apps/web`     | React frontend (Vite+)              |
| `apps/server`  | Go backend                          |
| `apps/web-e2e` | Playwright tests                    |
| `libs`         | Shared code and generated API types |
| `docs`         | This site                           |
