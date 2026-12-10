import { z } from "zod";
import { UsageConfigSchema, UsageSecretHintsSchema, UsageSecretsInputSchema } from "./usage";

/** Provider ID rule enforced by Paseo for `agents.providers` keys. */
export const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

export const ProtocolSchema = z.enum(["anthropic", "openai", "acp"]);
export type Protocol = z.infer<typeof ProtocolSchema>;

export const ModelEntrySchema = z.object({
  id: z.string().min(1),
  label: z.string().optional(),
  /**
   * Context window in tokens. Absent means the CLI's own value. The CLIs take one window per
   * process, so the smallest value among a provider's models applies to all of them.
   */
  contextWindow: z.number().int().min(1_000).max(100_000_000).optional(),
  /**
   * Output limit in tokens, Claude Code only (codex has no such setting). Absent means the CLI's
   * own value; like the window, the smallest among a provider's models applies to all of them.
   */
  maxOutputTokens: z.number().int().min(1_000).max(100_000_000).optional(),
});
export type ModelEntry = z.infer<typeof ModelEntrySchema>;

/** Limits a catalog lists for a model; null when it lists none. */
export const ModelLimitsSchema = z.object({ context: z.number().nullable(), output: z.number().nullable() });
export type ModelLimits = z.infer<typeof ModelLimitsSchema>;

/**
 * Models used outside the main conversation. An empty value means "same as the default model".
 * Anthropic: haiku/sonnet/opus alias mapping and subagents.
 * OpenAI (codex): subagents, /review, and memory extraction/consolidation.
 */
export const AuxModelsSchema = z.object({
  subagent: z.string().default(""),
  haiku: z.string().default(""),
  sonnet: z.string().default(""),
  opus: z.string().default(""),
  review: z.string().default(""),
  memoryExtract: z.string().default(""),
  memoryConsolidation: z.string().default(""),
});
export type AuxModels = z.infer<typeof AuxModelsSchema>;

/**
 * Reasoning effort levels offered on every model of the provider. Paseo passes the chosen ID to
 * codex as `reasoning_effort` and to Claude Code as its effort level.
 */
export const ThinkingSchema = z.object({
  levels: z.array(z.string()),
  default: z.string(),
});
export type Thinking = z.infer<typeof ThinkingSchema>;

/** Levels each CLI accepts, weakest first. Claude Code rejects "off" for non-Anthropic models. */
export const THINKING_LEVELS: Record<"anthropic" | "openai", { id: string; label: string }[]> = {
  anthropic: [
    { id: "low", label: "Low" },
    { id: "medium", label: "Medium" },
    { id: "high", label: "High" },
    { id: "xhigh", label: "Extra High" },
    { id: "max", label: "Max" },
  ],
  openai: [
    { id: "minimal", label: "minimal" },
    { id: "low", label: "low" },
    { id: "medium", label: "medium" },
    { id: "high", label: "high" },
    { id: "xhigh", label: "xhigh" },
    { id: "max", label: "max" },
    { id: "ultra", label: "ultra" },
  ],
};

export function defaultThinking(protocol: Protocol): Thinking {
  if (protocol === "anthropic") return { levels: ["low", "medium", "high", "xhigh", "max"], default: "high" };
  if (protocol === "openai") return { levels: ["low", "medium", "high", "xhigh"], default: "medium" };
  return { levels: [], default: "" };
}

/** Context window given to models the CLI does not know: fits any current model of 128K or more. */
export const DEFAULT_CONTEXT_WINDOW = 128_000;

/** Output limit given to models no catalog knows. */
export const DEFAULT_MAX_OUTPUT = 16_384;

function smallest(values: readonly (number | undefined)[]): number | null {
  const set = values.filter((value): value is number => value !== undefined);
  return set.length > 0 ? Math.min(...set) : null;
}

/** The window the CLI is told to use: the smallest one set on any model, or null for the CLI's own. */
export function effectiveContextWindow(models: readonly ModelEntry[]): number | null {
  return smallest(models.map((model) => model.contextWindow));
}

/** The output limit Claude Code is told to use, chosen the same way as the window. */
export function effectiveMaxOutput(models: readonly ModelEntry[]): number | null {
  return smallest(models.map((model) => model.maxOutputTokens));
}

