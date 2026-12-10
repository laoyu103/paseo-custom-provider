# Paseo 自定义 Provider 插件：第一版需求

## 1. 目标

用图形界面管理 Paseo 的自定义 Provider，让用户不用手写 `~/.paseo/config.json` 就能接入第三方模型服务商。

插件只负责生成和维护 `agents.providers` 条目。agent 实际运行仍走 Paseo 原生的 claude / codex 接入，功能和官方 Provider 完全一致：权限模式、工具调用、会话恢复都不受影响。

## 2. 运行原理

Paseo 的 Provider 是本地 agent CLI。自定义 Provider 启动的是本机的 claude 或 codex 进程，服务商地址和 Key 只注入这一个进程，不修改 CLI 自身的配置和登录状态。

| 接口协议 | 基础 Provider | 注入方式 |
| --- | --- | --- |
| Anthropic 兼容 | `extends: "claude"` | `env`：`ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`（或服务商要求的其它变量） |
| OpenAI 兼容（Responses API） | `extends: "codex"` | `command`：`codex -c model_provider=... -c model_providers.<id>.*`；Key 通过 `env` 传给 `env_key` 指定的变量 |
| ACP agent | `extends: "acp"` | `command`：用户填写的启动命令 |

已实测验证（2026-12-07，Paseo 0.19.3，codex 0.174.0）：

- codex 用 `-c` 注入自定义服务商后，Paseo 能正常列出模型、建 agent、执行工具调用。
- 官方 codex 的 `~/.codex/auth.json` 没有变化。codex 只会往 `~/.codex/config.toml` 追加新目录的项目信任记录，这和官方 codex 的行为相同。
- codex 0.174 已不支持 `wire_api = "chat"`，只能接支持 Responses API 的服务商。
- Paseo 启动 codex 的参数是 `[...command 里的参数, "app-server"]`，所以 `-c` 参数要放在 `command` 中。

## 3. 功能（第一版）

### 3.1 Provider 列表

- 显示本插件管理的 Provider：名称、协议、Base URL、模型数、启用状态、缺少密钥的提示。
- 显示 `agents.providers` 里本插件管理之外、但带 `extends` 的自定义条目。这些条目只读，可以"纳入管理"。
- ~~"内置 Provider"开关区域~~：已删除。它和 Paseo 自带的 设置 → Providers 开关写的是同一个字段（`agents.providers.<id>.enabled`），后者还能列出插件提供的 Provider、显示安装状态和版本，没必要重复。新建时的 ID 冲突检查改为读取 Paseo 的 Provider 列表，内置和插件提供的 ID 都不能占用。
- 只覆盖已有 Provider 设置的条目（比如 `deepseek-harness-native: {enabled: true}`）不在列表中显示，也不修改。
- 每个条目支持编辑、复制、启用 / 停用、删除（删除需二次确认）。

### 3.2 新增 / 编辑表单

- **模板**：选择后自动填好协议、Base URL 和环境变量名。国内 / 国际站可切换（见第 4 节）。
- **ID**：校验 `^[a-z][a-z0-9-]*$`，不能和已有 Provider 重名。
- **显示名**、**Base URL**。
- **API Key**：输入时打码。编辑时只显示后 4 位，留空表示不修改。
- **模型**：从测试连接拉取的列表里勾选，也可以手动添加；必须指定一个默认模型。
- **思考强度**：勾选 agent 里可选的档位，并指定默认档位。设置对所有模型生效，保存时写进每个模型的 `thinkingOptions`。
  - Claude Code 可选 low / medium / high / xhigh / max。不提供 off，因为 Paseo 只允许 Anthropic 官方模型关闭思考。
  - codex 可选 minimal / low / medium / high / xhigh / max / ultra，原样传给 `reasoning_effort`。
  - 默认值：Claude 为 low 到 max 全部启用，默认 high；codex 为 low 到 xhigh，默认 medium。DeepSeek、Kimi、GLM、MiniMax 模板按各家文档的建议默认 max。
  - 已实测：选 high 新建 agent 后，codex 会话日志里记录的是 `effort: high`。
- **辅助模型**：子代理、后台任务等不一定使用主模型，可能请求服务商没有的官方模型名。插件对这些位置一律**显式写入**，默认值为主模型，用户可以改成服务商的其它模型（比如更便宜的）。显式写入还能防止用户全局配置里的官方模型名被继承过来。
  - **Codex**：通过 `command` 里的 `-c` 注入。以下 4 个配置项已在 codex 0.174 程序中确认存在：
    | 表单字段 | codex 配置项 | 用途 |
    | --- | --- | --- |
    | 子代理默认模型 | `agents.default_subagent_model` | 派生子代理时使用。子代理文件里写明的模型或派生时显式指定的模型优先 |
    | 代码审查模型 | `review_model` | `/review` |
    | 记忆提取模型 | `memories.extract_model` | 单个会话的记忆提取 |
    | 记忆整合模型 | `memories.consolidation_model` | 全局记忆整合 |
    - 只在"高级"里展示后 3 项，默认跟随主模型。表单上只突出"子代理默认模型"。
    - 子代理的推理强度（`agents.default_subagent_reasoning_effort`）第一版不设置。
  - **Claude**：Claude Code 的后台小任务默认调用 haiku，子代理按 sonnet / opus / haiku 别名选模型，需要通过环境变量映射到服务商的模型。具体变量名实现时核实。
