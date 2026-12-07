import { execCommand } from "@getpaseo/plugin/server";
import { findEndpoint } from "../shared/templates";
import type { TestInput, TestResult, TestStep } from "../shared/types";
import { normalizeBaseUrl } from "./entry";

const REQUEST_TIMEOUT_MS = 30_000;

function describeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "请求超时";
    const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
    if (cause?.code) return `${error.message}（${cause.code}）`;
    return error.message;
  }
  return String(error);
}

async function readErrorBody(response: Response): Promise<string> {
  const text = (await response.text().catch(() => "")).trim();
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    const message = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (message) return message.slice(0, 300);
  } catch {
    // Not JSON.
  }
  return text.slice(0, 300) || response.statusText;
}

function httpFailure(response: Response, body: string): string {
  if (response.status === 401 || response.status === 403) return `鉴权失败（HTTP ${response.status}）：请检查 API Key。${body}`;
  if (response.status === 404) return `接口不存在（HTTP 404）：请检查 Base URL。${body}`;
  return `HTTP ${response.status}：${body}`;
}

async function checkCli(input: TestInput): Promise<TestStep> {
  const title = "本地 CLI";
  const command = input.executable || (input.protocol === "anthropic" ? "claude" : "codex");
  try {
    const { stdout } = await execCommand(command, ["--version"], { timeout: 15_000 });
    return { id: "cli", title, status: "ok", detail: `${command}：${stdout.trim().split("\n")[0]}` };
  } catch (error) {
    return {
      id: "cli",
      title,
      status: "failed",
      detail: `找不到或无法运行 ${command}，请先安装。${describeError(error)}`,
    };
  }
}

function authHeaders(input: TestInput, key: string): Record<string, string> {
  if (input.protocol === "anthropic") {
    // Claude Code sends ANTHROPIC_AUTH_TOKEN as a bearer token; some list endpoints want X-Api-Key.
    return { authorization: `Bearer ${key}`, "x-api-key": key, "anthropic-version": "2023-06-01" };
  }
  return { authorization: `Bearer ${key}` };
}

