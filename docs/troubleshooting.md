# Troubleshooting

## Is the server up?

`GET /api/health` answers `{"status":"ok"}` when it is. If it does not, read the logs:

```bash
docker compose logs unifiarr
```

Set `UNIFIARR_LOG_LEVEL=debug` for more detail.

## The server does not start

The log names every problem of the configuration file: an unknown field, an invalid instance, an API key variable that is empty.

## An instance does not answer

**System status → Details** shows it. Check that the address is the one reachable **from the Unifiarr container** (`localhost` there is the container itself), that it holds the URL base of the application, and that the API key is current. Redirects are not followed.

## No live updates

The application answers but its changes do not show by themselves: a proxy between Unifiarr and the instance, or between the browser and Unifiarr, must let WebSockets through.

## Signing in

- **Sign-in is refused for 15 minutes** after too many failed attempts.
- **Every visitor shares that limit** behind a reverse proxy: set `UNIFIARR_TRUSTED_PROXIES`.
- **Forgotten password:** see [signing in](configuration.md#signing-in) to reset the accounts.

## The cleanup lists nothing

It judges nothing when in doubt: an instance or Jellyfin that cannot be read whole, nothing ever played, a title Jellyfin does not know. See [when in doubt](guide/cleanup.md#when-in-doubt-nothing-is-judged).

## Reporting a problem

Open an [issue](https://github.com/BreizhHardware/Unifiarr/issues) with the version and the log lines around the problem. Remove addresses and names you do not want public. Report security problems as described in [SECURITY.md](https://github.com/BreizhHardware/Unifiarr/blob/develop/SECURITY.md).
