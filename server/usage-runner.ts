import vm from "node:vm";
import type { Lang } from "../shared/i18n";
import type { UsageResult } from "../shared/usage";
import { message, type MessageKey } from "./messages";
import { CrossOriginRedirectError, fetchSameOrigin, originOf } from "./safe-fetch";

/**
 * Runs a CC Switch style balance script. The script only describes the request and parses the
 * response: it runs in a separate V8 context with no `require`, `fetch`, or `process`, and each
 * evaluation is capped by a timeout. The plugin sends the HTTP request itself, following redirects
 * only within the request's origin.
 *
 * `node:vm` is not a security boundary. Scripts come from the user's own provider settings, which
 * the plugin already trusts the same way it trusts the API keys stored beside them.
 */

export interface UsageVariables {
  baseUrl: string;
  apiKey: string;
  accessToken: string;
  userId: string;
}

export interface UsageRunOptions {
  lang: Lang;
  timeoutSec: number;
  /**
   * When the credentials come from storage, the only origin they may be sent to: the one they
   * were saved for. Null when the user typed them for this run.
   */
  credentialOrigin: string | null;
}

const SCRIPT_TIMEOUT_MS = 1_000;
const RAW_PREVIEW_CHARS = 2_000;

export interface UsageRun {
  result: UsageResult;
  /** The start of the response body, for the test panel. Null when no request was sent. */
  raw: string | null;
  /** The resolved request URL, for the test panel. */
  url: string | null;
}

/** Replaces `{{name}}` with the value escaped for a JavaScript string literal. */
function substitute(code: string, variables: UsageVariables): string {
  return code.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => {
    if (!(name in variables)) return match;
    return JSON.stringify(variables[name as keyof UsageVariables]).slice(1, -1);
  });
}

export function usageFailure(text: string, extra: Partial<UsageRun> = {}): UsageRun {
  return { result: { ok: false, message: text, checkedAt: new Date().toISOString() }, raw: null, url: null, ...extra };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

interface ScriptRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function readRequest(lang: Lang, context: vm.Context): ScriptRequest | string {
  let json: string | undefined;
  try {
    json = vm.runInContext("JSON.stringify(__config && __config.request)", context, { timeout: SCRIPT_TIMEOUT_MS }) as
      | string
      | undefined;
  } catch (error) {
    return message(lang, "usage.readRequest", { error: errorText(error) });
  }
  if (!json) return message(lang, "usage.noRequest");
  const request = JSON.parse(json) as { url?: unknown; method?: unknown; headers?: unknown; body?: unknown };
  if (typeof request.url !== "string" || !/^https?:\/\//.test(request.url)) {
    return message(lang, "usage.badUrl", { url: String(request.url) });
  }
  const headers: Record<string, string> = {};
  if (request.headers && typeof request.headers === "object") {
    for (const [name, value] of Object.entries(request.headers as Record<string, unknown>)) {
      if (value !== undefined && value !== null) headers[name] = String(value);
    }
  }
  return {
    url: request.url,
    method: typeof request.method === "string" ? request.method.toUpperCase() : "GET",
    headers,
    ...(request.body === undefined || request.body === null
      ? {}
      : { body: typeof request.body === "string" ? request.body : JSON.stringify(request.body) }),
  };
}

export async function runUsageScript(code: string, variables: UsageVariables, options: UsageRunOptions): Promise<UsageRun> {
  const { lang, timeoutSec, credentialOrigin } = options;
  const t = (key: MessageKey, params?: Record<string, string | number>) => message(lang, key, params);
  if (!code.trim()) return usageFailure(t("usage.emptyCode"));
  const context = vm.createContext({});
  try {
    context.__config = vm.runInContext(substitute(code, variables), context, {
      timeout: SCRIPT_TIMEOUT_MS,
      filename: "usage-script.js",
    });
  } catch (error) {
    return usageFailure(t("usage.scriptError", { error: errorText(error) }));
  }
  const hasExtractor = vm.runInContext("typeof (__config && __config.extractor) === 'function'", context, {
    timeout: SCRIPT_TIMEOUT_MS,
  });
  if (!hasExtractor) return usageFailure(t("usage.noExtractor"));
  const request = readRequest(lang, context);
  if (typeof request === "string") return usageFailure(request);

  // A stored credential only goes back to the address it was saved for.
  const requested = originOf(request.url);
  if (credentialOrigin && requested !== credentialOrigin) {
    return usageFailure(t("usage.credentialOrigin", { allowed: credentialOrigin, requested: requested ?? request.url }), {
      url: request.url,
    });
  }

  let status: number;
  let text: string;
  try {
    const response = await fetchSameOrigin(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body !== undefined && request.method !== "GET" ? { body: request.body } : {}),
      signal: AbortSignal.timeout(timeoutSec * 1000),
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    if (error instanceof CrossOriginRedirectError) return usageFailure(t("redirect.blocked", { to: error.to }), { url: request.url });
    const name = error instanceof Error ? error.name : "";
    const detail = name === "TimeoutError" || name === "AbortError" ? t("usage.timeout", { seconds: timeoutSec }) : errorText(error);
    return usageFailure(t("usage.requestFailed", { error: detail }), { url: request.url });
  }
  const raw = text.slice(0, RAW_PREVIEW_CHARS);
  if (status === 401 || status === 403) return usageFailure(t("usage.authFailed", { status }), { raw, url: request.url });

  try {
    JSON.parse(text);
  } catch {
    return usageFailure(t("usage.notJson", { status }), { raw, url: request.url });
  }

  let output: string | undefined;
  try {
    context.__raw = text;
    output = vm.runInContext("JSON.stringify(__config.extractor(JSON.parse(__raw)))", context, {
      timeout: SCRIPT_TIMEOUT_MS,
    }) as string | undefined;
  } catch (error) {
    return usageFailure(t("usage.extractorError", { error: errorText(error) }), { raw, url: request.url });
  }
  if (!output) return usageFailure(t("usage.noResult"), { raw, url: request.url });

  const extracted = JSON.parse(output) as Record<string, unknown>;
  const valid = extracted.isValid !== false;
  const result: UsageResult = {
    ok: valid && status < 400,
    checkedAt: new Date().toISOString(),
    ...(typeof extracted.planName === "string" && extracted.planName ? { planName: extracted.planName } : {}),
    ...(finiteNumber(extracted.remaining) !== undefined ? { remaining: finiteNumber(extracted.remaining) } : {}),
    ...(finiteNumber(extracted.used) !== undefined ? { used: finiteNumber(extracted.used) } : {}),
    ...(finiteNumber(extracted.total) !== undefined ? { total: finiteNumber(extracted.total) } : {}),
    ...(typeof extracted.unit === "string" && extracted.unit ? { unit: extracted.unit } : {}),
  };
  if (!valid) result.message = typeof extracted.invalidMessage === "string" ? extracted.invalidMessage : t("usage.invalidAccount");
  else if (status >= 400) result.message = `HTTP ${status}`;
  return { result, raw, url: request.url };
}
