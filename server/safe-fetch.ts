/**
 * `fetch` for requests that carry credentials. Redirects are followed only within the origin of
 * the first request, so a key is never sent to a host the user did not configure.
 */

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

export class CrossOriginRedirectError extends Error {
  constructor(
    readonly from: string,
    readonly to: string,
  ) {
    super(`redirect from ${from} to ${to}`);
    this.name = "CrossOriginRedirectError";
  }
}

export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export async function fetchSameOrigin(url: string, init: RequestInit = {}): Promise<Response> {
  const origin = originOf(url);
  let current = url;
  let request: RequestInit = { ...init, redirect: "manual" };
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(current, request);
    const location = response.headers.get("location");
    if (!REDIRECT_STATUSES.has(response.status) || !location) return response;
    const next = new URL(location, current).toString();
    await response.body?.cancel().catch(() => undefined);
    if (originOf(next) !== origin) throw new CrossOriginRedirectError(origin ?? current, originOf(next) ?? next);
    // 303, and 301/302 after a POST, continue as GET without a body, as browsers do.
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && request.method && request.method !== "GET")) {
      const { body: _body, ...rest } = request;
      request = { ...rest, method: "GET" };
    }
    current = next;
  }
  throw new Error(`too many redirects from ${url}`);
}
