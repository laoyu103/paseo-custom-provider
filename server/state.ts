import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { StoredProviderSchema, type StoredProvider } from "../shared/types";

const PLUGIN_ID = "custom-providers";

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
  private readonly directory = join(resolvePaseoHome(), "plugin-data", PLUGIN_ID);
  private readonly file = join(this.directory, "state.json");

  async read(): Promise<State> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, providers: {} };
      throw error;
    }
    const parsed = StateSchema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      throw new Error(`插件状态文件格式无效：${this.file}`);
    }
    return parsed.data;
  }

  async write(state: State): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
    await chmod(temp, 0o600);
    await rename(temp, this.file);
  }

  async update(mutate: (providers: Record<string, StoredProvider>) => void): Promise<void> {
    const state = await this.read();
    mutate(state.providers);
    await this.write(state);
  }
}
