用表单管理 Paseo 的自定义 Provider，不用手写 `config.json`。添加第三方模型服务、测试连接、选择模型，然后像内置 Provider 一样使用。

## 工作原理

每个自定义 Provider 都是 Paseo 配置中 `agents.providers` 下的一个条目。agent 仍由本机的 Claude Code 或 codex 运行，所以权限模式、工具调用和会话恢复都和官方 Provider 一样。服务地址和 API Key 只传给这个 Provider 自己的进程，不会改动你本机 Claude Code 和 codex 的登录状态和配置文件。

| 服务类型 | 运行方式 | 要求 |
| --- | --- | --- |
| Anthropic 兼容 | Claude Code（`claude`） | 服务提供 Anthropic Messages 接口 |
| OpenAI 兼容 | codex | 服务支持 Responses API；只支持 Chat Completions 的服务无法用于 codex |
| ACP agent | 你指定的命令 | 任意 Agent Client Protocol agent |

内置 DeepSeek、Kimi、智谱 GLM、通义千问（阿里云百炼）、MiniMax 和 OpenAI API Key 模板，每种类型也都可以自定义。

## 功能

- 测试连接：检查本地 CLI 是否安装、Key 是否有效，不消耗 token；另有单独的按钮用默认模型发一条真实请求（会计费）。服务商提供模型列表时，每个模型会显示上下文大小和输出上限，可以一键加入。
- 模型：拖动调整模型在 agent 模型菜单中的顺序，设置默认模型，并为每个模型设置上下文大小；Claude Code 还可以设置输出上限。新加的模型先按 codex 自带的目录预填，其次按 [models.dev](https://models.dev)，都查不到时用 128K 上下文、16K 输出。CLI 每个会话各只接受一个值，因此实际生效的是该 Provider 已设置值中的最小值。
- 思考强度和辅助模型：选择这个 Provider 可用的思考强度档位，并把子代理和后台任务指向服务商实际提供的模型。
- 用量查询（可选，默认关闭）：在 Provider 卡片和侧边栏面板中显示账户余额，使用 CC Switch 风格的脚本，提供通用、NewAPI 和 Sub2API 模板。
- 侧边栏面板：侧边栏底部的 Custom Provider 入口可以打开面板，用来启停 Provider 或跳转到它的设置。
- 启用、停用、复制、删除，以及 JSON 导入导出。除非你确认，否则导出不包含凭证。手写的条目以只读方式列出，纳入管理后才能编辑。
- 界面跟随 Paseo 的语言设置，支持英文和简体中文。

## 数据与安全

API Key 存放在 Paseo `config.json` 中对应 Provider 的 `env` 里，和 Paseo 官方文档的做法一致。插件通过 daemon 的配置接口写入，改动无需重载即可生效。已保存的密钥不会发送到 App，App 只能看到后四位。

已保存的密钥只属于保存时对应的服务。如果把 Provider 改为指向另一个 origin，必须重新填写密钥才能测试或保存。测试连接和用量查询只在同一 origin 内跟随重定向，凭证不会发往其它主机。

用量查询的凭证（例如 NewAPI 访问令牌）保存在 Paseo 主目录下的 `plugin-data/custom-providers/secrets.json`，仅所有者可读，也不会注入任何 CLI 的环境变量。查询脚本只负责描述请求和读取 JSON 响应：它运行在独立的上下文中，不能联网或访问文件，执行时间上限为 1 秒，请求由插件发出。

测试连接和用量查询会从 daemon 所在机器向你配置的地址发送请求。

为了预填模型的上下文和输出上限，daemon 每天最多下载一次公开目录 `https://models.dev/api.json`，并在 `plugin-data/custom-providers/models-dev.json` 保存精简后的副本。整个目录下载到本地后再查找，不会发送模型名、地址或密钥。没有网络时使用上次的副本或默认值。

## 要求

Paseo 0.18.2 或更高版本；daemon 所在机器需安装对应类型使用的 Claude Code 或 codex。
