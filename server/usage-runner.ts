import vm from "node:vm";
import type { UsageResult } from "../shared/usage";

/**
 * Runs a CC Switch style balance script. The script only describes the request and parses the
 * response: it runs in a separate V8 context with no `require`, `fetch`, or `process`, and each
 * evaluation is capped by a timeout. The plugin sends the HTTP request itself.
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

function fail(message: string, extra: Partial<UsageRun> = {}): UsageRun {
  return { result: { ok: false, message, checkedAt: new Date().toISOString() }, raw: null, url: null, ...extra };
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

function readRequest(context: vm.Context): ScriptRequest | string {
  let json: string | undefined;
  try {
    json = vm.runInContext(
      "JSON.stringify(__config && __config.request)",
      context,
      { timeout: SCRIPT_TIMEOUT_MS },
    ) as string | undefined;
  } catch (error) {
    return `读取 request 失败：${error instanceof Error ? error.message : String(error)}`;
  }
  if (!json) return "脚本没有返回 request";
  const request = JSON.parse(json) as { url?: unknown; method?: unknown; headers?: unknown; body?: unknown };
  if (typeof request.url !== "string" || !/^https?:\/\//.test(request.url)) {
    return `request.url 必须是 http(s) 地址，当前为：${String(request.url)}`;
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

export async function runUsageScript(code: string, variables: UsageVariables, timeoutSec: number): Promise<UsageRun> {
  if (!code.trim()) return fail("提取器代码为空");
  const context = vm.createContext({});
  try {
    context.__config = vm.runInContext(substitute(code, variables), context, {
      timeout: SCRIPT_TIMEOUT_MS,
      filename: "usage-script.js",
    });
  } catch (error) {
    return fail(`脚本执行出错：${error instanceof Error ? error.message : String(error)}`);
  }
  const hasExtractor = vm.runInContext("typeof (__config && __config.extractor) === 'function'", context, {
    timeout: SCRIPT_TIMEOUT_MS,
  });
  if (!hasExtractor) return fail("脚本没有返回 extractor 函数");
  const request = readRequest(context);
  if (typeof request === "string") return fail(request);

  let status: number;
  let text: string;
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body !== undefined && request.method !== "GET" ? { body: request.body } : {}),
      signal: AbortSignal.timeout(timeoutSec * 1000),
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const message = name === "TimeoutError" || name === "AbortError" ? `请求超时（${timeoutSec} 秒）` : String(error instanceof Error ? error.message : error);
    return fail(`请求失败：${message}`, { url: request.url });
  }
  const raw = text.slice(0, RAW_PREVIEW_CHARS);
  if (status === 401 || status === 403) return fail(`鉴权失败（HTTP ${status}），请检查凭证`, { raw, url: request.url });

  try {
    JSON.parse(text);
  } catch {
    return fail(`HTTP ${status}：响应不是 JSON`, { raw, url: request.url });
  }

  let output: string | undefined;
  try {
    context.__raw = text;
    output = vm.runInContext("JSON.stringify(__config.extractor(JSON.parse(__raw)))", context, {
      timeout: SCRIPT_TIMEOUT_MS,
    }) as string | undefined;
  } catch (error) {
    return fail(`extractor 执行出错：${error instanceof Error ? error.message : String(error)}`, { raw, url: request.url });
  }
  if (!output) return fail("extractor 没有返回结果", { raw, url: request.url });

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
  if (!valid) result.message = typeof extracted.invalidMessage === "string" ? extracted.invalidMessage : "账户无效";
  else if (status >= 400) result.message = `HTTP ${status}`;
  return { result, raw, url: request.url };
}