/** Everything about a managed provider except its API key. */
export const StoredProviderSchema = z.object({
  id: z.string().regex(PROVIDER_ID_PATTERN),
  label: z.string().min(1),
  templateId: z.string(),
  endpointId: z.string().default(""),
  protocol: ProtocolSchema,
  baseUrl: z.string().default(""),
  models: z.array(ModelEntrySchema).default([]),
  defaultModel: z.string().default(""),
  aux: AuxModelsSchema.default(AuxModelsSchema.parse({})),
  /** Absent on providers saved before thinking levels existed: protocol defaults apply. */
  thinking: ThinkingSchema.optional(),
  /** Balance query. Absent means disabled. */
  usage: UsageConfigSchema.optional(),
  extraEnv: z.record(z.string(), z.string()).default({}),
  disallowedTools: z.array(z.string()).default([]),
  /** Custom CLI executable for claude/codex. Empty means the one on PATH. */
  executable: z.string().default(""),
  /** Launch command for ACP agents. */
  acpCommand: z.array(z.string()).default([]),
  enabled: z.boolean().default(true),
});
export type StoredProvider = z.infer<typeof StoredProviderSchema>;

export const ProviderStatusSchema = z.enum(["active", "disabled", "needs_key", "missing"]);
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>;

export const ProviderViewSchema = StoredProviderSchema.extend({
  /** Last four characters of the key, or null when no key is stored. */
  keyHint: z.string().nullable(),
  status: ProviderStatusSchema,
  usageSecretHints: UsageSecretHintsSchema,
});
export type ProviderView = z.infer<typeof ProviderViewSchema>;

export const UnmanagedProviderSchema = z.object({
  id: z.string(),
  label: z.string(),
  extends: z.string(),
  baseUrl: z.string().nullable(),
  enabled: z.boolean(),
});
export type UnmanagedProvider = z.infer<typeof UnmanagedProviderSchema>;

export const SaveInputSchema = StoredProviderSchema.extend({
  /** The ID being edited, or null for a new provider. */
  originalId: z.string().nullable(),
  /** A new key. Omitted or empty keeps the stored key. */
  apiKey: z.string().optional(),
  usageSecrets: UsageSecretsInputSchema.optional(),
});
export type SaveInput = z.infer<typeof SaveInputSchema>;

export const TestInputSchema = z.object({
  protocol: ProtocolSchema,
  templateId: z.string(),
  endpointId: z.string(),
  baseUrl: z.string(),
  /** A key typed in the form. When empty, the stored key of `existingId` is used. */
  apiKey: z.string().optional(),
  existingId: z.string().nullable(),
  model: z.string(),
  executable: z.string(),
  /**
   * `connection` checks the CLI, the key and the model list without spending tokens. `request`
   * sends one real, billed request with `model`.
   */
  mode: z.enum(["connection", "request"]).default("connection"),
});
export type TestInput = z.infer<typeof TestInputSchema>;

export const TestStepSchema = z.object({
  id: z.enum(["cli", "models", "request"]),
  title: z.string(),
  status: z.enum(["ok", "failed", "skipped"]),
  detail: z.string(),
});
export type TestStep = z.infer<typeof TestStepSchema>;

export const TestResultSchema = z.object({
  steps: z.array(TestStepSchema),
  /** Model IDs returned by the provider, empty when the list could not be read. */
  models: z.array(z.string()),
});
export type TestResult = z.infer<typeof TestResultSchema>;

export const ImportDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("skip") }),
  z.object({ action: z.literal("overwrite") }),
  z.object({ action: z.literal("rename"), newId: z.string().regex(PROVIDER_ID_PATTERN) }),
]);
export type ImportDecision = z.infer<typeof ImportDecisionSchema>;

export const ImportPreviewItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  protocol: ProtocolSchema,
  hasKey: z.boolean(),
  conflict: z.boolean(),
  /** False when the ID belongs to a built-in or plugin-provided provider: only rename works. */
  overwritable: z.boolean(),
});
export type ImportPreviewItem = z.infer<typeof ImportPreviewItemSchema>;
