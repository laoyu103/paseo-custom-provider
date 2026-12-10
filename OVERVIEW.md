Manage custom Paseo providers from a form instead of editing `config.json` by hand. Add a third-party model service, test the connection, pick its models, and use it like any built-in provider.

## How it works

Each custom provider is an entry under `agents.providers` in Paseo's config. The agent still runs through your local Claude Code or codex CLI, so permission modes, tools, and session resume work as they do for the official providers. The service URL and API key are passed only to that provider's process. Your own Claude Code and codex logins and config files are not changed.

| Service type | Runs through | Requirement |
| --- | --- | --- |
| Anthropic-compatible | Claude Code (`claude`) | The service offers an Anthropic Messages endpoint |
| OpenAI-compatible | codex | The service supports the Responses API. Services with only Chat Completions cannot be used with codex |
| ACP agent | Your command | Any Agent Client Protocol agent |

Templates are included for DeepSeek, Kimi, Zhipu GLM, Qwen (Alibaba Cloud Model Studio), MiniMax, and an OpenAI API key, plus custom entries for each type.

## Features

- Test connection: checks that the local CLI is installed and that the key is accepted, without spending tokens. A separate button sends one real, billed request with the default model. When the service lists its models, each one shows its context size and output limit, and you can add it with one tap.
- Models: drag to set their order in the agent model menu, choose the default, and set a context size per model, plus an output limit for Claude Code. New models are prefilled from codex's own catalog, then from [models.dev](https://models.dev), and otherwise get 128K context and 16K output. The CLIs accept one value of each per session, so the smallest value set on a provider applies.
- Thinking levels and auxiliary models: choose the reasoning levels offered for the provider, and point subagents and background tasks at models the service actually has.
- Balance query (optional, off by default): shows the account balance on the provider card and in a sidebar panel, using a CC Switch style script with General, NewAPI and Sub2API templates.
- Sidebar panel: a Custom Provider row in the sidebar footer opens a panel to switch providers on or off and jump to one's settings.
- Enable, disable, duplicate, delete, import and export as JSON. Exports leave out credentials unless you confirm otherwise. Entries you wrote by hand are listed read-only until you choose to manage them.
- The interface follows Paseo's language setting, in English or Simplified Chinese.

## Data and security

API keys are stored in the provider's `env` in Paseo's `config.json`, the same place Paseo's own documentation uses. The plugin writes through the daemon's config API, and changes apply without a reload. Stored keys never reach the app; it only sees their last four characters.

A saved key belongs to the service it was saved for. If you point a provider at a different origin, you must enter a new key before testing or saving. Connection tests and balance queries follow redirects only within the same origin, so credentials are not sent to another host.

Balance query credentials, such as a NewAPI access token, are kept in `plugin-data/custom-providers/secrets.json` under the Paseo home directory with owner-only permissions, and are not added to any CLI's environment. Balance scripts only describe the request and read the JSON response: they run in a separate context with no network or file access and a one second limit, and the plugin sends the request itself.

Connection tests and balance queries send requests from the daemon machine to the addresses you configure.

To prefill model limits, the daemon downloads the public catalog at `https://models.dev/api.json` at most once a day and keeps a compact copy in `plugin-data/custom-providers/models-dev.json`. The whole catalog is fetched and searched locally, so no model names, URLs or keys are sent. Without network access, the last copy or the defaults are used.

## Requirements

Paseo 0.18.2 or later, with Claude Code or codex installed on the daemon machine for the provider types you use.
