# Custom Provider 使用文档

Custom Provider 是一个 Paseo 插件，用图形界面管理 Paseo 的自定义 Provider。通过它可以把 DeepSeek、Kimi、智谱 GLM、通义千问、MiniMax，或者任意 Anthropic / OpenAI 兼容的模型服务接入 Paseo，不用手写 `config.json`。

## 工作原理

插件只负责把你填的信息写成 Paseo 配置里的 `agents.providers` 条目，agent 实际仍由本机的 CLI 运行：

| 服务商接口 | 实际运行的 CLI | 要求 |
| --- | --- | --- |
| Anthropic 兼容 | Claude Code（`claude`） | 服务商提供 Anthropic Messages 接口 |
| OpenAI 兼容 | codex | 服务商必须支持 **Responses API**。只支持 Chat Completions 的服务，codex 无法使用 |
| ACP agent | 你指定的命令 | 任意 Agent Client Protocol agent |

因此，权限模式、工具调用、会话恢复都和官方 Provider 完全一样。

服务商地址和 API Key 只注入到这个 Provider 启动的进程里，**不会修改**你本机 Claude Code / codex 的登录状态和配置文件（`~/.claude`、`~/.codex/auth.json`、`~/.codex/config.toml`）。官方 Provider 和自定义 Provider 可以同时使用、互不影响。

## 准备工作

1. **Paseo 0.18.2 或更高版本**：daemon 和 App 都要满足。
2. **开启插件功能**：在 Paseo 的 设置 → 插件 中打开"启用插件"。
3. **安装对应的 CLI**：在运行 daemon 的机器上安装好 `claude`（接 Anthropic 兼容服务时）或 `codex`（接 OpenAI 兼容服务时）。插件的"测试连接"会检查 CLI 是否已安装。
4. **准备服务商的 API Key 和接口地址**：用预设模板时，地址已经填好。

## 安装

在运行 daemon 的机器上执行：

```bash
paseo plugin install github:laoyu103/paseo-custom-provider
```

运行 `paseo plugin ls`，看到 `custom-providers` 的状态为 `running` 即安装成功。之后用 `paseo plugin update custom-providers` 更新。

如果要修改插件代码，改为从本地目录安装。本地安装的插件，改动后运行 `paseo plugin reload custom-providers` 即可生效：

```bash
git clone https://github.com/laoyu103/paseo-custom-provider.git
cd paseo-custom-provider
npm install
paseo plugin install "$PWD"
```

## 打开插件

插件界面跟随 Paseo 的语言设置（设置 → 通用 → 语言）：选简体中文时显示中文，其它语言显示英文。

有三种方式：

- **侧边栏底部的"Custom Provider"**：点击后弹出快捷面板，显示所有自定义 Provider 的状态。在面板里可以直接：
  - 用开关启用或停用某个 Provider；
  - 点击某个 Provider，直接打开它的编辑页；
  - 点"添加 Provider"或"管理全部"，进入完整管理页。

  有 Provider 还没填写密钥时，这一行右侧会显示数量提醒。不想显示这一行的话，可以在 设置 → 侧边栏 中隐藏。
- 设置 → 插件 → **Custom Provider**。
- 按 Ctrl+K（macOS 上是 Cmd+K）打开 Command Center，搜索"Custom Provider"或"自定义"：
  - **添加 Custom Provider**：直接进入模板选择。
  - **管理 Custom Provider**：打开管理页。

## 添加 Provider

### 1. 选择模板

点"添加 Provider"，按服务商选择模板：

- **Anthropic 兼容**：DeepSeek、Kimi（月之暗面）、智谱 GLM、通义千问（阿里云百炼）、MiniMax、自定义 Anthropic 兼容。
- **OpenAI 兼容**：OpenAI API Key、自定义 OpenAI 兼容（如中转服务）。
- **ACP agent**：自定义 ACP agent。

模板会预填接口地址、需要的环境变量、推荐模型和思考强度，之后都可以修改。模板只在添加时选择一次，编辑时不能再更换。

### 2. 连接

