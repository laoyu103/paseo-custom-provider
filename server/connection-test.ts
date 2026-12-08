import { execCommand } from "@getpaseo/plugin/server";
import type { Lang } from "../shared/i18n";
import { findEndpoint } from "../shared/templates";
import type { TestInput, TestResult, TestStep } from "../shared/types";
import { normalizeBaseUrl } from "./entry";
import { message } from "./messages";
import { CrossOriginRedirectError, fetchSameOrigin } from "./safe-fetch";

const REQUEST_TIMEOUT_MS = 30_000;

function describeError(lang: Lang, error: unknown): string {
  if (error instanceof CrossOriginRedirectError) return message(lang, "redirect.blocked", { to: error.to });
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return message(lang, "test.timeout");
    const cause = (error as Error & { cause?: { code?: string } }).cause;
    if (cause?.code) return `${error.message} (${cause.code})`;
    return error.message;
  }
  return String(error);
}

async function readErrorBody(response: Response): Promise<string> {
  const text = (await response.text().catch(() => "")).trim();
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    const detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (detail) return detail.slice(0, 300);
  } catch {
    // Not JSON.
  }
  return text.slice(0, 300) || response.statusText;
}

function isAuthFailure(status: number): boolean {
  return status === 401 || status === 403;
}

function httpFailure(lang: Lang, response: Response, body: string): string {
  if (isAuthFailure(response.status)) return message(lang, "test.authFailed", { status: response.status, body });
  if (response.status === 404) return message(lang, "test.notFound", { body });
  return message(lang, "test.http", { status: response.status, body });
}

async function checkCli(lang: Lang, input: TestInput): Promise<TestStep> {
  const title = message(lang, "test.cli.title");
  const command = input.executable || (input.protocol === "anthropic" ? "claude" : "codex");
  try {
    const { stdout } = await execCommand(command, ["--version"], { timeout: 15_000 });
    return { id: "cli", title, status: "ok", detail: `${command}: ${stdout.trim().split("\n")[0]}` };
  } catch (error) {
    return { id: "cli", title, status: "failed", detail: message(lang, "test.cli.missing", { command, error: describeError(lang, error) }) };
  }
}

function authHeaders(input: TestInput, key: string): Record<string, string> {
  if (input.protocol === "anthropic") {
    // Claude Code sends ANTHROPIC_AUTH_TOKEN as a bearer token; some list endpoints want X-Api-Key.
    return { authorization: `Bearer ${key}`, "x-api-key": key, "anthropic-version": "2023-06-01" };
  }
  return { authorization: `Bearer ${key}` };
}