async function listModels(input: TestInput, key: string): Promise<{ step: TestStep; models: string[] }> {
  const title = "鉴权与模型列表";
  const base = normalizeBaseUrl(input.baseUrl);
  const endpoint = findEndpoint(input.templateId, input.endpointId);
  const url =
    endpoint?.modelsUrl && normalizeBaseUrl(endpoint.baseUrl) === base
      ? endpoint.modelsUrl
      : input.protocol === "anthropic"
        ? `${base}/v1/models`
        : `${base}/models`;
  try {
    const response = await fetch(url, {
      headers: authHeaders(input, key),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const body = await readErrorBody(response);
      const status = response.status === 401 || response.status === 403 ? "failed" : "skipped";
      const detail =
        status === "failed"
          ? httpFailure(response, body)
          : `该服务商不提供模型列表（${httpFailure(response, body)}），请手动添加模型。`;
      return { step: { id: "models", title, status, detail }, models: [] };
    }
    const data = (await response.json()) as { data?: { id?: unknown }[] };
    const models = (data.data ?? [])
      .map((item) => item.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    return {
      step: { id: "models", title, status: "ok", detail: `获取到 ${models.length} 个模型` },
      models,
    };
  } catch (error) {
    return {
      step: { id: "models", title, status: "failed", detail: `无法访问 ${url}：${describeError(error)}` },
      models: [],
    };
  }
}

async function requestAnthropic(base: string, key: string, model: string, input: TestInput): Promise<TestStep> {
  const title = "真实请求（/v1/messages）";
  try {
    const response = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { ...authHeaders(input, key), "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 32,
        messages: [{ role: "user", content: "Reply with exactly: OK" }],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2),
    });
    if (!response.ok) {
      return { id: "request", title, status: "failed", detail: httpFailure(response, await readErrorBody(response)) };
    }
    const data = (await response.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((part) => part.type === "text")?.text?.trim() ?? "";
    return { id: "request", title, status: "ok", detail: `模型 ${model} 回复：${text.slice(0, 80) || "（空）"}` };
  } catch (error) {
    return { id: "request", title, status: "failed", detail: describeError(error) };
  }
}

/** Reads a Responses API event stream until the first text or the end of the response. */
async function readResponsesStream(response: Response): Promise<{ text: string; error: string | null }> {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", error: "响应没有内容" };
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") return { text, error: null };
        let event: { type?: string; delta?: string; error?: { message?: string }; response?: { error?: { message?: string } } };
        try {
          event = JSON.parse(payload);
        } catch {
          continue;
        }
        if (event.type === "response.output_text.delta" && event.delta) text += event.delta;
        if (event.type === "error" || event.type === "response.failed") {
          return { text, error: event.error?.message ?? event.response?.error?.message ?? "服务商返回错误" };
        }
        if (event.type === "response.completed" || text.length >= 16) return { text, error: null };
      }
    }
    return { text, error: null };
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function requestOpenAi(base: string, key: string, model: string, input: TestInput): Promise<TestStep> {
  const title = "真实请求（Responses API）";
  try {
    // Same shape codex sends: streamed, with instructions and structured input.
    const response = await fetch(`${base}/responses`, {
      method: "POST",
      headers: { ...authHeaders(input, key), "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({
        model,
        instructions: "You are a connectivity check. Answer briefly.",
        input: [{ role: "user", content: [{ type: "input_text", text: "Reply with exactly: OK" }] }],
        stream: true,
        store: false,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2),
    });
    if (response.ok) {
      const { text, error } = await readResponsesStream(response);
      if (!error) return { id: "request", title, status: "ok", detail: `模型 ${model} 回复：${text.trim().slice(0, 80) || "（空）"}` };
      return { id: "request", title, status: "failed", detail: error };
    }
    const failure = httpFailure(response, await readErrorBody(response));
    const chatWorks = await chatCompletionsWorks(base, key, model, input);
    return {
      id: "request",
      title,
      status: "failed",
      detail: chatWorks
        ? `该服务商不支持 Responses API，codex 无法使用（Chat Completions 可用）。可以改用 OpenCode 接入。${failure}`
        : failure,
    };
  } catch (error) {
    return { id: "request", title, status: "failed", detail: describeError(error) };
  }
}

async function chatCompletionsWorks(base: string, key: string, model: string, input: TestInput): Promise<boolean> {
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { ...authHeaders(input, key), "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: "user", content: "Reply with exactly: OK" }] }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function runConnectionTest(input: TestInput, key: string | null): Promise<TestResult> {
  if (input.protocol === "acp") {
    return {
      steps: [{ id: "cli", title: "ACP agent", status: "skipped", detail: "ACP agent 不需要测试连接，保存后在 Paseo 中直接使用即可。" }],
      models: [],
    };
  }
  const base = normalizeBaseUrl(input.baseUrl);
  const steps: TestStep[] = [await checkCli(input)];
  if (!/^https?:\/\//.test(base)) {
    steps.push({ id: "models", title: "鉴权与模型列表", status: "failed", detail: "Base URL 必须以 http:// 或 https:// 开头" });
    return { steps, models: [] };
  }
  if (!key) {
    steps.push({ id: "models", title: "鉴权与模型列表", status: "failed", detail: "请先填写 API Key" });
    return { steps, models: [] };
  }
  const listed = await listModels(input, key);
  steps.push(listed.step);
  const model = input.model || listed.models[0] || "";
  if (!model) {
    steps.push({ id: "request", title: "真实请求", status: "skipped", detail: "请先添加一个模型，再测试真实请求。" });
  } else if (listed.step.status === "failed" && /鉴权失败/.test(listed.step.detail)) {
    steps.push({ id: "request", title: "真实请求", status: "skipped", detail: "鉴权未通过，已跳过。" });
  } else {
    steps.push(
      input.protocol === "anthropic"
        ? await requestAnthropic(base, key, model, input)
        : await requestOpenAi(base, key, model, input),
    );
  }
  return { steps, models: listed.models };
}
