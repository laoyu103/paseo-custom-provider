import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import {
  ImportDecisionSchema,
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
  input: SaveInputSchema,
  output: z.object({ provider: ProviderViewSchema }),
});

export const deleteRpc = defineRpc({
  name: "providers.delete",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.literal(true) }),
});

export const setEnabledRpc = defineRpc({
  name: "providers.set-enabled",
  input: z.object({ id: z.string(), enabled: z.boolean() }),
  output: z.object({ ok: z.literal(true) }),
});

export const adoptRpc = defineRpc({
  name: "providers.adopt",
  input: z.object({ id: z.string() }),
  output: z.object({ provider: ProviderViewSchema }),
});

export const testRpc = defineRpc({
  name: "providers.test",
  input: TestInputSchema,
  output: TestResultSchema,
});

export const exportRpc = defineRpc({
  name: "providers.export",
  input: z.object({ ids: z.array(z.string()), includeKeys: z.boolean() }),
  output: z.object({ json: z.string(), count: z.number() }),
});

export const importPreviewRpc = defineRpc({
  name: "providers.import-preview",
  input: z.object({ json: z.string() }),
  output: z.object({ items: z.array(ImportPreviewItemSchema), skipped: z.array(z.string()) }),
});

export const importApplyRpc = defineRpc({
  name: "providers.import-apply",
  input: z.object({ json: z.string(), decisions: z.record(z.string(), ImportDecisionSchema) }),
  output: z.object({ imported: z.array(z.string()), needsKey: z.array(z.string()) }),
});
