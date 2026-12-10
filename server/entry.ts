import type { Lang } from "../shared/i18n";
import { findTemplate } from "../shared/templates";
import { message } from "./messages";
import type { ModelEntry, Protocol, StoredProvider, Thinking } from "../shared/types";
import {
  AuxModelsSchema,
  defaultThinking,
  effectiveContextWindow,
  effectiveMaxOutput,
  StoredProviderSchema,
  THINKING_LEVELS,
} from "../shared/types";

/** A provider entry under `agents.providers` in Paseo's config.json. */
export interface ProviderEntry {
  extends?: string;
  label?: string;
  command?: string[];
  env?: Record<string, string>;
  models?: {
    id: string;
    label: string;
    isDefault?: boolean;
    thinkingOptions?: { id: string; label: string; isDefault?: boolean }[];
  }[];
  disallowedTools?: string[];
  enabled?: boolean;
  [key: string]: unknown;
}

const ANTHROPIC_KEY_VAR = "ANTHROPIC_AUTH_TOKEN";

/** The env variable that carries the API key for a provider. */
export function keyVarFor(protocol: Protocol, id: string): string | null {
  if (protocol === "anthropic") return ANTHROPIC_KEY_VAR;
  if (protocol === "openai") return `PASEO_CP_${id.toUpperCase().replace(/-/g, "_")}_API_KEY`;
  return null;
}

