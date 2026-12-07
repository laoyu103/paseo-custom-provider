import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { BUILTIN_PROVIDER_IDS } from "../shared/templates";
import {
  PROVIDER_ID_PATTERN,
  StoredProviderSchema,
  type ImportDecision,
  type ImportPreviewItem,
  type ProviderView,
  type SaveInput,
  type StoredProvider,
  type TestInput,
  type TestResult,
  type UnmanagedProvider,
} from "../shared/types";
import {
  findUsageTemplate,
  type UsageConfig,
  type UsageResult,
  type UsageSecretsInput,
} from "../shared/usage";
import { runConnectionTest } from "./connection-test";
import { buildEntry, normalizeBaseUrl, parseEntry, readKey, validateProvider, type ProviderEntry } from "./entry";
import { SecretStore, StateStore, type UsageSecrets } from "./state";
import { runUsageScript, type UsageRun } from "./usage-runner";

type Paseo = PluginHandlerContext["paseo"];

const EXPORT_FORMAT = "paseo-custom-providers";
const BUILTIN_IDS = new Set(BUILTIN_PROVIDER_IDS);

interface Candidate {
  provider: StoredProvider;
  key: string | null;
  usageSecrets?: UsageSecrets;
}

export interface UsageTestInput {
  existingId: string | null;
  protocol: StoredProvider["protocol"];
  providerBaseUrl: string;
  providerApiKey?: string;
  usage: UsageConfig;
  usageSecrets: UsageSecretsInput;
}

/** Non-empty typed values replace stored ones; empty ones keep them. */
function mergeSecrets(stored: UsageSecrets | undefined, typed: UsageSecretsInput | undefined): UsageSecrets {
  const next: UsageSecrets = { ...stored };
  if (typed?.apiKey?.trim()) next.apiKey = typed.apiKey.trim();
  if (typed?.accessToken?.trim()) next.accessToken = typed.accessToken.trim();
  return next;
}

function keyHint(key: string | null): string | null {
  return key ? key.slice(-4) : null;
}

/**
 * All reads and writes of Paseo's provider config go through the daemon's config API, which
 * validates, persists, and applies changes without a reload. Operations run one at a time.
 */
export class ProviderService {
  private readonly state = new StateStore();
  private readonly secrets = new SecretStore();
  /** Last balance query per provider, kept in memory. */
  private readonly usageCache = new Map<string, UsageResult>();
  private queue: Promise<unknown> = Promise.resolve();

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async readEntries(paseo: Paseo): Promise<Record<string, ProviderEntry>> {
    const { config } = await paseo.config.get();
    return (config.providers ?? {}) as Record<string, ProviderEntry>;
  }

  private async removeEntries(paseo: Paseo, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await paseo.config.patch({ removeProviders: ids } as Parameters<Paseo["config"]["patch"]>[0]);
  }

  private async writeEntry(paseo: Paseo, id: string, entry: ProviderEntry): Promise<void> {
    await paseo.config.patch({ providers: { [id]: entry } } as Parameters<Paseo["config"]["patch"]>[0]);
  }

  /** IDs taken by providers this plugin does not manage: built-in, plugin-provided, or other entries. */
  private async reservedIds(paseo: Paseo, entries: Record<string, ProviderEntry>, managed: Set<string>): Promise<Set<string>> {
    const ids = new Set<string>([...BUILTIN_IDS, ...Object.keys(entries)]);
    try {
      const snapshot = await paseo.providers.snapshot();
      for (const entry of snapshot.entries) ids.add(entry.provider);
    } catch (error) {
      console.error("[custom-providers] Could not read the provider list:", error instanceof Error ? error.message : error);
    }
    for (const id of managed) ids.delete(id);
    return ids;
  }

  private view(provider: StoredProvider, entry: ProviderEntry | undefined, usageSecrets?: UsageSecrets): ProviderView {
    const key = readKey(entry, provider.protocol, provider.id);
    let status: ProviderView["status"];
    if (!entry) status = provider.protocol === "acp" ? "missing" : "needs_key";
    else if (provider.protocol !== "acp" && !key) status = "needs_key";
    else if (entry.enabled === false) status = "disabled";
    else status = "active";
    return {
      ...provider,
      keyHint: keyHint(key),
      status,
      usageSecretHints: {
        apiKey: keyHint(usageSecrets?.apiKey ?? null),
        accessToken: keyHint(usageSecrets?.accessToken ?? null),
      },
    };
  }

