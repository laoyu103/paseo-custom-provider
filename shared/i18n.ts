import { z } from "zod";

/** UI languages. English is the default; Chinese follows Paseo's Simplified Chinese setting. */
export const LangSchema = z.enum(["en", "zh"]);
export type Lang = z.infer<typeof LangSchema>;

export function langOf(locale: string | undefined | null): Lang {
  return locale && locale.toLowerCase().startsWith("zh") ? "zh" : "en";
}

/** A short label in both languages, for data that lives outside translation files (templates). */
export interface Localized {
  en: string;
  zh: string;
}

export function pick(text: Localized, lang: Lang): string {
  return text[lang];
}

/** Replaces `{{name}}` with params[name]. */
export function interpolate(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}