- **高级**：额外环境变量、禁用工具（`disallowedTools`）、自定义可执行文件路径、Codex 的 `wire_api`（固定为 `responses`，只做展示）。

### 3.3 测试连接

由插件服务端执行，Key 不经过客户端。逐项显示 ✅ / ❌ 和原因：

1. **本地 CLI**：检查 claude / codex 是否安装，以及版本号。
2. **鉴权与模型列表**：`GET {baseUrl}/models`。401 / 403 时提示 Key 无效；成功时把模型列表回填到表单。
3. **真实请求**（单独的"发送测试请求"按钮，会计费，不随测试连接自动发送）：
   - Anthropic 兼容：`POST /v1/messages`，发一条最小消息。
   - OpenAI 兼容：`POST /responses`，**使用流式请求**，格式和 codex 一致。实测发现部分中转会拒绝非流式的简单请求。
   - Responses 失败但 `POST /chat/completions` 成功时，提示"该服务商不支持 Responses API，codex 无法使用"。

### 3.4 导入 / 导出

- **导出**：插件自己的 JSON 格式（带 `version` 字段），可以导出全部或选中的 Provider。默认不含 Key；勾选"包含密钥"时需要二次确认。
- **导入**：
  - 插件导出的文件；
  - 直接粘贴 Paseo 原生的 `agents.providers` 片段。
- ID 冲突时逐个选择：跳过 / 覆盖 / 改名。
- 缺 Key 的条目标为"待填写密钥"。补齐之前不写入 Paseo 配置，只保存在插件设置里。

## 4. 预设模板

模板中的 Base URL 和环境变量名，实现前要逐个对照服务商官方文档核实。模板不写死模型名，模型由测试连接拉取；拉不到时用后备推荐列表。

**Anthropic 兼容**

| 模板 | 国内 | 国际 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/anthropic` | 同左 |
| Kimi（月之暗面） | `https://api.moonshot.cn/anthropic` | `https://api.moonshot.ai/anthropic` |
| 智谱 GLM | `https://open.bigmodel.cn/api/anthropic` | `https://api.z.ai/api/anthropic` |
| 通义千问（阿里云百炼） | `https://dashscope.aliyuncs.com/apps/anthropic` | `https://coding-intl.dashscope.aliyuncs.com/apps/anthropic` |
| MiniMax | `https://api.minimaxi.com/anthropic` | `https://api.minimax.io/anthropic` |
| 自定义 Anthropic 兼容 | 用户填写 | |

**OpenAI 兼容（Responses API）**

| 模板 | 说明 |
| --- | --- |
| OpenAI API Key | `https://api.openai.com/v1`，和 ChatGPT 账号登录的官方 codex 并存 |
| 自定义 OpenAI 兼容 | 中转服务等 |

ACP agent 不提供模板，作为"自定义"里的第三种协议。

## 5. 数据与安全

- **写配置的方式**：插件服务端调用 Paseo SDK 的 `paseo.config.patch()`，**不直接改 `config.json` 文件**。
  - daemon 负责校验（`ProviderOverrideSchema`）、写盘和即时生效，不需要 `paseo reload`。
  - 删除条目用 `removeProviders`。
  - 同一个条目的字段按顶层合并。要删掉某个字段（比如去掉 `command`）时，先删除整个条目再重新写入。
  - 读配置用 `paseo.config.get()`，只在服务端调用，因为返回结果里有明文 `env`。
- **Key 存储**：存在 Provider 条目的 `env` 里，也就是 `config.json`。这和 Paseo 官方文档的做法一致，`config.json` 权限为 600。
- **Key 不进客户端**：服务端返回给界面的数据里，Key 只保留后 4 位。
- **管理范围**：本插件管理的 Provider ID 清单和待填写密钥的草稿，存在插件设置里（`registerSettings`，`scope: "host"`）。插件只改清单里的条目。
- 导出默认去掉 Key。
- 日志里不打印 Key。

## 6. 界面

- **语言**：跟随 Paseo 的语言设置，英文为默认，简体中文时显示中文（为通过官方插件目录审核而改，审核要求默认截图为英文界面）。服务端返回的错误和测试结果也按客户端传来的语言生成。Provider ID、环境变量名等技术字段保持原样。
- **入口**：
  - Settings → Plugins → "自定义 Provider"（`addSettingsScreen`），这是主界面。
  - Command Center 加一条"添加自定义 Provider"，直接打开新增表单。
