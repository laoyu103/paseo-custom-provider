import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { findTemplate } from "../shared/templates";
import type { ModelLimits } from "../shared/types";
import { pluginDataDirectory } from "./state";

/**
 * Context and output limits from models.dev, an open catalog of models and the services that host
 * them. The full catalog is several megabytes, so the daemon downloads it at most once a day and
 * keeps only a compact index on disk. Nothing about the user's providers is sent: the whole file is
 * fetched and searched locally.
 */
const CATALOG_URL = "https://models.dev/api.json";
const MAX_AGE_MS = 24 * 60 * 60_000;
/** After a failed download, keep using what we have and try again later instead of on every call. */
const RETRY_AFTER_MS = 60_000;
const FETCH_TIMEOUT_MS = 60_000;

/** Services whose numbers win when the template names none, roughly the models' own makers. */
const FIRST_PARTY = ["openai", "anthropic", "google", "deepseek", "moonshotai", "zhipuai", "zai", "alibaba", "minimax", "xai", "mistral"];

/** [service, context, output]; 0 means unknown. */
type Listing = [string, number, number];
interface Index {
  version: 1;
  fetchedAt: number;
  models: Record<string, Listing[]>;
}

const indexFile = () => join(pluginDataDirectory(), "models-dev.json");
let memory: Index | null = null;
/** `memory.models` keyed by lowercase ID, built on first use. */
let folded: { from: Index; models: Map<string, Listing[]> } | null = null;
let loading: Promise<Index | null> | null = null;
let lastFailure = 0;

function positive(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function buildIndex(catalog: unknown): Index {
  const models: Record<string, Listing[]> = {};
  if (catalog && typeof catalog === "object") {
    for (const [service, entry] of Object.entries(catalog as Record<string, { models?: unknown }>)) {
      if (!entry?.models || typeof entry.models !== "object") continue;
      for (const [id, model] of Object.entries(entry.models as Record<string, { limit?: { context?: unknown; output?: unknown } }>)) {
        const context = positive(model?.limit?.context);
        const output = positive(model?.limit?.output);
        if (!context && !output) continue;
        (models[id] ??= []).push([service, context, output]);
      }
    }
  }
  return { version: 1, fetchedAt: Date.now(), models };
}

async function readDisk(): Promise<Index | null> {
  try {
    const data = JSON.parse(await readFile(indexFile(), "utf8")) as Index;
    return data?.version === 1 && typeof data.fetchedAt === "number" && data.models ? data : null;
  } catch {
    return null;
  }
}

async function writeDisk(index: Index): Promise<void> {
  const file = indexFile();
  await mkdir(pluginDataDirectory(), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(index));
  await rename(temp, file);
}

async function download(): Promise<Index> {
  try {
    return await downloadOnce();
  } catch (error) {
    // One quick retry for a dropped connection.
    console.error(`[custom-providers] Downloading the models.dev catalog failed, retrying: ${describe(error)}`);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    return downloadOnce();
  }
}

async function downloadOnce(): Promise<Index> {
  const response = await fetch(CATALOG_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const index = buildIndex(await response.json());
  if (Object.keys(index.models).length === 0) throw new Error("empty catalog");
  return index;
}

async function load(): Promise<Index | null> {
  memory ??= await readDisk();
  const fresh = memory && Date.now() - memory.fetchedAt < MAX_AGE_MS;
  if (fresh || Date.now() - lastFailure < RETRY_AFTER_MS) return memory;
  try {
    memory = await download();
    await writeDisk(memory).catch((error) =>
      console.error("[custom-providers] Could not cache the models.dev catalog:", error instanceof Error ? error.message : error),
    );
  } catch (error) {
    lastFailure = Date.now();
    console.error(`[custom-providers] Could not download the models.dev catalog: ${describe(error)}`);
  }
  return memory;
}

/** Node's fetch reports network errors as "fetch failed" and keeps the reason in `cause`. */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
  const detail = cause?.code ?? cause?.message;
  return detail ? `${error.message} (${detail})` : error.message;
}

/** Starts the download in the background so the first lookup does not wait for it. */
export function warmCatalog(): void {
  void catalog();
}

function foldedModels(index: Index): Map<string, Listing[]> {
  if (folded?.from === index) return folded.models;
  const models = new Map<string, Listing[]>();
  for (const [id, listings] of Object.entries(index.models)) {
    const key = id.toLowerCase();
    models.set(key, [...(models.get(key) ?? []), ...listings]);
  }
  folded = { from: index, models };
  return models;
}

/**
 * The whole ID, then without a namespace prefix such as `openai/` or `global:`. Case is ignored and
 * every spelling is pooled: relays often lowercase IDs (`minimax-m3.1-flash`), and the maker's own
 * listing (`MiniMax-M3.1-Flash`) should still take part.
 */
function findListings(index: Index, id: string): Listing[] | undefined {
  const separator = Math.max(id.lastIndexOf("/"), id.lastIndexOf(":"));
  const candidates = separator >= 0 ? [id, id.slice(separator + 1)] : [id];
  for (const candidate of candidates) {
    const listings = foldedModels(index).get(candidate.toLowerCase());
    if (listings) return listings;
  }
  return undefined;
}

/** The catalog index, downloading it when stale. Concurrent callers share one download. */
function catalog(): Promise<Index | null> {
  loading ??= load().finally(() => {
    loading = null;
  });
  return loading;
}

/**
 * The value more than half of the services list. Without such a majority the ID most likely names
 * different things on different services, such as `auto`, so it counts as unknown.
 */
function consensus(values: number[]): number | null {
  const known = values.filter((value) => value > 0);
  const counts = new Map<number, number>();
  for (const value of known) counts.set(value, (counts.get(value) ?? 0) + 1);
  for (const [value, count] of counts) if (count * 2 > known.length) return value;
  return null;
}

/**
 * Some entries copy the context window into the output limit. No model answers with its whole
 * window, and Claude Code would ask for that many tokens per response, so such an output counts
 * as unknown.
 */
function sane(context: number | null, output: number | null): ModelLimits {
  return { context, output: output && context && output >= context ? null : output };
}

function pickListing(listings: Listing[], preferred: readonly string[]): ModelLimits {
  for (const service of [...preferred, ...FIRST_PARTY]) {
    const listing = listings.find(([name]) => name === service);
    if (listing) return sane(listing[1] || null, listing[2] || null);
  }
  return sane(consensus(listings.map(([, context]) => context)), consensus(listings.map(([, , output]) => output)));
}

/**
 * Limits for each model ID, matched as `findListings` describes. Services named by the template's
 * endpoint win, then the models' makers, then a value most services agree on. Unknown IDs are
 * left out.
 */
export async function lookupLimits(
  ids: readonly string[],
  templateId: string,
  endpointId: string,
): Promise<{ available: boolean; limits: Record<string, ModelLimits> }> {
  const index = await catalog();
  if (!index) return { available: false, limits: {} };
  const template = findTemplate(templateId);
  const preferred = template?.endpoints.find((endpoint) => endpoint.id === endpointId)?.modelsDev ?? [];
  const result: Record<string, ModelLimits> = {};
  for (const id of ids) {
    const listings = findListings(index, id);
    if (!listings) continue;
    const limits = pickListing(listings, preferred);
    if (limits.context || limits.output) result[id] = limits;
  }
  return { available: true, limits: result };
}
