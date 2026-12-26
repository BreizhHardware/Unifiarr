export interface Session {
  setupRequired: boolean;
  user: { name: string; method: string } | null;
  // Whether single sign-on is configured.
  oidc?: boolean;
  // The account of the demonstration mode.
  demo?: { username: string; password: string } | null;
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    // What the server, or an instance through it, explained.
    readonly body?: unknown,
  ) {
    super(code);
  }
}

// Calls the Unifiarr server. A body makes it a POST unless told otherwise.
export async function request<T>(path: string, body?: object, method?: string): Promise<T> {
  const response = await fetch(
    `/api/${path}`,
    body || method
      ? {
          method: method ?? 'POST',
          ...(body && {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
        }
      : undefined,
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(error.error ?? 'internal', error);
  }
  // Sonarr and Radarr answer some writes, deletions among them, with nothing.
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