  /**
   * Writes one managed provider: the plugin state always, the config entry only when it has a key
   * (or is ACP). The old entry is removed first so no stale field survives the daemon's merge.
   */
  private async commit(
    paseo: Paseo,
    provider: StoredProvider,
    key: string | null,
    replaceIds: string[],
    entries: Record<string, ProviderEntry>,
    usageSecrets?: UsageSecrets,
  ): Promise<ProviderView> {
    const stale = Array.from(new Set([...replaceIds, provider.id])).filter((id) => id in entries);
    await this.removeEntries(paseo, stale);
    let entry: ProviderEntry | undefined;
    if (provider.protocol === "acp" || key) {
      entry = buildEntry(provider, key);
      await this.writeEntry(paseo, provider.id, entry);
    }
    await this.state.update((providers) => {
      for (const id of replaceIds) delete providers[id];
      providers[provider.id] = provider;
    });
    let savedSecrets: UsageSecrets | undefined;
    await this.secrets.update((usage) => {
      for (const id of replaceIds) delete usage[id];
      const next = usageSecrets ?? usage[provider.id];
      if (next && (next.apiKey || next.accessToken)) usage[provider.id] = next;
      else delete usage[provider.id];
      savedSecrets = usage[provider.id];
    });
    for (const id of [...replaceIds, provider.id]) this.usageCache.delete(id);
    return this.view(provider, entry, savedSecrets);
  }

  list(paseo: Paseo) {
    return this.serialize(async () => {
      const [state, entries, secrets] = await Promise.all([this.state.read(), this.readEntries(paseo), this.secrets.read()]);
      const managed = Object.values(state.providers)
        .sort((a, b) => a.label.localeCompare(b.label))
        .map((provider) => this.view(provider, entries[provider.id], secrets.usage[provider.id]));
      const unmanaged: UnmanagedProvider[] = Object.entries(entries)
        .filter(([id, entry]) => typeof entry.extends === "string" && !(id in state.providers))
        .map(([id, entry]) => ({
          id,
          label: entry.label || id,
          extends: entry.extends!,
          baseUrl: parseEntry(id, entry)?.provider.baseUrl || null,
          enabled: entry.enabled !== false,
        }));
      const reserved = await this.reservedIds(paseo, entries, new Set(Object.keys(state.providers)));
      return { managed, unmanaged, reservedIds: [...reserved].sort() };
    });
  }

  save(paseo: Paseo, input: SaveInput) {
    return this.serialize(async () => {
      const { originalId, apiKey, usageSecrets, ...fields } = input;
      const provider = StoredProviderSchema.parse({ ...fields, baseUrl: normalizeBaseUrl(fields.baseUrl) });
      const problem = validateProvider(provider);
      if (problem) throw new Error(problem);
      const [state, entries] = await Promise.all([this.state.read(), this.readEntries(paseo)]);
      const reserved = await this.reservedIds(paseo, entries, new Set(Object.keys(state.providers)));
      if (provider.id !== originalId && (reserved.has(provider.id) || provider.id in state.providers)) {
        throw new Error(`ID「${provider.id}」已存在，请换一个`);
      }
      if (originalId && !(originalId in state.providers)) throw new Error("要编辑的 Provider 不存在，请刷新后重试");
      const previous = originalId ? state.providers[originalId] : undefined;
      const key =
        apiKey?.trim() ||
        (previous && originalId ? readKey(entries[originalId], previous.protocol, originalId) : null);
      const secrets = await this.secrets.read();
      const stored = secrets.usage[originalId ?? provider.id];
      const merged = mergeSecrets(originalId ? stored : undefined, usageSecrets);
      return { provider: await this.commit(paseo, provider, key, originalId ? [originalId] : [], entries, merged) };
    });
  }

  delete(paseo: Paseo, id: string) {
    return this.serialize(async () => {
      const [state, entries] = await Promise.all([this.state.read(), this.readEntries(paseo)]);
      if (!(id in state.providers)) throw new Error("只能删除本插件管理的 Provider");
      if (id in entries) await this.removeEntries(paseo, [id]);
      await this.state.update((providers) => {
        delete providers[id];
      });
      await this.secrets.update((usage) => {
        delete usage[id];
      });
      this.usageCache.delete(id);
      return { ok: true as const };
    });
  }

  setEnabled(paseo: Paseo, id: string, enabled: boolean) {
    return this.serialize(async () => {
      const [state, entries] = await Promise.all([this.state.read(), this.readEntries(paseo)]);
      const managed = state.providers[id];
      if (managed) {
        await this.state.update((providers) => {
          providers[id] = { ...managed, enabled };
        });
      } else {
        throw new Error("只能启停本插件管理的 Provider");
      }
      if (id in entries) {
        await this.writeEntry(paseo, id, { enabled });
      }
      return { ok: true as const };
    });
  }