- **端点**：有多个端点的模板需要选一个，比如 Kimi 的国内站 / 国际站，通义千问的按量付费 / Coding Plan。
- **ID**：Paseo 中的 Provider ID，只能用小写字母、数字和连字符，并以字母开头。不能和 Paseo 内置或其它插件提供的 Provider 重名。
- **显示名**：新建 agent 时，在 Provider 列表里显示的名字。
- **Base URL**：服务商接口地址。OpenAI 兼容地址通常以 `/v1` 结尾。
- **API Key**：编辑时留空表示保留已保存的密钥。如果把 Base URL 改成了另一个域名（origin），必须重新填写 API Key 才能测试或保存，因为已保存的密钥只属于原来的服务。

### 3. 测试连接（建议每次都做）

点"获取模型列表"，插件会检查两项，不消耗 token：

1. **本地 CLI**：`claude` 或 `codex` 是否已安装，以及版本号。
2. **鉴权与模型列表**：Key 是否有效。服务商提供模型列表时，会把模型列出来。

需要确认 Key 能真正调用模型时，再点旁边的"发送测试请求"。它用默认模型发一条最小请求，**会计费**；思考模型可能先思考一段再回复，这部分也计费。OpenAI 兼容服务按 codex 的方式测试 Responses API；如果只有 Chat Completions 可用，会明确提示"codex 无法使用"。结果会追加在模型列表结果的下面。

测试成功后，服务商返回的模型会显示成一排按钮，名称后面是"上下文 / 输出上限"（比如 `deepseek-v4-pro 1M / 384K`）。数值按 1K = 1024 和 1K = 1000 各换算一次，取更整的那个：1048576 显示为 1M，131072 和 128000 都显示为 128K，1050000 显示为 1.05M，点一下即可加入模型列表。codex 类型的 Provider 没有输出上限设置，只有 models.dev 查得到时才显示输出上限。

### 4. 模型

