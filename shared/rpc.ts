import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { LangSchema } from "./i18n";
import { UsageConfigSchema, UsageResultSchema, UsageSecretsInputSchema } from "./usage";

/** The app language, for messages the server writes. */
const lang = LangSchema.default("en");
import {
  ModelLimitsSchema,
  ImportDecisionSchema,
  ProtocolSchema,
  ImportPreviewItemSchema,
  ProviderViewSchema,
  SaveInputSchema,
  TestInputSchema,
  TestResultSchema,
  UnmanagedProviderSchema,
} from "./types";

export const listRpc = defineRpc({
  name: "providers.list",
  input: z.object({}),
  output: z.object({
    managed: z.array(ProviderViewSchema),
    unmanaged: z.array(UnmanagedProviderSchema),
    /** Provider IDs already taken in Paseo: built-in, plugin-provided, or other config entries. */
    reservedIds: z.array(z.string()),
  }),
});

export const saveRpc = defineRpc({
  name: "providers.save",
  input: SaveInputSchema.extend({ lang }),
  output: z.object({ provider: ProviderViewSchema }),
});

export const deleteRpc = defineRpc({
  name: "providers.delete",
  input: z.object({ id: z.string(), lang }),
  output: z.object({ ok: z.literal(true) }),
});

export const setEnabledRpc = defineRpc({
  name: "providers.set-enabled",
  input: z.object({ id: z.string(), enabled: z.boolean(), lang }),
  output: z.object({ ok: z.literal(true) }),
});

export const adoptRpc = defineRpc({
  name: "providers.adopt",
  input: z.object({ id: z.string(), lang }),
  output: z.object({ provider: ProviderViewSchema }),
});

export const testRpc = defineRpc({
  name: "providers.test",
  input: TestInputSchema.extend({ lang }),
  output: TestResultSchema,
});

export const exportRpc = defineRpc({
  name: "providers.export",
  input: z.object({ ids: z.array(z.string()), includeKeys: z.boolean() }),
  output: z.object({ json: z.string(), count: z.number() }),
});

export const importPreviewRpc = defineRpc({
  name: "providers.import-preview",
  input: z.object({ json: z.string(), lang }),
  output: z.object({ items: z.array(ImportPreviewItemSchema), skipped: z.array(z.string()) }),
});

export const importApplyRpc = defineRpc({
  name: "providers.import-apply",
  input: z.object({ json: z.string(), decisions: z.record(z.string(), ImportDecisionSchema), lang }),
  output: z.object({ imported: z.array(z.string()), needsKey: z.array(z.string()) }),
});

export const usageQueryRpc = defineRpc({
  name: "usage.query",
  input: z.object({ id: z.string(), force: z.boolean(), lang }),
  /** Null when the provider queries only on demand and has not been queried yet. */
  output: z.object({ result: UsageResultSchema.nullable() }),
});

export const usageTestRpc = defineRpc({
  name: "usage.test",
  input: z.object({
    existingId: z.string().nullable(),
    protocol: ProtocolSchema,
    providerBaseUrl: z.string(),
    providerApiKey: z.string().optional(),
    usage: UsageConfigSchema,
    usageSecrets: UsageSecretsInputSchema,
    lang,
  }),
  output: z.object({ result: UsageResultSchema, raw: z.string().nullable(), url: z.string().nullable() }),
});

export const modelLimitsRpc = defineRpc({
  name: "models.limits",
  input: z.object({ ids: z.array(z.string()).max(2_000), templateId: z.string(), endpointId: z.string() }),
  /**
   * Limits models.dev lists for each ID; IDs it does not know are left out. `available` is false
   * when the catalog could not be downloaded and no earlier copy exists.
   */
  output: z.object({ available: z.boolean(), limits: z.record(z.string(), ModelLimitsSchema) }),
});

export const builtinModelsRpc = defineRpc({
  name: "models.builtin",
  input: z.object({ protocol: ProtocolSchema, executable: z.string() }),
  /** Models the local CLI already has metadata for, with its own context window. */
  output: z.object({ models: z.array(z.object({ id: z.string(), contextWindow: z.number().nullable() })) }),
});