  adopt(paseo: Paseo, id: string) {
    return this.serialize(async () => {
      const [state, entries] = await Promise.all([this.state.read(), this.readEntries(paseo)]);
      if (id in state.providers) throw new Error("该 Provider 已由本插件管理");
      const entry = entries[id];
      const parsed = entry ? parseEntry(id, entry) : null;
      if (!parsed) throw new Error("无法识别该条目，只能纳入 extends 为 claude、codex 或 acp 的自定义 Provider");
      // The config entry stays as written until the user saves it from the editor.
      await this.state.update((providers) => {
        providers[id] = parsed.provider;
      });
      return { provider: this.view(parsed.provider, entry, (await this.secrets.read()).usage[id]) };
    });
  }

  test(paseo: Paseo, input: TestInput): Promise<TestResult> {
    return this.serialize(async () => {
      let key = input.apiKey?.trim() || null;
      if (!key && input.existingId) {
        const [state, entries] = await Promise.all([this.state.read(), this.readEntries(paseo)]);
        const stored = state.providers[input.existingId];
        if (stored) key = readKey(entries[input.existingId], stored.protocol, input.existingId);
      }
      return runConnectionTest(input, key);
    });
  }

  export(paseo: Paseo, ids: string[], includeKeys: boolean) {
    return this.serialize(async () => {
      const [state, entries, secrets] = await Promise.all([this.state.read(), this.readEntries(paseo), this.secrets.read()]);
      const selected = (ids.length > 0 ? ids : Object.keys(state.providers))
        .map((id) => state.providers[id])
        .filter((provider): provider is StoredProvider => provider !== undefined);
      const providers = selected.map((provider) => {
        if (!includeKeys) return provider;
        const key = readKey(entries[provider.id], provider.protocol, provider.id);
        const usageSecrets = secrets.usage[provider.id];
        return { ...provider, ...(key ? { apiKey: key } : {}), ...(usageSecrets ? { usageSecrets } : {}) };
      });
      const document = { format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), providers };
      return { json: JSON.stringify(document, null, 2), count: providers.length };
    });
  }

  private parseImport(json: string): { candidates: Candidate[]; skipped: string[] } {
    let data: unknown;
    try {
      data = JSON.parse(json);
    } catch {
      throw new Error("不是有效的 JSON");
    }
    if (!data || typeof data !== "object") throw new Error("JSON 顶层必须是对象");
    const record = data as Record<string, unknown>;
    const candidates: Candidate[] = [];
    const skipped: string[] = [];

    if (record.format === EXPORT_FORMAT) {
      if (!Array.isArray(record.providers)) throw new Error("导出文件缺少 providers 列表");
      for (const item of record.providers) {
        const parsed = StoredProviderSchema.safeParse(item);
        const id = (item as { id?: unknown })?.id;
        if (!parsed.success) {
          skipped.push(typeof id === "string" ? id : "（未知）");
          continue;
        }
        const { apiKey, usageSecrets } = item as { apiKey?: unknown; usageSecrets?: unknown };
        candidates.push({
          provider: parsed.data,
          key: typeof apiKey === "string" && apiKey ? apiKey : null,
          ...(usageSecrets && typeof usageSecrets === "object" ? { usageSecrets: mergeSecrets(undefined, usageSecrets as UsageSecretsInput) } : {}),
        });
      }
      return { candidates, skipped };
    }

    // A Paseo config.json, its `agents` object, or the `agents.providers` map itself.
    const agents = record.agents as Record<string, unknown> | undefined;
    const map = (agents?.providers ?? record.providers ?? record) as Record<string, unknown>;
    for (const [id, value] of Object.entries(map)) {
      if (!value || typeof value !== "object" || !PROVIDER_ID_PATTERN.test(id)) {
        skipped.push(id);
        continue;
      }
      const parsed = parseEntry(id, value as ProviderEntry);
      if (parsed) candidates.push(parsed);
      else skipped.push(id);
    }
    if (candidates.length === 0 && skipped.length === 0) throw new Error("没有找到可导入的 Provider");
    return { candidates, skipped };
  }

  importPreview(paseo: Paseo, json: string) {
    return this.serialize(async () => {
      const { candidates, skipped } = this.parseImport(json);
      const [state, entries] = await Promise.all([this.state.read(), this.readEntries(paseo)]);
      const reserved = await this.reservedIds(paseo, entries, new Set(Object.keys(state.providers)));
      const items: ImportPreviewItem[] = candidates.map(({ provider, key }) => ({
        id: provider.id,
        label: provider.label,
        protocol: provider.protocol,
        hasKey: key !== null || provider.protocol === "acp",
        conflict: reserved.has(provider.id) || provider.id in state.providers,
        overwritable: provider.id in state.providers || provider.id in entries,
      }));
      return { items, skipped };
    });
  }

  importApply(paseo: Paseo, json: string, decisions: Record<string, ImportDecision>) {
    return this.serialize(async () => {
      const { candidates } = this.parseImport(json);
      const imported: string[] = [];
      const needsKey: string[] = [];
      for (const candidate of candidates) {
        const [state, entries] = await Promise.all([this.state.read(), this.readEntries(paseo)]);
        const originalId = candidate.provider.id;
        const reserved = await this.reservedIds(paseo, entries, new Set(Object.keys(state.providers)));
        const taken = (id: string) => reserved.has(id) || id in state.providers;
        const decision = decisions[originalId] ?? (taken(originalId) ? { action: "skip" as const } : null);
        let id = originalId;
        const replaceIds: string[] = [];
        if (decision?.action === "skip") continue;
        if (decision?.action === "rename") {
          if (taken(decision.newId)) throw new Error(`新 ID「${decision.newId}」也已存在`);
          id = decision.newId;
        } else if (decision?.action === "overwrite") {
          if (reserved.has(originalId) && !(originalId in entries)) {
            throw new Error(`「${originalId}」是 Paseo 或其它插件提供的 Provider，不能覆盖，请改名导入`);
          }
          replaceIds.push(originalId);
        }
        const provider = StoredProviderSchema.parse({ ...candidate.provider, id });
        const problem = validateProvider(provider);
        if (problem) throw new Error(`「${id}」：${problem}`);
        const view = await this.commit(paseo, provider, candidate.key, replaceIds, entries, candidate.usageSecrets);
        imported.push(id);
        if (view.status === "needs_key") needsKey.push(id);
      }
      return { imported, needsKey };
    });
  }

  /** Runs a balance query with explicit settings and credentials. */
  private async runUsage(
    provider: { protocol: StoredProvider["protocol"]; baseUrl: string },
    usage: UsageConfig,
    apiKey: string,
    accessToken: string,
  ): Promise<UsageRun> {
    const template = findUsageTemplate(usage.templateId);
    const baseUrl = normalizeBaseUrl(usage.baseUrl || provider.baseUrl);
    const now = new Date().toISOString();
    const missing = (what: string): UsageRun => ({ result: { ok: false, message: `请填写${what}`, checkedAt: now }, raw: null, url: null });
    if (!baseUrl) return missing("请求地址");
    if (template.fields.accessToken && !accessToken) return missing("访问令牌");
    if (template.fields.userId && !usage.userId.trim()) return missing("用户 ID");
    if (template.fields.apiKey && !apiKey) return missing("API Key");
    return runUsageScript(usage.code || template.code, { baseUrl, apiKey, accessToken, userId: usage.userId.trim() }, usage.timeoutSec);
  }

  /**
   * The provider's balance. Without `force`, a result younger than the provider's interval is
   * reused; with an interval of 0 only `force` queries, so null means "never queried".
   */
  async queryUsage(paseo: Paseo, id: string, force: boolean): Promise<UsageResult | null> {
    const [state, entries, secrets] = await Promise.all([this.state.read(), this.readEntries(paseo), this.secrets.read()]);
    const provider = state.providers[id];
    if (!provider) throw new Error("Provider 不存在");
    const usage = provider.usage;
    if (!usage?.enabled) throw new Error("该 Provider 未启用用量查询");
    const cached = this.usageCache.get(id);
    if (!force) {
      if (usage.intervalMin === 0) return cached ?? null;
      if (cached && Date.now() - Date.parse(cached.checkedAt) < usage.intervalMin * 60_000) return cached;
    }
    const stored = secrets.usage[id];
    const run = await this.runUsage(
      provider,
      usage,
      stored?.apiKey || readKey(entries[id], provider.protocol, id) || "",
      stored?.accessToken || "",
    );
    this.usageCache.set(id, run.result);
    return run.result;
  }

  /** Tests unsaved usage settings, falling back to the stored credentials of `existingId`. */
  async testUsage(paseo: Paseo, input: UsageTestInput): Promise<UsageRun> {
    // Typed values beat stored ones; a usage-specific key beats the provider's own key.
    let usageKey = input.usageSecrets.apiKey?.trim() || "";
    let accessToken = input.usageSecrets.accessToken?.trim() || "";
    let providerKey = input.providerApiKey?.trim() || "";
    if (input.existingId) {
      const [state, entries, secrets] = await Promise.all([this.state.read(), this.readEntries(paseo), this.secrets.read()]);
      const stored = secrets.usage[input.existingId];
      const provider = state.providers[input.existingId];
      usageKey ||= stored?.apiKey || "";
      accessToken ||= stored?.accessToken || "";
      if (!providerKey && provider) providerKey = readKey(entries[input.existingId], provider.protocol, input.existingId) || "";
    }
    const apiKey = usageKey || providerKey;
    return this.runUsage({ protocol: input.protocol, baseUrl: input.providerBaseUrl }, input.usage, apiKey, accessToken);
  }
}
