import type { PluginServerContext } from "@getpaseo/plugin/server";
import { builtinModels } from "./server/cli-catalog";
import { lookupLimits, warmCatalog } from "./server/models-dev";
import { ProviderService } from "./server/service";
import {
  adoptRpc,
  builtinModelsRpc,
  deleteRpc,
  exportRpc,
  importApplyRpc,
  importPreviewRpc,
  listRpc,
  modelLimitsRpc,
  saveRpc,
  setEnabledRpc,
  testRpc,
  usageQueryRpc,
  usageTestRpc,
} from "./shared/rpc";

export default function contribute(server: PluginServerContext) {
  const service = new ProviderService();
  warmCatalog();
  server.handle(listRpc, (_input, { paseo }) => service.list(paseo));
  server.handle(saveRpc, ({ lang, ...input }, { paseo }) => service.save(paseo, lang, input));
  server.handle(deleteRpc, ({ id, lang }, { paseo }) => service.delete(paseo, lang, id));
  server.handle(setEnabledRpc, ({ id, enabled, lang }, { paseo }) => service.setEnabled(paseo, lang, id, enabled));
  server.handle(adoptRpc, ({ id, lang }, { paseo }) => service.adopt(paseo, lang, id));
  server.handle(testRpc, ({ lang, ...input }, { paseo }) => service.test(paseo, lang, input));
  server.handle(exportRpc, ({ ids, includeKeys }, { paseo }) => service.export(paseo, ids, includeKeys));
  server.handle(importPreviewRpc, ({ json, lang }, { paseo }) => service.importPreview(paseo, lang, json));
  server.handle(importApplyRpc, ({ json, decisions, lang }, { paseo }) => service.importApply(paseo, lang, json, decisions));
  server.handle(usageQueryRpc, async ({ id, force, lang }, { paseo }) => ({ result: await service.queryUsage(paseo, lang, id, force) }));
  server.handle(usageTestRpc, ({ lang, ...input }, { paseo }) => service.testUsage(paseo, lang, input));
  server.handle(builtinModelsRpc, async ({ protocol, executable }) => ({ models: await builtinModels(protocol, executable) }));
  server.handle(modelLimitsRpc, ({ ids, templateId, endpointId }) => lookupLimits(ids, templateId, endpointId));
  return () => {};
}