- 宽屏时列表和表单并排；手机或窄窗口时分两页。
- 只用 React Native 组件，颜色全部取自 `theme.colors`，支持深色主题。

## 7. 不在第一版范围

- token 用量统计和费用估算（第二版考虑：解析 codex / claude 的本地会话日志）。
- ~~服务商余额查询~~：已在后续版本实现。参考 CC Switch 的脚本格式，提供通用、NewAPI、Sub2API 三个模板，结果只显示在插件自己的界面里（Provider 卡片和侧边栏快捷面板），不接入 Paseo 的用量条（`registerUsageSource`）。详见使用文档"用量查询"一节。
- 系统钥匙串存储 Key。
- 为每个 Provider 设置独立的 `CODEX_HOME`。
- 除上述模板之外的服务商。

## 8. 实现时的核实结果（2026-12-07）

- **模板**：Base URL 和变量名已对照各家官方 Claude Code 文档核实，以 `shared/templates.ts` 为准。和最初设想不同的地方：
  - MiniMax 国内站是 `https://api.minimax.cn/anthropic`。
  - 通义千问按套餐分为三个端点：国内按量付费、国内 Coding Plan、国际 Coding Plan。
  - 鉴权统一用 `ANTHROPIC_AUTH_TOKEN`。智谱额外设置 `API_TIMEOUT_MS` 和 `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`。
- **Claude 辅助模型**：使用 `ANTHROPIC_DEFAULT_OPUS_MODEL`、`ANTHROPIC_DEFAULT_SONNET_MODEL`、`ANTHROPIC_DEFAULT_HAIKU_MODEL` 和 `CLAUDE_CODE_SUBAGENT_MODEL`。`ANTHROPIC_SMALL_FAST_MODEL` 已废弃，不使用。
- **Codex 辅助模型**：实测 `-c agents.default_subagent_model` 生效，子代理会话使用了指定模型和自定义服务商。
- **Auto-review**：实测审查子代理（guardian）走的是自定义服务商和主模型，不依赖 `codex-auto-review`，所以不需要提示。
- **`paseo.config.patch()`**：在插件服务端可用，改动即时生效。不过 daemon 会把 `env` 等字段深度合并，旧字段会残留，所以更新条目时先用 `removeProviders` 删除，再重新写入。
- **模型 label**：Paseo 要求每个模型都有 `label`，没填时用模型 ID。
- **插件设置**：服务端只能读、不能写，所以托管清单改为存放在插件自己的状态文件里。
- **版本要求**：`paseo plugin init` 生成的 `>=0.19.3` 会导致 0.18.2 的 App（当前的 app.paseo.sh）拒绝加载，已改为 `>=0.18.2`，并在 0.18.2 的 App 上验证通过。
- **界面布局**：列表和编辑表单不做并排，改为在同一页内切换，宽屏和窄屏一致。编辑页不显示模板下拉框，模板只在添加时选择一次。
- **界面风格**：分区卡片（图标 + 标题 + 说明）、状态胶囊、分段选择器、单选式默认模型、内联测试结果。颜色全部取自 Paseo 主题。`ProviderIcon` 在 0.18.2 的 App 中不存在，所以不可用时退回通用图标。

## 9. 原待核实清单（已完成）

- 各模板的 Base URL、鉴权变量名（`ANTHROPIC_AUTH_TOKEN` 还是 `ANTHROPIC_API_KEY`），以及是否需要 `API_TIMEOUT_MS` 等额外变量。
- Claude Code 辅助模型和子代理模型映射用的环境变量名。
- **Codex 的 Auto-review 模式**：Paseo 会为自定义 codex Provider 显示"Auto-review"权限模式。codex 文档没有提供审查模型的配置项，程序里可以看到 `auto_review_model_override`、`guardian_model_provider_id` 等字段，审查可能使用固定的官方模型（如 `codex-auto-review`）。需要实测：服务商没有对应模型时，这个模式会不会失败。会失败的话，在表单里给出提示。
- 上表 4 个 codex 配置项通过 `-c` 注入后是否生效：用会派生子代理的提示词实测。
- `paseo.config.patch()` 在插件服务端里的实际行为：是否即时生效，`removeProviders` 是否可用。
- 设置页 UI 组件（section / card / row / input / select / switch）的确切接口。

## 10. 官方插件目录审核（getpaseo/plugins#4774）的修改

- **英文截图**：`assets/screenshot.png`，在 Paseo 英文界面下截取添加 Provider 表单，使用示例数据，不含真实密钥，已裁掉含主机名的侧边栏；在 `paseo-plugin.json` 的 `media` 中引用。
- **更换服务地址需重新填写密钥**：编辑 Provider 时，如果 Base URL 的 origin 与保存时不同，保存和测试连接都要求重新填写 API Key（服务端强制，界面同步提示并禁用保存）。用量查询的已存凭证同样只发往保存时的查询地址。
- **重定向**：测试连接和用量查询的带凭证请求只在同一 origin 内跟随重定向，跨 origin 重定向直接停止。
