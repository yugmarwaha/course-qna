// The backend sends `message` for its own errors and a `detail` list for request validation.
function errorMessage(err: unknown, status: number): string {
  const body = err as { message?: string; detail?: { loc?: unknown[]; msg?: string }[] };
  if (body.message) return body.message;
  if (Array.isArray(body.detail) && body.detail.length > 0) {
    return body.detail
      .map((d) => `${(d.loc ?? []).filter((p) => p !== 'body').join('.')}: ${d.msg ?? 'invalid'}`)
      .join('; ');
  }
  return `The server returned an error (${status}).`;
}

export type Api = ReturnType<typeof createApi>;

/**
 * The API client of one app.
 *
 * `surface` names the app on every request. For `student`, the backend treats the caller as a
 * student whatever their real role is (backend/app/common/dependencies.py). `staff` grants nothing.
 */
export function createApi(surface?: 'student' | 'staff') {
  async function request<T>(path: string, opts: RequestInit = {}): Promise<T> {
    const token = localStorage.getItem('token');
    const headers = new Headers(opts.headers);
    if (surface) headers.set('X-App-Surface', surface);
    if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
    // The browser sets the multipart header itself, because it needs the boundary.
    if (typeof opts.body === 'string') headers.set('Content-Type', 'application/json');

    const res = await fetch(`/api${path}`, { ...opts, headers });
    if (!res.ok) {
      if (res.status === 401 && token && !path.startsWith('/auth/')) {
        localStorage.removeItem('token');
        window.location.assign(`${import.meta.env.BASE_URL}login`);
      }
      throw new Error(errorMessage(await res.json().catch(() => ({})), res.status));
    }
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  const withBody = (method: string) => <T>(path: string, body?: unknown) =>
    request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

  return {
    get: <T>(path: string) => request<T>(path),
    post: withBody('POST'),
    put: withBody('PUT'),
    patch: withBody('PATCH'),
    delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
    upload: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', body: form }),
    /** Trade the short-lived token of the netid login for a session token. */
    exchange: (tempToken: string) =>
      request<{ access_token: string }>('/auth/exchange-temp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tempToken}` },
      }),
  };
}