export function readKey(entry: ProviderEntry | undefined, protocol: Protocol, id: string): string | null {
  const variable = keyVarFor(protocol, id);
  if (!variable || !entry?.env) return null;
  const value = entry.env[variable];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function toml(value: string | number): string {
  // Numbers stay bare; TOML basic strings accept JSON string escapes.
  return typeof value === "number" ? String(value) : JSON.stringify(value);
}

function modelList(provider: StoredProvider): ProviderEntry["models"] {
  const thinkingOptions = thinkingOptionsFor(provider);
  // Paseo requires a label on every configured model.
  return provider.models.map((model: ModelEntry) => ({
    id: model.id,
    label: model.label || model.id,
    ...(model.id === provider.defaultModel ? { isDefault: true } : {}),
    ...(thinkingOptions.length > 0 ? { thinkingOptions } : {}),
  }));
}

/** The provider's reasoning levels as Paseo thinking options, weakest first. */
export function thinkingOptionsFor(provider: StoredProvider): { id: string; label: string; isDefault?: boolean }[] {
  if (provider.protocol === "acp") return [];
  const thinking = provider.thinking ?? defaultThinking(provider.protocol);
  const known = THINKING_LEVELS[provider.protocol];
  const selected = new Set(thinking.levels);
  const fallback = thinking.levels.includes(thinking.default) ? thinking.default : thinking.levels[0];
  return known
    .filter((level) => selected.has(level.id))
    .map((level) => ({ id: level.id, label: level.label, ...(level.id === fallback ? { isDefault: true } : {}) }));
}

/** Builds the config.json entry for a managed provider. `key` may be null only for ACP. */
export function buildEntry(provider: StoredProvider, key: string | null): ProviderEntry {
  const template = findTemplate(provider.templateId);
  const main = provider.defaultModel || provider.models[0]?.id || "";
  const aux = (value: string) => value || main;
  const entry: ProviderEntry = { label: provider.label, enabled: provider.enabled };
  if (provider.models.length > 0) entry.models = modelList(provider);
  if (provider.disallowedTools.length > 0) entry.disallowedTools = provider.disallowedTools;

  if (provider.protocol === "anthropic") {
    entry.extends = "claude";
    const env: Record<string, string> = { ...(template?.env ?? {}) };
    env.ANTHROPIC_BASE_URL = normalizeBaseUrl(provider.baseUrl);
    if (key) env[ANTHROPIC_KEY_VAR] = key;
    if (main) {
      env.ANTHROPIC_DEFAULT_OPUS_MODEL = aux(provider.aux.opus);
      env.ANTHROPIC_DEFAULT_SONNET_MODEL = aux(provider.aux.sonnet);
      env.ANTHROPIC_DEFAULT_HAIKU_MODEL = aux(provider.aux.haiku);
      env.CLAUDE_CODE_SUBAGENT_MODEL = aux(provider.aux.subagent);
    }
    const window = effectiveContextWindow(provider.models);
    if (window !== null) env[CLAUDE_WINDOW_VAR] = String(window);
    const output = effectiveMaxOutput(provider.models);
    if (output !== null) env[CLAUDE_OUTPUT_VAR] = String(output);
    entry.env = { ...env, ...provider.extraEnv };
    if (provider.executable) entry.command = [provider.executable];
    return entry;
  }

  if (provider.protocol === "openai") {
    entry.extends = "codex";
    const id = provider.id;
    const keyVar = keyVarFor("openai", id)!;
    const overrides: [string, string | number][] = [
      ["model_provider", id],
      [`model_providers.${id}.name`, provider.label],
      [`model_providers.${id}.base_url`, normalizeBaseUrl(provider.baseUrl)],
      [`model_providers.${id}.env_key`, keyVar],
      [`model_providers.${id}.wire_api`, "responses"],
    ];
    if (main) {
      overrides.push(
        ["agents.default_subagent_model", aux(provider.aux.subagent)],
        ["review_model", aux(provider.aux.review)],
        ["memories.extract_model", aux(provider.aux.memoryExtract)],
        ["memories.consolidation_model", aux(provider.aux.memoryConsolidation)],
      );
    }
    const window = effectiveContextWindow(provider.models);
    if (window !== null) overrides.push(["model_context_window", window]);
    entry.command = [
      provider.executable || "codex",
      ...overrides.flatMap(([path, value]) => ["-c", `${path}=${toml(value)}`]),
    ];
    entry.env = { ...provider.extraEnv, ...(key ? { [keyVar]: key } : {}) };
    return entry;
  }

  entry.extends = "acp";
  entry.command = provider.acpCommand;
  if (Object.keys(provider.extraEnv).length > 0) entry.env = { ...provider.extraEnv };
  return entry;
}

/** Claude Code's auto-compact window, as the vendors' Claude Code guides set it. */
const CLAUDE_WINDOW_VAR = "CLAUDE_CODE_AUTO_COMPACT_WINDOW";
/** Claude Code's output limit per response. codex has no equivalent. */
const CLAUDE_OUTPUT_VAR = "CLAUDE_CODE_MAX_OUTPUT_TOKENS";

/** Applies a provider-wide limit read back from an entry to every model. */
function withLimit<T extends ModelEntry>(models: T[], field: "contextWindow" | "maxOutputTokens", raw: string | undefined): T[] {
  const value = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(value) && value >= 1_000 ? models.map((model) => ({ ...model, [field]: value })) : models;
}

const ANTHROPIC_MANAGED_ENV = new Set([
  CLAUDE_WINDOW_VAR,
  CLAUDE_OUTPUT_VAR,
  "ANTHROPIC_BASE_URL",
  ANTHROPIC_KEY_VAR,
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "CLAUDE_CODE_SUBAGENT_MODEL",
]);

function readOverrides(command: string[]): Map<string, string> {
  const result = new Map<string, string>();
  for (let index = 0; index < command.length - 1; index += 1) {
    if (command[index] !== "-c" && command[index] !== "--config") continue;
    const pair = command[index + 1]!;
    const separator = pair.indexOf("=");
    if (separator <= 0) continue;
    const raw = pair.slice(separator + 1).trim();
    let value = raw;
    if (raw.startsWith('"')) {
      try {
        value = JSON.parse(raw) as string;
      } catch {
        value = raw.slice(1, -1);
      }
    }
    result.set(pair.slice(0, separator).trim(), value);
  }
  return result;
}

/** Thinking levels of the first configured model that has any; undefined means protocol defaults. */
function readThinking(entry: ProviderEntry): Thinking | undefined {
  const options = entry.models?.find((model) => model.thinkingOptions?.length)?.thinkingOptions;
  if (!options) return undefined;
  return {
    levels: options.map((option) => option.id),
    default: options.find((option) => option.isDefault)?.id ?? options[0]!.id,
  };
}

/**
 * Best-effort conversion of a hand-written or imported config entry into a managed provider.
 * Returns the provider and the key found in its env, or null when the entry is not a custom
 * provider this plugin can manage.
 */
export function parseEntry(
  id: string,
  entry: ProviderEntry,
): { provider: StoredProvider; key: string | null } | null {
  const base = {
    id,
    label: entry.label || id,
    enabled: entry.enabled !== false,
    disallowedTools: Array.isArray(entry.disallowedTools) ? entry.disallowedTools : [],
    models: (entry.models ?? []).map((model): ModelEntry => ({
      id: model.id,
      ...(model.label && model.label !== model.id ? { label: model.label } : {}),
    })),
    defaultModel: entry.models?.find((model) => model.isDefault)?.id ?? entry.models?.[0]?.id ?? "",
    aux: AuxModelsSchema.parse({}),
    thinking: readThinking(entry),
  };
  const env = entry.env ?? {};

  if (entry.extends === "claude") {
    const extraEnv: Record<string, string> = {};
    for (const [name, value] of Object.entries(env)) {
      if (!ANTHROPIC_MANAGED_ENV.has(name)) extraEnv[name] = value;
    }
    const pick = (name: string) => {
      const value = env[name] ?? "";
      return value === base.defaultModel ? "" : value;
    };
    const provider = StoredProviderSchema.parse({
      ...base,
      templateId: "custom-anthropic",
      endpointId: "custom",
      protocol: "anthropic",
      baseUrl: env.ANTHROPIC_BASE_URL ?? "",
      models: withLimit(withLimit(base.models, "contextWindow", env[CLAUDE_WINDOW_VAR]), "maxOutputTokens", env[CLAUDE_OUTPUT_VAR]),
      aux: {
        ...base.aux,
        opus: pick("ANTHROPIC_DEFAULT_OPUS_MODEL"),
        sonnet: pick("ANTHROPIC_DEFAULT_SONNET_MODEL"),
        haiku: pick("ANTHROPIC_DEFAULT_HAIKU_MODEL"),
        subagent: pick("CLAUDE_CODE_SUBAGENT_MODEL"),
      },
      extraEnv,
      executable: entry.command?.length === 1 ? entry.command[0] : "",
    });
    return { provider, key: env[ANTHROPIC_KEY_VAR] || env.ANTHROPIC_API_KEY || null };
  }

  if (entry.extends === "codex") {
    const command = entry.command ?? [];
    const overrides = readOverrides(command);
    const providerName = overrides.get("model_provider") ?? "";
    const baseUrl = overrides.get(`model_providers.${providerName}.base_url`) ?? "";
    const keyVar = overrides.get(`model_providers.${providerName}.env_key`) ?? "";
    const extraEnv: Record<string, string> = {};
    for (const [name, value] of Object.entries(env)) {
      if (name !== keyVar) extraEnv[name] = value;
    }
    const pick = (path: string) => {
      const value = overrides.get(path) ?? "";
      return value === base.defaultModel ? "" : value;
    };
    const provider = StoredProviderSchema.parse({
      ...base,
      templateId: "custom-openai",
      endpointId: "custom",
      protocol: "openai",
      baseUrl,
      models: withLimit(base.models, "contextWindow", overrides.get("model_context_window")),
      aux: {
        ...base.aux,
        subagent: pick("agents.default_subagent_model"),
        review: pick("review_model"),
        memoryExtract: pick("memories.extract_model"),
        memoryConsolidation: pick("memories.consolidation_model"),
      },
      extraEnv,
      executable: command[0] && command[0] !== "codex" ? command[0] : "",
    });
    return { provider, key: keyVar ? env[keyVar] || null : null };
  }

  if (entry.extends === "acp") {
    const provider = StoredProviderSchema.parse({
      ...base,
      templateId: "custom-acp",
      endpointId: "custom",
      protocol: "acp",
      acpCommand: entry.command ?? [],
      extraEnv: { ...env },
    });
    return { provider, key: null };
  }

  return null;
}

/** Validates a provider before it is written, in Chinese for the UI. */
export function validateProvider(lang: Lang, provider: StoredProvider): string | null {
  if (provider.protocol === "acp") {
    return provider.acpCommand.length === 0 ? message(lang, "validate.acpCommand") : null;
  }
  if (!/^https?:\/\/\S+$/.test(normalizeBaseUrl(provider.baseUrl))) return message(lang, "validate.badUrl");
  if (provider.models.length === 0) return message(lang, "validate.noModels");
  if (!provider.models.some((model) => model.id === provider.defaultModel)) return message(lang, "validate.noDefault");
  if (provider.thinking && provider.thinking.levels.length > 0) {
    const known = new Set(THINKING_LEVELS[provider.protocol].map((level) => level.id));
    const unknown = provider.thinking.levels.find((level) => !known.has(level));
    if (unknown) return message(lang, "validate.badThinking", { level: unknown });
    if (!provider.thinking.levels.includes(provider.thinking.default)) return message(lang, "validate.thinkingDefault");
  }
  return null;
}
