import type { Localized } from "./i18n";
import type { AuxModels, Protocol } from "./types";

export interface TemplateEndpoint {
  id: string;
  label: Localized;
  baseUrl: string;
  /** Where to list models when the provider's base URL has no model list. */
  modelsUrl?: string;
  /** models.dev services whose limits apply to this endpoint, most specific first. */
  modelsDev?: string[];
}

export interface ProviderTemplate {
  id: string;
  name: Localized;
  protocol: Protocol;
  description: Localized;
  /** Suggested provider ID. */
  suggestedId: string;
  endpoints: TemplateEndpoint[];
  /** Fallback model list when the provider cannot list models. */
  recommendedModels: string[];
  defaultAux?: Partial<AuxModels>;
  /** Default reasoning effort, when the vendor recommends one. */
  defaultThinking?: string;
  env?: Record<string, string>;
  disallowedTools?: string[];
  custom?: boolean;
}

const OFFICIAL: Localized = { en: "Official", zh: "官方" };
const CUSTOM: Localized = { en: "Custom", zh: "自定义" };
const CHINA: Localized = { en: "China", zh: "国内站" };
const INTERNATIONAL: Localized = { en: "International", zh: "国际站" };

// Base URLs and variables follow each vendor's Claude Code guide (checked 2026-12-07).
export const TEMPLATES: ProviderTemplate[] = [
  {
    id: "deepseek",
    defaultThinking: "max",
    name: { en: "DeepSeek", zh: "DeepSeek" },
    protocol: "anthropic",
    description: { en: "DeepSeek's official Anthropic-compatible API", zh: "DeepSeek 官方 Anthropic 兼容接口" },
    suggestedId: "deepseek",
    endpoints: [
      {
        id: "default",
        label: OFFICIAL,
        baseUrl: "https://api.deepseek.com/anthropic",
        modelsUrl: "https://api.deepseek.com/models",
        modelsDev: ["deepseek"],
      },
    ],
    recommendedModels: ["deepseek-v4-pro", "deepseek-flash"],
    defaultAux: { haiku: "deepseek-flash", subagent: "deepseek-flash" },
  },
  {
    id: "kimi",
    defaultThinking: "max",
    name: { en: "Kimi (Moonshot)", zh: "Kimi（月之暗面）" },
    protocol: "anthropic",
    description: { en: "Moonshot Kimi's Anthropic-compatible API", zh: "Moonshot Kimi 的 Anthropic 兼容接口" },
    suggestedId: "kimi",
    endpoints: [
      { id: "cn", label: CHINA, baseUrl: "https://api.moonshot.cn/anthropic", modelsUrl: "https://api.moonshot.cn/v1/models", modelsDev: ["moonshotai-cn", "kimi-code-plan-cn"] },
      { id: "intl", label: INTERNATIONAL, baseUrl: "https://api.moonshot.ai/anthropic", modelsUrl: "https://api.moonshot.ai/v1/models", modelsDev: ["moonshotai", "kimi-code-plan-global"] },
    ],
    recommendedModels: ["kimi-k3", "kimi-k3.1-pro"],
  },
  {
    id: "glm",
    defaultThinking: "max",
    name: { en: "Zhipu GLM", zh: "智谱 GLM" },
    protocol: "anthropic",
    description: { en: "Anthropic-compatible API of Zhipu BigModel / Z.ai", zh: "智谱 BigModel / Z.ai 的 Anthropic 兼容接口" },
    suggestedId: "glm",
    endpoints: [
      { id: "cn", label: { en: "China (BigModel)", zh: "国内站（BigModel）" }, baseUrl: "https://open.bigmodel.cn/api/anthropic", modelsDev: ["zhipuai", "zhipuai-coding-plan"] },
      { id: "intl", label: { en: "International (Z.ai)", zh: "国际站（Z.ai）" }, baseUrl: "https://api.z.ai/api/anthropic", modelsDev: ["zai", "zai-coding-plan"] },
    ],
    recommendedModels: ["glm-5.4", "glm-5.2", "glm-5.3-flash", "glm-4.7"],
    env: { API_TIMEOUT_MS: "3000000", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
  },
  {
    id: "qwen",
    name: { en: "Qwen (Alibaba Cloud Model Studio)", zh: "通义千问（阿里云百炼）" },
    protocol: "anthropic",
    description: {
      en: "Alibaba Cloud Model Studio's Anthropic-compatible API; pick the endpoint for your plan",
      zh: "阿里云百炼的 Anthropic 兼容接口，按套餐选择端点",
    },
    suggestedId: "qwen",
    endpoints: [
      { id: "cn-payg", label: { en: "China · Pay as you go", zh: "国内·按量付费" }, baseUrl: "https://dashscope.aliyuncs.com/apps/anthropic", modelsDev: ["alibaba-cn"] },
      { id: "cn-coding", label: { en: "China · Coding Plan", zh: "国内·Coding Plan" }, baseUrl: "https://coding.dashscope.aliyuncs.com/apps/anthropic", modelsDev: ["alibaba-coding-plan-cn", "alibaba-cn"] },
      {
        id: "intl-coding",
        label: { en: "International · Coding Plan", zh: "国际·Coding Plan" },
        baseUrl: "https://coding-intl.dashscope.aliyuncs.com/apps/anthropic",
        modelsDev: ["alibaba-coding-plan", "alibaba"],
      },
    ],
    recommendedModels: ["qwen3.7-max", "qwen3.7-plus", "qwen3.6-flash"],
  },
  {
    id: "minimax",
    defaultThinking: "max",
    name: { en: "MiniMax", zh: "MiniMax" },
    protocol: "anthropic",
    description: { en: "MiniMax's Anthropic-compatible API", zh: "MiniMax 的 Anthropic 兼容接口" },
    suggestedId: "minimax",
    endpoints: [
      { id: "cn", label: CHINA, baseUrl: "https://api.minimax.cn/anthropic", modelsDev: ["minimax-cn", "minimax-cn-coding-plan"] },
      { id: "intl", label: INTERNATIONAL, baseUrl: "https://api.minimax.io/anthropic", modelsDev: ["minimax", "minimax-coding-plan"] },
    ],
    recommendedModels: ["MiniMax-M4", "MiniMax-M3.1-Flash"],
  },
  {
    id: "custom-anthropic",
    name: { en: "Custom Anthropic-compatible", zh: "自定义 Anthropic 兼容" },
    protocol: "anthropic",
    description: {
      en: "Any Anthropic Messages API compatible service, run through your local Claude Code",
      zh: "任意 Anthropic Messages API 兼容的服务，通过本地 Claude Code 运行",
    },
    suggestedId: "my-claude",
    endpoints: [{ id: "custom", label: CUSTOM, baseUrl: "" }],
    recommendedModels: [],
    custom: true,
  },
  {
    id: "openai",
    name: { en: "OpenAI API key", zh: "OpenAI API Key" },
    protocol: "openai",
    description: {
      en: "Run codex with a pay-as-you-go OpenAI API key, alongside the official codex signed in with ChatGPT",
      zh: "用按量计费的 OpenAI API Key 运行 codex，与 ChatGPT 账号登录的官方 codex 并存",
    },
    suggestedId: "openai-api",
    endpoints: [{ id: "default", label: OFFICIAL, baseUrl: "https://api.openai.com/v1", modelsDev: ["openai"] }],
    recommendedModels: [],
  },
  {
    id: "custom-openai",
    name: { en: "Custom OpenAI-compatible", zh: "自定义 OpenAI 兼容" },
    protocol: "openai",
    description: {
      en: "An OpenAI-compatible service with the Responses API (such as a relay), run through your local codex",
      zh: "支持 Responses API 的 OpenAI 兼容服务（如中转），通过本地 codex 运行",
    },
    suggestedId: "my-openai",
    endpoints: [{ id: "custom", label: CUSTOM, baseUrl: "" }],
    recommendedModels: [],
    custom: true,
  },
  {
    id: "custom-acp",
    name: { en: "Custom ACP agent", zh: "自定义 ACP agent" },
    protocol: "acp",
    description: { en: "Any local agent that speaks the Agent Client Protocol", zh: "通过 Agent Client Protocol 接入的任意本地 agent" },
    suggestedId: "my-acp",
    endpoints: [{ id: "custom", label: CUSTOM, baseUrl: "" }],
    recommendedModels: [],
    custom: true,
  },
];

export function findTemplate(id: string): ProviderTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

export function findEndpoint(templateId: string, endpointId: string): TemplateEndpoint | undefined {
  return findTemplate(templateId)?.endpoints.find((endpoint) => endpoint.id === endpointId);
}

export const PROTOCOL_LABELS: Record<Protocol, Localized> = {
  anthropic: { en: "Anthropic-compatible · Claude Code", zh: "Anthropic 兼容 · Claude Code" },
  openai: { en: "OpenAI-compatible · Codex", zh: "OpenAI 兼容 · Codex" },
  acp: { en: "ACP agent", zh: "ACP agent" },
};

/** Provider IDs Paseo ships with. Plugin-provided IDs are read from the daemon at runtime. */
export const BUILTIN_PROVIDER_IDS = ["claude", "codex", "copilot", "opencode", "pi", "omp", "acp"];
