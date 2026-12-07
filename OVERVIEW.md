Manage custom Paseo providers from a form instead of editing `config.json` by hand. Add a third-party model service, test the connection, pick its models, and use it like any built-in provider.

## How it works

Each custom provider is an entry under `agents.providers` in Paseo's config. The agent still runs through your local Claude Code or codex CLI, so permission modes, tools, and session resume work as they do for the official providers. The service URL and API key are passed only to that provider's process. Your own Claude Code and codex logins and config files are not changed.

| Service type | Runs through | Requirement |
| --- | --- | --- |
| Anthropic-compatible | Claude Code (`claude`) | The service offers an Anthropic Messages endpoint |
| OpenAI-compatible | codex | The service supports the Responses API. Chat Completions only services cannot be used with codex |
| ACP agent | Your command | Any Agent Client Protocol agent |

Templates are included for DeepSeek, Kimi, Zhipu GLM, Qwen (Alibaba Cloud Model Studio), MiniMax, and an OpenAI API key, plus custom entries for each type.

## Features

- Test connection: checks that the local CLI is installed, that the key is accepted, and sends one real request with the default model. When the service lists its models, you can add them with one tap.
- Auxiliary models: subagents and background tasks are pointed at a model the service actually has, such as `CLAUDE_CODE_SUBAGENT_MODEL` and the haiku, sonnet, and opus mappings for Claude Code, or `agents.default_subagent_model`, `review_model`, and the memory models for codex.
- Enable, disable, duplicate, and delete providers, and switch built-in providers on or off.
- Import and export as JSON. Exports leave out API keys unless you confirm otherwise. Import also accepts an `agents.providers` snippet from a Paseo `config.json`.
- Entries you wrote by hand are listed read-only until you choose to manage them with this plugin.

## Data and security

API keys are stored in the provider's `env` in Paseo's `config.json`, the same place Paseo's own documentation uses. The plugin writes through the daemon's config API, and changes apply without a reload. The plugin never sends a stored key to the app; the app only sees its last four characters. A list of the providers this plugin manages, without keys, is kept in `plugin-data/custom-providers/state.json` under the Paseo home directory.

The connection test sends requests from the daemon machine to the service URL you entered.

## Requirements

Paseo 0.18.2 or later, with Claude Code or codex installed on the daemon machine for the provider types you use. The plugin UI is in Simplified Chinese.
