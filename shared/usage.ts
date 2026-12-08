import { z } from "zod";
import type { Lang, Localized } from "./i18n";

/**
 * Balance queries follow CC Switch's script format: the script evaluates to
 * `{ request: { url, method, headers, body? }, extractor(response) }`. `{{name}}` placeholders are
 * replaced with escaped values before the script runs. The plugin sends the request itself; the
 * script only describes it and reads the JSON response.
 */
export const UsageTemplateIdSchema = z.enum(["general", "newapi", "sub2api"]);
export type UsageTemplateId = z.infer<typeof UsageTemplateIdSchema>;

export interface UsageTemplate {
  id: UsageTemplateId;
  name: Localized;
  description: Localized;
  /** Which credentials the form asks for. Optional ones fall back to the provider's own. */
  fields: { apiKey: boolean; baseUrl: "optional" | "required"; accessToken: boolean; userId: boolean };
  code: string;
}

export const USAGE_TEMPLATES: UsageTemplate[] = [
  {
    id: "general",
    name: { en: "General", zh: "通用模板" },
    description: {
      en: "Requests {{baseUrl}}/user/balance and reads the balance field (for example DeepSeek)",
      zh: "请求 {{baseUrl}}/user/balance，读取 balance 字段（如 DeepSeek）",
    },
    fields: { apiKey: true, baseUrl: "optional", accessToken: false, userId: false },
    code: `({
  request: {
    url: "{{baseUrl}}/user/balance",
    method: "GET",
    headers: {
      "Authorization": "Bearer {{apiKey}}",
      "User-Agent": "cc-switch/1.0"
    }
  },
  extractor: function(response) {
    return {
      isValid: response.is_active || true,
      remaining: response.balance,
      unit: "USD"
    };
  }
})`,
  },
  {
    id: "newapi",
    name: { en: "NewAPI", zh: "NewAPI" },
    description: {
      en: "New API / One API sites: reads the account quota with an access token and user ID",
      zh: "New API / One API 站点，用访问令牌和用户 ID 查询账户额度",
    },
    fields: { apiKey: false, baseUrl: "required", accessToken: true, userId: true },
    code: `({
  request: {
    url: "{{baseUrl}}/api/user/self",
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer {{accessToken}}",
      "User-Agent": "cc-switch/1.0",
      "New-Api-User": "{{userId}}"
    },
  },
  extractor: function (response) {
    if (response.success && response.data) {
      return {
        planName: response.data.group || "默认套餐",
        remaining: response.data.quota / 500000,
        used: response.data.used_quota / 500000,
        total: (response.data.quota + response.data.used_quota) / 500000,
        unit: "USD",
      };
    }
    return {
      isValid: false,
      invalidMessage: response.message || "查询失败"
    };
  },
})`,
  },
  {
    id: "sub2api",
    name: { en: "Sub2API", zh: "Sub2API" },
    description: {
      en: "Sub2API relays: requests /v1/usage for the wallet balance and plan quota",
      zh: "Sub2API 中转，请求 /v1/usage 读取钱包余额和套餐额度",
    },
    fields: { apiKey: true, baseUrl: "optional", accessToken: false, userId: false },
    code: `({
  request: {
    url: "{{baseUrl}}".replace(/\\/+$/, "").replace(/\\/v1$/, "") + "/v1/usage",
    method: "GET",
    headers: {
      "Authorization": "Bearer {{apiKey}}",
      "User-Agent": "cc-switch/1.0"
    }
  },
  extractor: function (response) {
    var quota = response.quota || {};
    var result = {
      isValid: response.isValid !== false,
      unit: response.unit || quota.unit || "USD"
    };
    if (typeof response.planName === "string") result.planName = response.planName;
    if (typeof response.remaining === "number" && response.remaining >= 0) {
      result.remaining = response.remaining;
    }
    if (quota.limit > 0) {
      result.used = quota.used;
      result.total = quota.limit;
    }
    if (!result.isValid) {
      result.invalidMessage = response.status
        ? String(response.status)
        : "查询失败";
    }
    return result;
  },
})`,
  },
];

export function findUsageTemplate(id: string): UsageTemplate {
  return USAGE_TEMPLATES.find((template) => template.id === id) ?? USAGE_TEMPLATES[0]!;
}

/** Saved with the provider. Credentials live separately; see UsageSecrets. */
export const UsageConfigSchema = z.object({
  enabled: z.boolean().default(false),
  templateId: UsageTemplateIdSchema.default("general"),
  /** Request address. Empty means the provider's Base URL. */
  baseUrl: z.string().default(""),
  userId: z.string().default(""),
  timeoutSec: z.number().int().min(1).max(120).default(10),
  /** Minimum minutes between automatic queries; 0 queries only when asked. */
  intervalMin: z.number().int().min(0).max(1440).default(5),
  code: z.string().default(""),
});
export type UsageConfig = z.infer<typeof UsageConfigSchema>;

export function defaultUsageConfig(templateId: UsageTemplateId = "general"): UsageConfig {
  return UsageConfigSchema.parse({ templateId, code: findUsageTemplate(templateId).code });
}

/** Credentials typed in the form. Omitted or empty keeps the stored value. */
export const UsageSecretsInputSchema = z.object({
  apiKey: z.string().optional(),
  accessToken: z.string().optional(),
});
export type UsageSecretsInput = z.infer<typeof UsageSecretsInputSchema>;

/** Last four characters of each stored usage credential. */
export const UsageSecretHintsSchema = z.object({
  apiKey: z.string().nullable(),
  accessToken: z.string().nullable(),
});
export type UsageSecretHints = z.infer<typeof UsageSecretHintsSchema>;

export const UsageResultSchema = z.object({
  ok: z.boolean(),
  /** Why the query failed or the account is invalid. */
  message: z.string().optional(),
  planName: z.string().optional(),
  remaining: z.number().optional(),
  used: z.number().optional(),
  total: z.number().optional(),
  unit: z.string().optional(),
  /** ISO time of the query. */
  checkedAt: z.string(),
});
export type UsageResult = z.infer<typeof UsageResultSchema>;

/** "$76.49", "¥32.50", or "12.00 credits" for other units. */
export function formatAmount(value: number, unit = "USD"): string {
  const digits = Math.abs(value) >= 1 || value === 0 ? 2 : 4;
  const amount = value.toFixed(digits);
  if (unit.toUpperCase() === "CNY" || unit === "¥" || unit === "元") return `¥${amount}`;
  if (unit.toUpperCase() === "USD" || unit === "$") return `$${amount}`;
  return `${amount} ${unit}`;
}

const SUMMARY = {
  en: { failed: "Query failed", balance: "Balance", used: "Used", none: "Query succeeded but returned no balance" },
  zh: { failed: "查询失败", balance: "余额", used: "已用", none: "查询成功，但没有返回余额" },
} as const;

export function summarizeUsage(result: UsageResult, lang: Lang): string {
  const words = SUMMARY[lang];
  if (!result.ok) return result.message || words.failed;
  const parts: string[] = [];
  if (result.remaining !== undefined) parts.push(`${words.balance} ${formatAmount(result.remaining, result.unit)}`);
  if (result.used !== undefined && result.total !== undefined) {
    parts.push(`${words.used} ${formatAmount(result.used, result.unit)} / ${formatAmount(result.total, result.unit)}`);
  }
  if (parts.length === 0) parts.push(words.none);
  return parts.join(" · ");
}