- 列表中的模型就是新建 agent 时可选的模型，下拉列表按这里的顺序排列。拖动每行左侧的手柄可以调整顺序。
- 点圆点，可把该模型设为默认模型。
- 服务商不提供模型列表时，在下方输入模型 ID 手动添加。
- **上下文（token）**：模型的上下文窗口大小，决定对话多长时自动压缩。可以写 `128000`，也可以写 `128k`、`1m`。
  - codex 自带元数据的模型（如 gpt-6.2-sol）默认留空，使用 codex 自带的值，输入框里显示为"内置 500K"之类的提示。
  - 其它模型按 [models.dev](https://models.dev) 匹配模型 ID 预填，不区分大小写（中转常把 `MiniMax-M3.1-Flash` 写成 `minimax-m3.1-flash`）。带命名空间前缀的 ID（如 `openai/gpt-5`、`global:glm-5.3`）整体查不到时，会去掉前缀再查一次。
  - 同一个 ID 在多家服务商下数值不同时，优先用模板对应的服务商（比如 Kimi 国内站对应 `moonshotai-cn`），其次用模型原厂；都没有时，只有超过半数的服务商给出同一个值才采用。像 `auto` 这种在各家指代不同东西的 ID，会视为查不到。
  - models.dev 也查不到的模型填 **128000**。对目前常见的、上下文在 128K 以上的模型都安全，代价是对话压缩得早一些。
  - codex（`model_context_window`）和 Claude Code（`CLAUDE_CODE_AUTO_COMPACT_WINDOW`）都只能为整个会话设置一个值，所以实际生效的是这个 Provider 所有模型里**最小的那个值**。输出上限同理。
  - 留空且 codex 不认识的模型，codex 会按 272K 处理，并提示 "Model metadata ... not found"。这条提示不影响使用。
- **输出上限（token）**：只有 Claude Code 类型的 Provider 有这一栏，写入 `CLAUDE_CODE_MAX_OUTPUT_TOKENS`。按 models.dev 预填，查不到时填 **16384**。models.dev 里输出上限大于等于上下文的条目（照抄了上下文）视为未知。留空表示使用 Claude Code 自带的值。
- 预填只发生在加入模型时，之后可以随时修改，已保存的值不会被自动改动。

### 5. 思考强度

勾选新建 agent 时可选的档位，并指定默认档位。设置对这个 Provider 的所有模型生效。

| 类型 | 可选档位 | 说明 |
| --- | --- | --- |
| Claude Code | low / medium / high / xhigh / max | 不提供 off：Paseo 只允许 Anthropic 官方模型关闭思考 |
| codex | minimal / low / medium / high / xhigh / max / ultra | 原样传给 `reasoning_effort`，请只勾选服务商支持的档位 |

DeepSeek、Kimi、GLM、MiniMax 模板按各家官方文档的建议，默认用 max。

### 6. 辅助模型

子代理和后台任务不一定使用主模型。如果不指定，它们可能去请求服务商没有的官方模型名，导致失败。插件会**显式写入**这些模型，默认跟随主模型，你也可以改成服务商里更便宜的模型。

- **Claude Code**：子代理（`CLAUDE_CODE_SUBAGENT_MODEL`）、Haiku（后台小任务，如生成标题）、Sonnet、Opus。
- **codex**：子代理（`agents.default_subagent_model`）、代码审查（`review_model`）、记忆提取、记忆整合。

### 7. 用量查询（可选）

查询服务商的账户余额，结果显示在 Provider 卡片和侧边栏快捷面板中。默认关闭，打开右上角的开关即可启用。查询格式参考 CC Switch，提供三个预设模板：

| 模板 | 适用场景 | 需要填写 |
| --- | --- | --- |
| 通用模板 | 提供 `/user/balance` 接口的服务商，如 DeepSeek | API Key、请求地址都可留空，默认使用 Provider 自己的 |
| NewAPI | New API / One API 搭建的站点 | 请求地址（站点根地址）、访问令牌（站点 个人设置 → 安全设置 中生成）、用户 ID |
| Sub2API | Sub2API 中转，请求 `/v1/usage` | API Key、请求地址都可留空 |

其它设置：

- **超时时间**：单次查询最长等待的秒数，默认 10 秒。
- **自动查询间隔**：默认 5 分钟。打开插件页或侧边栏面板时，结果超过这个时间就会重新查询；设为 0 时只在点刷新按钮时查询。
- **提取器代码**：预设模板会自动填好，也可以按服务商的接口自己修改。改过之后，可以用"恢复模板代码"还原。
  - 代码返回 `{ request, extractor }`：`request` 描述请求的地址、方法和请求头；`extractor(response)` 从 JSON 响应中提取 `remaining`（余额）、`used` / `total`（已用 / 总额）、`planName`（套餐名）、`unit`（单位）、`isValid` / `invalidMessage`（账户是否有效）。
  - 代码里可以用 `{{baseUrl}}`、`{{apiKey}}`、`{{accessToken}}`、`{{userId}}` 这几个变量。

填好后点"测试脚本"，可以立即看到查询结果，例如"测试成功！[钱包余额] 余额 $76.49"。还可以展开原始响应，方便调试。

> 插件会自己发出查询请求，提取器代码只负责描述请求和解析结果：它运行在隔离的环境里，不能联网，不能读写文件，执行超过 1 秒会被中止。

### 8. 高级（可选）

- **额外环境变量**：每行一个 `KEY=VALUE`，会覆盖模板的默认值。
- **禁用工具**：用逗号分隔，例如 `WebSearch, WebFetch`。
- **可执行文件**：使用非 PATH 中的 `claude` / `codex` 时填写完整路径。

### 9. 保存

点"保存并应用"后，配置立即写入 Paseo 并生效，**不需要重启 daemon**。之后新建 agent 时，在 Provider 列表里选它，再选择模型和思考强度即可。

## 管理 Provider

列表中每张卡片显示状态、接口地址、模型数量、思考强度范围和密钥后四位。卡片上可以进行以下操作：

- **开关**：启用或停用。停用后新建 agent 时不再显示，配置仍然保留。
- **编辑**：修改任何设置。改 ID 时，旧条目会被自动清理。
- **复制**：以当前设置为基础新建一个 Provider。复制**不会**带上密钥，需要重新填写。
- **删除**：从 Paseo 配置中移除这个 Provider 和它的密钥。已在运行的 agent 不受影响。

状态说明：

| 状态 | 含义 |
| --- | --- |
| 已启用 | 可以正常使用 |
| 已停用 | 你手动停用的 |
| 待填写密钥 | 还没有 API Key，没有写入 Paseo 配置，点"填写密钥"补上即可 |
| 配置缺失 | 条目在 `config.json` 里被手动删掉了，打开编辑重新保存即可恢复 |

### 手写的条目

如果你在 `~/.paseo/config.json` 里手写过自定义 Provider（带 `extends` 字段），它们会出现在列表下方，以虚线卡片显示，插件只读、不修改。点"纳入管理"后才能在插件里编辑。

纳入管理时不会改动原条目；第一次在插件里保存后，才会按插件的格式重写。

## 导入与导出

- **导出**：选择要导出的 Provider，点"下载 JSON 文件"保存为 `paseo-custom-providers-<日期>.json`，也可以"复制 JSON"。移动端只能复制。默认**不含**密钥；勾选"包含密钥"需要二次确认，导出内容里的密钥是明文，请勿分享。
- **导入**：点"选择文件"选一个 .json 文件（读取后自动预览），或者粘贴 JSON 后点"预览"（移动端只能粘贴），支持以下内容：
  - 本插件导出的内容；
  - Paseo `config.json` 中的 `agents.providers` 片段，或整个 `config.json`（只会识别其中的自定义 Provider）。
- **ID 冲突**：逐个选择"跳过"、"覆盖"或"改名导入"。Paseo 内置和其它插件提供的 Provider 不能覆盖，只能改名导入。
- **没有密钥的条目**：导入后显示为"待填写密钥"，补上密钥后才会生效。

## 数据与安全

| 内容 | 位置 |
| --- | --- |
| Provider 配置和 API Key | `~/.paseo/config.json` 的 `agents.providers.<id>.env`，文件权限 600 |
| 插件管理的 Provider 清单和用量查询设置（**不含**密钥） | `~/.paseo/plugin-data/custom-providers/state.json`，权限 600 |
| 用量查询的凭证（NewAPI 访问令牌、单独填写的查询 API Key） | `~/.paseo/plugin-data/custom-providers/secrets.json`，权限 600。不会写进 `config.json`，也不会注入到 CLI 的环境变量 |

补充说明：

- 插件通过 Paseo daemon 的配置接口写入配置，由 daemon 负责校验和保存。
- 完整的 API Key 只在 daemon 一侧使用，App 界面上只能看到后四位。
- "测试连接"和用量查询的请求从 daemon 所在机器直接发往你填写的地址。
- **凭证只发往保存时的地址**：
  - 已保存的 API Key 只会发往保存时的 Base URL 所在域名；用量查询的已存凭证只会发往保存时的查询地址。改成别的域名后需要重新填写。
  - 测试连接和用量查询只在同一域名内跟随重定向；遇到跳转到其它域名的重定向会直接停止，不会把凭证带过去。
- 如果你用 dotfiles 仓库同步 `~/.paseo/config.json`，里面的密钥也会被一起同步。

## 常见问题

**Q：OpenAI 兼容服务测试提示"不支持 Responses API"。**
新版 codex 只支持 Responses API。这类只支持 Chat Completions 的服务无法通过 codex 使用，可以改用 Paseo 的 OpenCode Provider 接入。

**Q：保存后，新建 agent 时看不到这个 Provider。**
检查卡片状态是否为"已启用"。如果显示"待填写密钥"，说明缺少密钥，还没有写入配置。也可以到 设置 → Providers 确认它是否被关闭。

**Q：agent 报错找不到模型。**
确认模型 ID 和服务商文档一致，并检查"辅助模型"是否指向了服务商真实存在的模型。

**Q：codex 会改我的 `~/.codex/config.toml` 吗？**
自定义 Provider 默认和官方 codex 共用 `~/.codex` 目录。codex 第一次在某个目录启动时，会像平常一样写入该目录的项目信任记录（`[projects."..."] trust_level = "trusted"`）。服务商相关的设置只通过启动参数传入，不会写进这个文件，也不会改变官方 codex 的默认服务商和登录状态。

**Q：卸载插件后，已添加的 Provider 还在吗？**
在。它们是普通的 Paseo 配置条目，卸载插件不影响使用，只是不能再用插件界面管理。
