import { interpolate, type Lang, type Localized } from "../shared/i18n";

/** Every message the server returns to the app, in English and Chinese. `{{name}}` is a parameter. */
const MESSAGES = {
  // Connection test
  "test.timeout": { en: "Request timed out", zh: "请求超时" },
  "test.authFailed": {
    en: "Authentication failed (HTTP {{status}}): check the API key. {{body}}",
    zh: "鉴权失败（HTTP {{status}}）：请检查 API Key。{{body}}",
  },
  "test.notFound": {
    en: "Endpoint not found (HTTP 404): check the Base URL. {{body}}",
    zh: "接口不存在（HTTP 404）：请检查 Base URL。{{body}}",
  },
  "test.http": { en: "HTTP {{status}}: {{body}}", zh: "HTTP {{status}}：{{body}}" },
  "test.cli.title": { en: "Local CLI", zh: "本地 CLI" },
  "test.cli.missing": {
    en: "Cannot find or run {{command}}. Install it first. {{error}}",
    zh: "找不到或无法运行 {{command}}，请先安装。{{error}}",
  },
  "test.models.title": { en: "Authentication and model list", zh: "鉴权与模型列表" },
  "test.models.noList": {
    en: "This service has no model list ({{failure}}). Add models by hand.",
    zh: "该服务商不提供模型列表（{{failure}}），请手动添加模型。",
  },
  "test.models.found": { en: "Found {{count}} models", zh: "获取到 {{count}} 个模型" },
  "test.models.unreachable": { en: "Cannot reach {{url}}: {{error}}", zh: "无法访问 {{url}}：{{error}}" },
  "test.request.title": { en: "Real request", zh: "真实请求" },
  "test.request.messages": { en: "Real request (/v1/messages)", zh: "真实请求（/v1/messages）" },
  "test.request.responses": { en: "Real request (Responses API)", zh: "真实请求（Responses API）" },
  "test.request.reply": { en: "Model {{model}} replied: {{text}}", zh: "模型 {{model}} 回复：{{text}}" },
  "test.request.empty": { en: "(empty)", zh: "（空）" },
  "test.request.noBody": { en: "The response has no body", zh: "响应没有内容" },
  "test.request.serviceError": { en: "The service returned an error", zh: "服务商返回错误" },
  "test.request.noResponses": {
    en: "This service does not support the Responses API, so codex cannot use it (Chat Completions works). Use OpenCode for it instead. {{failure}}",
    zh: "该服务商不支持 Responses API，codex 无法使用（Chat Completions 可用）。可以改用 OpenCode 接入。{{failure}}",
  },
  "test.request.noModel": {
    en: "Add a model first, then test a real request.",
    zh: "请先添加一个模型，再测试真实请求。",
  },
  "test.request.authSkipped": { en: "Skipped because authentication failed.", zh: "鉴权未通过，已跳过。" },
  "test.acp": {
    en: "ACP agents need no connection test. Save and use it in Paseo.",
    zh: "ACP agent 不需要测试连接，保存后在 Paseo 中直接使用即可。",
  },
  "test.badUrl": { en: "Base URL must start with http:// or https://", zh: "Base URL 必须以 http:// 或 https:// 开头" },
  "test.noKey": { en: "Enter the API key first", zh: "请先填写 API Key" },
  "test.keyForNewOrigin": {
    en: "The Base URL now points to a different service. Enter its API key to test it; the saved key is only sent to {{origin}}.",
    zh: "Base URL 已指向其它服务，请填写它的 API Key 再测试；已保存的密钥只会发往 {{origin}}。",
  },
  "redirect.blocked": {
    en: "Stopped: the service redirected to another origin ({{to}}). Credentials are only sent to the configured address.",
    zh: "已停止：服务商重定向到了其它域名（{{to}}）。凭证只会发往配置的地址。",
  },

  // Provider validation and management
  "validate.acpCommand": { en: "Enter the ACP agent's launch command", zh: "请填写 ACP agent 的启动命令" },
  "validate.badUrl": { en: "Base URL must start with http:// or https://", zh: "Base URL 必须以 http:// 或 https:// 开头" },
  "validate.noModels": { en: "Add at least one model", zh: "请至少添加一个模型" },
  "validate.noDefault": { en: "Choose a default model", zh: "请选择默认模型" },
  "validate.badThinking": { en: "Unsupported thinking level: {{level}}", zh: "不支持的思考强度：{{level}}" },
  "validate.thinkingDefault": {
    en: "The default thinking level must be one of the enabled levels",
    zh: "默认思考强度必须是已启用的档位之一",
  },
  "provider.idTaken": { en: "ID \"{{id}}\" is already in use. Choose another.", zh: "ID「{{id}}」已存在，请换一个" },
  "provider.notFound": { en: "The provider no longer exists. Refresh and try again.", zh: "要编辑的 Provider 不存在，请刷新后重试" },
  "provider.keyForNewOrigin": {
    en: "The Base URL now points to a different service ({{origin}}). Enter its API key; the saved key stays with the previous service.",
    zh: "Base URL 已改为其它服务（{{origin}}），请重新填写 API Key；已保存的密钥只属于原来的服务。",
  },
  "provider.usageSecretForNewOrigin": {
    en: "The balance query now goes to a different address ({{origin}}). Enter its {{credential}} again; the saved one stays with the previous address.",
    zh: "用量查询已改为其它地址（{{origin}}），请重新填写{{credential}}；已保存的凭证只属于原来的地址。",
  },
  "provider.deleteManagedOnly": { en: "Only providers managed by this plugin can be deleted", zh: "只能删除本插件管理的 Provider" },
  "provider.toggleManagedOnly": { en: "Only providers managed by this plugin can be switched", zh: "只能启停本插件管理的 Provider" },
  "provider.alreadyManaged": { en: "This provider is already managed by this plugin", zh: "该 Provider 已由本插件管理" },
  "provider.cannotAdopt": {
    en: "Cannot read this entry. Only custom providers that extend claude, codex or acp can be managed.",
    zh: "无法识别该条目，只能纳入 extends 为 claude、codex 或 acp 的自定义 Provider",
  },
  "import.badJson": { en: "Not valid JSON", zh: "不是有效的 JSON" },
  "import.notObject": { en: "The top level of the JSON must be an object", zh: "JSON 顶层必须是对象" },
  "import.noProviders": { en: "The export has no providers list", zh: "导出文件缺少 providers 列表" },
  "import.nothing": { en: "No providers found to import", zh: "没有找到可导入的 Provider" },
  "import.unknownId": { en: "(unknown)", zh: "（未知）" },
  "import.renameTaken": { en: "The new ID \"{{id}}\" is also in use", zh: "新 ID「{{id}}」也已存在" },
  "import.cannotOverwrite": {
    en: "\"{{id}}\" is provided by Paseo or another plugin and cannot be overwritten. Import it under a new ID.",
    zh: "「{{id}}」是 Paseo 或其它插件提供的 Provider，不能覆盖，请改名导入",
  },
  "import.invalid": { en: "\"{{id}}\": {{problem}}", zh: "「{{id}}」：{{problem}}" },
  "state.invalid": { en: "The plugin state file is invalid: {{file}}", zh: "插件状态文件格式无效：{{file}}" },

  // Balance queries
  "usage.notEnabled": { en: "Balance query is off for this provider", zh: "该 Provider 未启用用量查询" },
  "usage.missing": { en: "Enter the {{what}}", zh: "请填写{{what}}" },
  "usage.field.baseUrl": { en: "request address", zh: "请求地址" },
  "usage.field.accessToken": { en: "access token", zh: "访问令牌" },
  "usage.field.userId": { en: "user ID", zh: "用户 ID" },
  "usage.field.apiKey": { en: "API key", zh: "API Key" },
  "usage.credentialOrigin": {
    en: "Refused: the saved credential belongs to {{allowed}}, but the script requests {{requested}}. Enter the credential for this address.",
    zh: "已拒绝：已保存的凭证只属于 {{allowed}}，但脚本请求的是 {{requested}}。请为这个地址重新填写凭证。",
  },
  "usage.emptyCode": { en: "The extractor code is empty", zh: "提取器代码为空" },
  "usage.scriptError": { en: "Script error: {{error}}", zh: "脚本执行出错：{{error}}" },
  "usage.noExtractor": { en: "The script returned no extractor function", zh: "脚本没有返回 extractor 函数" },
  "usage.readRequest": { en: "Cannot read request: {{error}}", zh: "读取 request 失败：{{error}}" },
  "usage.noRequest": { en: "The script returned no request", zh: "脚本没有返回 request" },
  "usage.badUrl": {
    en: "request.url must be an http(s) address, got: {{url}}",
    zh: "request.url 必须是 http(s) 地址，当前为：{{url}}",
  },
  "usage.timeout": { en: "Request timed out ({{seconds}} s)", zh: "请求超时（{{seconds}} 秒）" },
  "usage.requestFailed": { en: "Request failed: {{error}}", zh: "请求失败：{{error}}" },
  "usage.authFailed": { en: "Authentication failed (HTTP {{status}}). Check the credentials.", zh: "鉴权失败（HTTP {{status}}），请检查凭证" },
  "usage.notJson": { en: "HTTP {{status}}: the response is not JSON", zh: "HTTP {{status}}：响应不是 JSON" },
  "usage.extractorError": { en: "Extractor error: {{error}}", zh: "extractor 执行出错：{{error}}" },
  "usage.noResult": { en: "The extractor returned nothing", zh: "extractor 没有返回结果" },
  "usage.invalidAccount": { en: "Account is not valid", zh: "账户无效" },
} satisfies Record<string, Localized>;

export type MessageKey = keyof typeof MESSAGES;

export function message(lang: Lang, key: MessageKey, params?: Record<string, string | number>): string {
  return interpolate(MESSAGES[key][lang], params);
}

/** An Error whose text is already in the caller's language. */
export class UserError extends Error {
  constructor(lang: Lang, key: MessageKey, params?: Record<string, string | number>) {
    super(message(lang, key, params));
    this.name = "UserError";
  }
}
