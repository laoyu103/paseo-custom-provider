import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { StoredProviderSchema, type StoredProvider } from "../shared/types";

const PLUGIN_ID = "custom-providers";

export function pluginDataDirectory(): string {
  return join(resolvePaseoHome(), "plugin-data", PLUGIN_ID);
}

/** Atomic replace, readable only by the owner. */
async function writePrivateJson(directory: string, file: string, data: unknown): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  await chmod(temp, 0o600);
  await rename(temp, file);
}

async function readJson(file: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export function resolvePaseoHome(): string {
  const raw = process.env.PASEO_HOME?.trim();
  const home = homedir();
  if (!raw) return join(home, ".paseo");
  if (raw === "~") return home;
  if (raw.startsWith("~/")) return resolve(home, raw.slice(2));
  if (isAbsolute(raw)) return resolve(raw);
  return join(home, ".paseo");
}

const StateSchema = z.object({
  version: z.literal(1),
  /** Every managed provider. One without a config entry is a draft that still needs its key. */
  providers: z.record(z.string(), StoredProviderSchema),
});
type State = z.infer<typeof StateSchema>;

/**
 * The plugin's own record of the providers it manages. It never holds API keys: those live in the
 * provider's `env` in Paseo's config.json.
 */
export class StateStore {
  private readonly directory = pluginDataDirectory();
  private readonly file = join(this.directory, "state.json");

  async read(): Promise<State> {
    const data = await readJson(this.file);
    if (data === undefined) return { version: 1, providers: {} };
    const parsed = StateSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(`Invalid plugin state file / 插件状态文件格式无效: ${this.file}`);
    }
    return parsed.data;
  }

  async write(state: State): Promise<void> {
    await writePrivateJson(this.directory, this.file, state);
  }

  async update(mutate: (providers: Record<string, StoredProvider>) => void): Promise<void> {
    const state = await this.read();
    mutate(state.providers);
    await this.write(state);
  }
}

const UsageSecretsSchema = z.object({
  apiKey: z.string().optional(),
  accessToken: z.string().optional(),
});
export type UsageSecrets = z.infer<typeof UsageSecretsSchema>;

const SecretsSchema = z.object({
  version: z.literal(1),
  /** Balance-query credentials by provider ID. */
  usage: z.record(z.string(), UsageSecretsSchema),
});
type Secrets = z.infer<typeof SecretsSchema>;

/**
 * Credentials for balance queries, such as a NewAPI access token. They stay out of config.json so
 * they are never injected into the CLI's environment.
 */
export class SecretStore {
  private readonly directory = pluginDataDirectory();
  private readonly file = join(this.directory, "secrets.json");

  async read(): Promise<Secrets> {
    const data = await readJson(this.file);
    if (data === undefined) return { version: 1, usage: {} };
    const parsed = SecretsSchema.safeParse(data);
    if (!parsed.success) throw new Error(`Invalid plugin secrets file / 插件密钥文件格式无效: ${this.file}`);
    return parsed.data;
  }

  async update(mutate: (usage: Record<string, UsageSecrets>) => void): Promise<void> {
    const secrets = await this.read();
    mutate(secrets.usage);
    await writePrivateJson(this.directory, this.file, secrets);
  }
}
