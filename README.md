# Custom Provider（Paseo 插件）

用图形界面管理 Paseo 的自定义 Provider：把 DeepSeek、Kimi、智谱 GLM、通义千问、MiniMax，或任意 Anthropic / OpenAI 兼容的模型服务接入 Paseo，通过本机的 Claude Code 或 codex 运行。

```bash
paseo plugin install github:laoyu103/paseo-custom-provider
```

需要 Paseo 0.18.2 或更高版本，并在 设置 → 插件 中打开"启用插件"。

- **使用文档**：[docs/usage.md](docs/usage.md)
- **需求与设计决策**：[docs/requirements.md](docs/requirements.md)

## 功能

- 预设服务商模板，添加时一次选好，自动填写地址、环境变量、推荐模型和思考强度
- 测试连接：检查本地 CLI、Key 是否有效，并拉取服务商的模型列表；真实请求单独一个按钮发送
- 模型、思考强度、辅助模型（子代理、后台任务）配置
- 启用、停用、复制、删除；手写的 `config.json` 条目可以纳入管理
- 导入、导出 JSON，默认不含密钥

## 开发

```bash
npm install
npm run typecheck                    # 分别检查客户端（tsconfig.json）和服务端（tsconfig.server.json）
paseo plugin install "$PWD"          # 首次安装（本地目录安装）
paseo plugin reload custom-providers # 改动后重新加载
paseo plugin logs custom-providers
```

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `index.server.ts` | 注册 RPC |
| `server/service.ts` | 列表、保存、删除、启停、纳入管理、导入导出；通过 `paseo.config.get/patch` 读写 Paseo 配置 |
| `server/entry.ts` | 托管 Provider 与 `agents.providers` 条目之间的转换（生成 / 解析） |
| `server/connection-test.ts` | 测试连接（本地 CLI、模型列表）和测试请求 |
| `server/models-dev.ts` | 下载并缓存 models.dev 目录，按模型 ID 查上下文和输出上限 |
| `server/state.ts` | 插件状态文件（`$PASEO_HOME/plugin-data/custom-providers/state.json`，不含密钥） |
| `shared/` | Zod 类型、RPC 契约、服务商模板 |
| `index.client.tsx`、`client/` | 设置页、独立页面、Command Center 入口和界面组件 |