async function listModels(lang: Lang, input: TestInput, key: string): Promise<{ step: TestStep; models: string[]; authFailed: boolean }> {
  const title = message(lang, "test.models.title");
  const base = normalizeBaseUrl(input.baseUrl);
  const endpoint = findEndpoint(input.templateId, input.endpointId);
  const url =
    endpoint?.modelsUrl && normalizeBaseUrl(endpoint.baseUrl) === base
      ? endpoint.modelsUrl
      : input.protocol === "anthropic"
        ? `${base}/v1/models`
        : `${base}/models`;
  try {
    const response = await fetchSameOrigin(url, {
      headers: authHeaders(input, key),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const body = await readErrorBody(response);
      const authFailed = isAuthFailure(response.status);
      const detail = authFailed
        ? httpFailure(lang, response, body)
        : message(lang, "test.models.noList", { failure: httpFailure(lang, response, body) });
      return { step: { id: "models", title, status: authFailed ? "failed" : "skipped", detail }, models: [], authFailed };
    }
    const data = (await response.json()) as { data?: { id?: unknown }[] };
    const models = (data.data ?? [])
      .map((item) => item.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    return {
      step: { id: "models", title, status: "ok", detail: message(lang, "test.models.found", { count: models.length }) },
      models,
      authFailed: false,
    };
  } catch (error) {
    return {
      step: { id: "models", title, status: "failed", detail: message(lang, "test.models.unreachable", { url, error: describeError(lang, error) }) },
      models: [],
      authFailed: false,
    };
  }
}

function reply(lang: Lang, model: string, text: string): string {
  return message(lang, "test.request.reply", { model, text: text.trim().slice(0, 80) || message(lang, "test.request.empty") });
}

async function requestAnthropic(lang: Lang, base: string, key: string, model: string, input: TestInput): Promise<TestStep> {
  const title = message(lang, "test.request.messages");
  try {
    const response = await fetchSameOrigin(`${base}/v1/messages`, {
      method: "POST",
      headers: { ...authHeaders(input, key), "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 32, messages: [{ role: "user", content: "Reply with exactly: OK" }] }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2),
    });
    if (!response.ok) {
      return { id: "request", title, status: "failed", detail: httpFailure(lang, response, await readErrorBody(response)) };
    }
    const data = (await response.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((part) => part.type === "text")?.text ?? "";
    return { id: "request", title, status: "ok", detail: reply(lang, model, text) };
  } catch (error) {
    return { id: "request", title, status: "failed", detail: describeError(lang, error) };
  }
}

/** Reads a Responses API event stream until the first text or the end of the response. */
async function readResponsesStream(lang: Lang, response: Response): Promise<{ text: string; error: string | null }> {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", error: message(lang, "test.request.noBody") };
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
          return { text, error: event.error?.message ?? event.response?.error?.message ?? message(lang, "test.request.serviceError") };
        }
        if (event.type === "response.completed" || text.length >= 16) return { text, error: null };
      }
    }
    return { text, error: null };
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function requestOpenAi(lang: Lang, base: string, key: string, model: string, input: TestInput): Promise<TestStep> {
  const title = message(lang, "test.request.responses");
  try {
    // Same shape codex sends: streamed, with instructions and structured input.
    const response = await fetchSameOrigin(`${base}/responses`, {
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
      const { text, error } = await readResponsesStream(lang, response);
      if (!error) return { id: "request", title, status: "ok", detail: reply(lang, model, text) };
      return { id: "request", title, status: "failed", detail: error };
    }
    const failure = httpFailure(lang, response, await readErrorBody(response));
    const chatWorks = await chatCompletionsWorks(base, key, model, input);
    return {
      id: "request",
      title,
      status: "failed",
      detail: chatWorks ? message(lang, "test.request.noResponses", { failure }) : failure,
    };
  } catch (error) {
    return { id: "request", title, status: "failed", detail: describeError(lang, error) };
  }
}

async function chatCompletionsWorks(base: string, key: string, model: string, input: TestInput): Promise<boolean> {
  try {
    const response = await fetchSameOrigin(`${base}/chat/completions`, {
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

/** `blocked` explains why a stored key may not be used for this test, such as a changed origin. */
export async function runConnectionTest(lang: Lang, input: TestInput, key: string | null, blocked?: string): Promise<TestResult> {
  if (input.protocol === "acp") {
    return { steps: [{ id: "cli", title: "ACP agent", status: "skipped", detail: message(lang, "test.acp") }], models: [] };
  }
  const base = normalizeBaseUrl(input.baseUrl);
  const steps: TestStep[] = [await checkCli(lang, input)];
  const modelsTitle = message(lang, "test.models.title");
  if (!/^https?:\/\//.test(base)) {
    steps.push({ id: "models", title: modelsTitle, status: "failed", detail: message(lang, "test.badUrl") });
    return { steps, models: [] };
  }
  if (blocked) {
    steps.push({ id: "models", title: modelsTitle, status: "failed", detail: blocked });
    return { steps, models: [] };
  }
  if (!key) {
    steps.push({ id: "models", title: modelsTitle, status: "failed", detail: message(lang, "test.noKey") });
    return { steps, models: [] };
  }
  const listed = await listModels(lang, input, key);
  steps.push(listed.step);
  const model = input.model || listed.models[0] || "";
  const requestTitle = message(lang, "test.request.title");
  if (!model) {
    steps.push({ id: "request", title: requestTitle, status: "skipped", detail: message(lang, "test.request.noModel") });
  } else if (listed.authFailed) {
    steps.push({ id: "request", title: requestTitle, status: "skipped", detail: message(lang, "test.request.authSkipped") });
  } else {
    steps.push(
      input.protocol === "anthropic"
        ? await requestAnthropic(lang, base, key, model, input)
        : await requestOpenAi(lang, base, key, model, input),
    );
  }
  return { steps, models: listed.models };
}
