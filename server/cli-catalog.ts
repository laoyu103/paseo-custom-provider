import { execCommand } from "@getpaseo/plugin/server";
import type { Protocol } from "../shared/types";

export interface BuiltinModel {
  id: string;
  contextWindow: number | null;
}

const CACHE_MS = 10 * 60_000;
const cache = new Map<string, { at: number; models: BuiltinModel[] }>();

/**
 * Models the CLI ships metadata for. codex prints its catalog with `codex debug models`; a model
 * listed there keeps codex's own window, so the editor leaves its context size empty. Claude Code
 * exposes no catalog, so third-party models there are always unknown.
 */
export async function builtinModels(protocol: Protocol, executable: string): Promise<BuiltinModel[]> {
  if (protocol !== "openai") return [];
  const command = executable || "codex";
  const cached = cache.get(command);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.models;
  try {
    const { stdout } = await execCommand(command, ["debug", "models"], { timeout: 30_000, maxBuffer: 64 * 1024 * 1024 });
    const data = JSON.parse(stdout) as { models?: { slug?: unknown; context_window?: unknown }[] };
    const models = (data.models ?? [])
      .filter((model): model is { slug: string; context_window?: unknown } => typeof model.slug === "string")
      .map((model) => ({
        id: model.slug,
        contextWindow: typeof model.context_window === "number" ? model.context_window : null,
      }));
    cache.set(command, { at: Date.now(), models });
    return models;
  } catch (error) {
    console.error("[custom-providers] Could not read the codex model catalog:", error instanceof Error ? error.message : error);
    return [];
  }
}
