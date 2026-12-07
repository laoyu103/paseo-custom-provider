import type { PluginServerContext } from "@getpaseo/plugin/server";
import { builtinModels } from "./server/cli-catalog";
import { ProviderService } from "./server/service";
import {
  adoptRpc,
  builtinModelsRpc,
  deleteRpc,
  exportRpc,
  importApplyRpc,
  importPreviewRpc,
  listRpc,
  saveRpc,
  setEnabledRpc,
  testRpc,
  usageQueryRpc,
  usageTestRpc,
} from "./shared/rpc";

export default function contribute(server: PluginServerContext) {
  const service = new ProviderService();
  server.handle(listRpc, (_input, { paseo }) => service.list(paseo));
  server.handle(saveRpc, (input, { paseo }) => service.save(paseo, input));
  server.handle(deleteRpc, ({ id }, { paseo }) => service.delete(paseo, id));
  server.handle(setEnabledRpc, ({ id, enabled }, { paseo }) => service.setEnabled(paseo, id, enabled));
  server.handle(adoptRpc, ({ id }, { paseo }) => service.adopt(paseo, id));
  server.handle(testRpc, (input, { paseo }) => service.test(paseo, input));
  server.handle(exportRpc, ({ ids, includeKeys }, { paseo }) => service.export(paseo, ids, includeKeys));
  server.handle(importPreviewRpc, ({ json }, { paseo }) => service.importPreview(paseo, json));
  server.handle(importApplyRpc, ({ json, decisions }, { paseo }) =>
    service.importApply(paseo, json, decisions),
  );
  server.handle(usageQueryRpc, async ({ id, force }, { paseo }) => ({ result: await service.queryUsage(paseo, id, force) }));
  server.handle(usageTestRpc, (input, { paseo }) => service.testUsage(paseo, input));
  server.handle(builtinModelsRpc, async ({ protocol, executable }) => ({ models: await builtinModels(protocol, executable) }));
  return () => {};
}
