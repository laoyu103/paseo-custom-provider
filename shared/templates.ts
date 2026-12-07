import type { AuxModels, Protocol } from "./types";

export interface TemplateEndpoint {
  id: string;
  label: string;
  baseUrl: string;
  /** Where to list models when the provider's base URL has no model list. */
  modelsUrl?: string;
}

export interface ProviderTemplate {
  id: string;
  name: string;
  protocol: Protocol;
  description: string;
  /** Suggested provider ID and label. */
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

// Base URLs and variables follow each vendor's Claude Code guide (checked 2026-12-07).
export const TEMPLATES: ProviderTemplate[] = [
  {
    id: "deepseek",
    defaultThinking: "max",
    name: "DeepSeek",
    protocol: "anthropic",
    description: "DeepSeek 官方 Anthropic 兼容接口",
    suggestedId: "deepseek",
    endpoints: [
      {
        id: "default",
        label: "官方",
        baseUrl: "https://api.deepseek.com/anthropic",
        modelsUrl: "https://api.deepseek.com/models",
      },
    ],
    recommendedModels: ["deepseek-v4-pro", "deepseek-flash"],
    defaultAux: { haiku: "deepseek-flash", subagent: "deepseek-flash" },
  },
  {
    id: "kimi",
    defaultThinking: "max",
    name: "Kimi（月之暗面）",
    protocol: "anthropic",
    description: "Moonshot Kimi 的 Anthropic 兼容接口",
    suggestedId: "kimi",
    endpoints: [
      {
        id: "cn",
        label: "国内站",
        baseUrl: "https://api.moonshot.cn/anthropic",
        modelsUrl: "https://api.moonshot.cn/v1/models",
      },
      {
        id: "intl",
        label: "国际站",
        baseUrl: "https://api.moonshot.ai/anthropic",
        modelsUrl: "https://api.moonshot.ai/v1/models",
      },
    ],
    recommendedModels: ["kimi-k3", "kimi-k3.1-pro"],
  },
  {
    id: "glm",
    defaultThinking: "max",
    name: "智谱 GLM",
    protocol: "anthropic",
    description: "智谱 BigModel / Z.ai 的 Anthropic 兼容接口",
    suggestedId: "glm",
    endpoints: [
      { id: "cn", label: "国内站（BigModel）", baseUrl: "https://open.bigmodel.cn/api/anthropic" },
      { id: "intl", label: "国际站（Z.ai）", baseUrl: "https://api.z.ai/api/anthropic" },
    ],
    recommendedModels: ["glm-5.4", "glm-5.2", "glm-5.3-flash", "glm-4.7"],
    env: { API_TIMEOUT_MS: "3000000", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
  },
  {
    id: "qwen",
    name: "通义千问（阿里云百炼）",
    protocol: "anthropic",
    description: "阿里云百炼的 Anthropic 兼容接口，按套餐选择端点",
    suggestedId: "qwen",
    endpoints: [
      { id: "cn-payg", label: "国内·按量付费", baseUrl: "https://dashscope.aliyuncs.com/apps/anthropic" },
      {
        id: "cn-coding",
        label: "国内·Coding Plan",
        baseUrl: "https://coding.dashscope.aliyuncs.com/apps/anthropic",
      },
      {
        id: "intl-coding",
        label: "国际·Coding Plan",
        baseUrl: "https://coding-intl.dashscope.aliyuncs.com/apps/anthropic",
      },
    ],
    recommendedModels: ["qwen3.7-max", "qwen3.7-plus", "qwen3.6-flash"],
  },
  {
    id: "minimax",
    defaultThinking: "max",
    name: "MiniMax",
    protocol: "anthropic",
    description: "MiniMax 的 Anthropic 兼容接口",
    suggestedId: "minimax",
    endpoints: [
      { id: "cn", label: "国内站", baseUrl: "https://api.minimax.cn/anthropic" },
      { id: "intl", label: "国际站", baseUrl: "https://api.minimax.io/anthropic" },
    ],
    recommendedModels: ["MiniMax-M4", "MiniMax-M3.1-Flash"],
  },
  {
    id: "custom-anthropic",
    name: "自定义 Anthropic 兼容",
    protocol: "anthropic",
    description: "任意 Anthropic Messages API 兼容的服务，通过本地 Claude Code 运行",
    suggestedId: "my-claude",
    endpoints: [{ id: "custom", label: "自定义", baseUrl: "" }],
    recommendedModels: [],
    custom: true,
  },
  {
    id: "openai",
    name: "OpenAI API Key",
    protocol: "openai",
    description: "用按量计费的 OpenAI API Key 运行 codex，与 ChatGPT 账号登录的官方 codex 并存",
    suggestedId: "openai-api",
    endpoints: [{ id: "default", label: "官方", baseUrl: "https://api.openai.com/v1" }],
    recommendedModels: [],
  },
  {
    id: "custom-openai",
    name: "自定义 OpenAI 兼容",
    protocol: "openai",
    description: "支持 Responses API 的 OpenAI 兼容服务（如中转），通过本地 codex 运行",
    suggestedId: "my-openai",
    endpoints: [{ id: "custom", label: "自定义", baseUrl: "" }],
    recommendedModels: [],
    custom: true,
  },
  {
    id: "custom-acp",
    name: "自定义 ACP agent",
    protocol: "acp",
    description: "通过 Agent Client Protocol 接入的任意本地 agent",
    suggestedId: "my-acp",
    endpoints: [{ id: "custom", label: "自定义", baseUrl: "" }],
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

export const PROTOCOL_LABELS: Record<Protocol, string> = {
  anthropic: "Anthropic 兼容 · Claude Code",
  openai: "OpenAI 兼容 · Codex",
  acp: "ACP agent",
};

/** Provider IDs Paseo ships with. Plugin-provided IDs are read from the daemon at runtime. */
export const BUILTIN_PROVIDER_IDS = ["claude", "codex", "copilot", "opencode", "pi", "omp", "acp"];
