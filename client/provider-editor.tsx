import { useRpc } from "@getpaseo/plugin/client";
import { Icon, SettingsSelect, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { builtinModelsRpc, saveRpc, testRpc } from "../shared/rpc";
import { findTemplate, PROTOCOL_LABELS, TEMPLATES, type ProviderTemplate } from "../shared/templates";
import {
  AuxModelsSchema,
  DEFAULT_CONTEXT_WINDOW,
  defaultThinking,
  PROVIDER_ID_PATTERN,
  THINKING_LEVELS,
  type AuxModels,
  type Protocol,
  type ProviderView,
  type StoredProvider,
  type TestResult,
  type TestStep,
  type Thinking,
} from "../shared/types";
import { Field, formatEnv, Input, joinCommand, parseEnv, splitCommand } from "./form-parts";
import {
  Body,
  Button,
  Card,
  Chip,
  Divider,
  errorMessage,
  ErrorText,
  Heading,
  IconButton,
  Panel,
  ProtocolAvatar,
  RADIUS,
  Row,
  Segmented,
  Spinner,
  tint,
  useColors,
  useLook,
} from "./primitives";
import { ModelList, parseContext, type ModelDraft } from "./model-list";
import { LIST_QUERY_KEY } from "./queries";
import { USAGE_QUERY_KEY } from "./usage-display";
import { UsagePanel, usageConfigFrom, usageDraftFrom, type UsageDraft } from "./usage-panel";

export type EditorTarget =
  | { kind: "new"; templateId: string }
  | { kind: "edit"; provider: ProviderView }
  | { kind: "duplicate"; provider: ProviderView };

interface Draft {
  id: string;
  label: string;
  templateId: string;
  endpointId: string;
  baseUrl: string;
  apiKey: string;
  models: ModelDraft[];
  defaultModel: string;
  aux: AuxModels;
  thinking: Thinking;
  envText: string;
  disallowedText: string;
  executable: string;
  acpText: string;
  enabled: boolean;
  usage: UsageDraft;
}

function uniqueId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let index = 2; ; index += 1) {
    const candidate = `${base}-${index}`;
    if (!taken.has(candidate)) return candidate;
  }
}

function templateThinking(template: ProviderTemplate): Thinking {
  const thinking = defaultThinking(template.protocol);
  const preferred = template.defaultThinking;
  if (!preferred || template.protocol === "acp") return thinking;
  const levels = thinking.levels.includes(preferred) ? thinking.levels : [...thinking.levels, preferred];
  const order = THINKING_LEVELS[template.protocol].map((level) => level.id);
  return { levels: order.filter((id) => levels.includes(id)), default: preferred };
}

function fromTemplate(template: ProviderTemplate, taken: ReadonlySet<string>): Draft {
  const endpoint = template.endpoints[0]!;
  return {
    id: uniqueId(template.suggestedId, taken),
    label: template.custom ? "" : template.name,
    templateId: template.id,
    endpointId: endpoint.id,
    baseUrl: endpoint.baseUrl,
    apiKey: "",
    models: template.recommendedModels.map((id) => ({ id, contextText: String(DEFAULT_CONTEXT_WINDOW) })),
    defaultModel: template.recommendedModels[0] ?? "",
    aux: AuxModelsSchema.parse(template.defaultAux ?? {}),
    thinking: templateThinking(template),
    envText: "",
    disallowedText: (template.disallowedTools ?? []).join(", "),
    executable: "",
    acpText: "",
    enabled: true,
    usage: usageDraftFrom(undefined),
  };
}

function fromProvider(provider: StoredProvider): Draft {
  return {
    id: provider.id,
    label: provider.label,
    templateId: provider.templateId,
    endpointId: provider.endpointId,
    baseUrl: provider.baseUrl,
    apiKey: "",
    models: provider.models.map((model) => ({
      id: model.id,
      ...(model.label ? { label: model.label } : {}),
      contextText: model.contextWindow ? String(model.contextWindow) : "",
    })),
    defaultModel: provider.defaultModel,
    aux: provider.aux,
    thinking: provider.thinking ?? defaultThinking(provider.protocol),
    envText: formatEnv(provider.extraEnv),
    disallowedText: provider.disallowedTools.join(", "),
    executable: provider.executable,
    acpText: joinCommand(provider.acpCommand),
    enabled: provider.enabled,
    usage: usageDraftFrom(provider.usage),
  };
}

function initialDraft(target: EditorTarget, taken: ReadonlySet<string>): Draft {
  if (target.kind === "new") return fromTemplate(findTemplate(target.templateId) ?? TEMPLATES[0]!, taken);
  const draft = fromProvider(target.provider);
  if (target.kind === "edit") return draft;
  return { ...draft, id: uniqueId(`${target.provider.id}-copy`, taken), label: `${target.provider.label} 副本` };
}

const STEP_LOOK = {
  ok: { icon: "CircleCheck", tone: "statusSuccess" },
  failed: { icon: "CircleX", tone: "statusDanger" },
  skipped: { icon: "CircleMinus", tone: "foregroundMuted" },
} as const;

function StepRow({ step }: { step: TestStep }) {
  const colors = useColors();
  const look = STEP_LOOK[step.status];
  return (
    <Row gap={10} style={{ alignItems: "flex-start" }}>
      <View style={{ paddingTop: 1 }}>
        <Icon name={look.icon} size={18} color={colors[look.tone]} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Body size={13}>{step.title}</Body>
        <Body muted size={12} selectable>
          {step.detail}
        </Body>
      </View>
    </Row>
  );
}

function TestArea({
  pending,
  result,
  existing,
  onAddModel,
}: {
  pending: boolean;
  result: TestResult | null;
  existing: Set<string>;
  onAddModel(id: string): void;
}) {
  const colors = useColors();
  const fetched = result?.models.filter((id) => !existing.has(id)) ?? [];
  const passed = result?.steps.every((step) => step.status !== "failed") ?? false;
  return (
    <View
      style={{
        borderRadius: RADIUS.control + 2,
        padding: 14,
        gap: 12,
        backgroundColor: result ? tint(passed ? colors.statusSuccess : colors.statusDanger, 0.06) : colors.surface0,
        borderWidth: 1,
        borderColor: result ? tint(passed ? colors.statusSuccess : colors.statusDanger, 0.3) : colors.border,
      }}
    >
      {pending ? (
        <Row gap={10}>
          <Spinner />
          <Body muted size={12}>
            正在检查本地 CLI、鉴权和真实请求……
          </Body>
        </Row>
      ) : result ? (
        <>
          {result.steps.map((step) => (
            <StepRow key={step.id} step={step} />
          ))}
          {fetched.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Divider />
              <Body muted size={12}>
                服务商返回了 {result.models.length} 个模型，点击加入列表：
              </Body>
              <Row wrap gap={6}>
                {fetched.map((id) => (
                  <Chip key={id} icon="Plus" label={id} onPress={() => onAddModel(id)} />
                ))}
              </Row>
            </View>
          ) : null}
        </>
      ) : (
        <Body muted size={12}>
          检查本地 CLI 是否安装、Key 是否有效，并用默认模型发一条真实请求。成功后会列出服务商提供的模型。
        </Body>
      )}
    </View>
  );
}

function ThinkingPanel({
  protocol,
  thinking,
  onChange,
}: {
  protocol: Exclude<Protocol, "acp">;
  thinking: Thinking;
  onChange(thinking: Thinking): void;
}) {
  const all = THINKING_LEVELS[protocol];
  const selected = new Set(thinking.levels);
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    const levels = all.map((level) => level.id).filter((level) => next.has(level));
    const fallback = levels.includes(thinking.default) ? thinking.default : (levels[Math.floor(levels.length / 2)] ?? "");
    onChange({ levels, default: fallback });
  };
  return (
    <Panel
      icon="Brain"
      title="思考强度"
      description={
        protocol === "openai"
          ? "新建 agent 时可选的 reasoning_effort 档位，只勾选服务商支持的档位"
          : "新建 agent 时可选的 Claude Code effort 档位"
      }
    >
      <Field label="可选档位">
        <Row wrap gap={6}>
          {all.map((level) => (
            <Chip
              key={level.id}
              icon={selected.has(level.id) ? "Check" : undefined}
              label={level.label}
              selected={selected.has(level.id)}
              onPress={() => toggle(level.id)}
            />
          ))}
        </Row>
      </Field>
      {thinking.levels.length > 0 ? (
        <Field label="默认档位">
          <Segmented
            value={thinking.default}
            options={all.filter((level) => selected.has(level.id)).map((level) => ({ value: level.id, label: level.label }))}
            onChange={(value) => onChange({ ...thinking, default: value })}
          />
        </Field>
      ) : (
        <Body muted size={12}>
          未勾选任何档位：agent 中不显示思考强度，使用 CLI 的默认值。
        </Body>
      )}
    </Panel>
  );
}

export function ProviderEditor({
  target,
  takenIds,
  onClose,
}: {
  target: EditorTarget;
  takenIds: ReadonlySet<string>;
  onClose(): void;
}) {
  const { layout } = useLook();
  const colors = useColors();
  const toast = useToast();
  const queryClient = useQueryClient();
  const save = useRpc(saveRpc);
  const test = useRpc(testRpc);
  const builtinModels = useRpc(builtinModelsRpc);
  const editing = target.kind === "edit" ? target.provider : null;
  const otherIds = useMemo(() => {
    const ids = new Set(takenIds);
    if (editing) ids.delete(editing.id);
    return ids;
  }, [takenIds, editing]);
  const [draft, setDraft] = useState<Draft>(() => initialDraft(target, otherIds));
  const [newModel, setNewModel] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const template = findTemplate(draft.templateId) ?? TEMPLATES[0]!;
  const protocol = template.protocol;
  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  const env = parseEnv(draft.envText);
  const idError = !PROVIDER_ID_PATTERN.test(draft.id)
    ? "只能用小写字母、数字和连字符，且以字母开头"
    : otherIds.has(draft.id)
      ? "该 ID 已被占用"
      : null;
  const keyStored = editing?.keyHint ?? null;
  const modelIds = new Set(draft.models.map((model) => model.id));
  const catalog = useQuery({
    queryKey: ["custom-providers", "builtin-models", protocol, draft.executable.trim()],
    queryFn: () => builtinModels({ protocol, executable: draft.executable.trim() }),
    enabled: protocol === "openai",
    staleTime: 10 * 60_000,
  });
  const builtin = useMemo(
    () => new Map((catalog.data?.models ?? []).map((model) => [model.id, model.contextWindow] as const)),
    [catalog.data],
  );
  // Once codex's catalog arrives, models it does not know and that have no size get the default.
  // Runs once per editor, so a size the user clears afterwards stays cleared.
  const filledDefaults = useRef(false);
  useEffect(() => {
    if (filledDefaults.current || !catalog.data) return;
    filledDefaults.current = true;
    setDraft((current) => ({
      ...current,
      models: current.models.map((model) =>
        model.contextText || builtin.has(model.id) ? model : { ...model, contextText: String(DEFAULT_CONTEXT_WINDOW) },
      ),
    }));
  }, [catalog.data, builtin]);
  const contextError = draft.models.some((model) => Number.isNaN(parseContext(model.contextText)))
    ? "上下文大小格式不对：填 token 数，例如 128000、128k、1m"
    : null;

  const changeEndpoint = (endpointId: string) => {
    const endpoint = template.endpoints.find((item) => item.id === endpointId);
    if (endpoint) update({ endpointId, baseUrl: endpoint.baseUrl || draft.baseUrl });
    setTestResult(null);
  };

  const addModel = (id: string) => {
    const trimmed = id.trim();
    if (!trimmed || modelIds.has(trimmed)) return;
    setDraft((current) => ({
      ...current,
      models: [...current.models, { id: trimmed, contextText: builtin.has(trimmed) ? "" : String(DEFAULT_CONTEXT_WINDOW) }],
      defaultModel: current.defaultModel || trimmed,
    }));
  };

  const removeModel = (id: string) => {
    setDraft((current) => {
      const models = current.models.filter((model) => model.id !== id);
      const clear = (value: string) => (value === id ? "" : value);
      const aux = Object.fromEntries(Object.entries(current.aux).map(([key, value]) => [key, clear(value)])) as AuxModels;
      return {
        ...current,
        models,
        aux,
        defaultModel: current.defaultModel === id ? (models[0]?.id ?? "") : current.defaultModel,
      };
    });
  };

  const testing = useMutation({
    mutationFn: () =>
      test({
        protocol,
        templateId: draft.templateId,
        endpointId: draft.endpointId,
        baseUrl: draft.baseUrl,
        apiKey: draft.apiKey || undefined,
        existingId: editing?.id ?? null,
        model: draft.defaultModel,
        executable: draft.executable.trim(),
      }),
    onSuccess: setTestResult,
    onError: (error) => toast.error(errorMessage(error)),
  });

  const saving = useMutation({
    mutationFn: () => {
      if (env.error) throw new Error(`额外环境变量：${env.error}`);
      return save({
        originalId: editing?.id ?? null,
        id: draft.id.trim(),
        label: draft.label.trim() || draft.id.trim(),
        templateId: draft.templateId,
        endpointId: draft.endpointId,
        protocol,
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim() || undefined,
        models: draft.models.map((model) => {
          const contextWindow = parseContext(model.contextText);
          return {
            id: model.id,
            ...(model.label ? { label: model.label } : {}),
            ...(contextWindow !== undefined && !Number.isNaN(contextWindow) ? { contextWindow } : {}),
          };
        }),
        defaultModel: draft.defaultModel,
        aux: draft.aux,
        thinking: draft.thinking,
        extraEnv: env.env,
        disallowedTools: draft.disallowedText
          .split(/[,，\s]+/)
          .map((tool) => tool.trim())
          .filter(Boolean),
        executable: draft.executable.trim(),
        acpCommand: splitCommand(draft.acpText),
        enabled: draft.enabled,
        ...(protocol !== "acp" ? { usage: usageConfigFrom(draft.usage) } : {}),
        usageSecrets: { apiKey: draft.usage.apiKey, accessToken: draft.usage.accessToken },
      });
    },
    onSuccess: async ({ provider }) => {
      await queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY });
      await queryClient.invalidateQueries({ queryKey: USAGE_QUERY_KEY });
      toast.show(
        provider.status === "needs_key" ? `已保存 ${provider.label}，填写密钥后才会生效` : `已保存并应用 ${provider.label}`,
        { variant: provider.status === "needs_key" ? "warning" : "success" },
      );
      onClose();
    },
  });

  const modelOptions = [
    { label: "跟随默认模型", value: "" },
    ...draft.models.map((model) => ({ label: model.id, value: model.id })),
  ];
  const auxSelect = (key: keyof AuxModels, label: string, hint: string) => (
    <SettingsSelect
      key={key}
      label={label}
      hint={hint}
      value={draft.aux[key]}
      options={modelOptions}
      onValueChange={(value) => update({ aux: { ...draft.aux, [key]: value } })}
    />
  );

  const title =
    target.kind === "edit" ? `编辑 ${target.provider.label}` : target.kind === "duplicate" ? "复制 Provider" : `添加 ${template.name}`;

  return (
    <View style={{ gap: 16 }}>
      <Row gap={12}>
        <IconButton icon="ArrowLeft" label="返回列表" onPress={onClose} />
        <ProtocolAvatar protocol={protocol} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Heading>{title}</Heading>
          <Body muted size={12} numberOfLines={1}>
            {template.custom ? PROTOCOL_LABELS[protocol] : `${template.name} · ${PROTOCOL_LABELS[protocol]}`}
          </Body>
        </View>
      </Row>

      <Panel icon="Link" title="连接" description={protocol === "acp" ? "ACP agent 的标识和启动命令" : "服务商地址和鉴权信息"}>
        {template.endpoints.length > 1 ? (
          <Field label="端点">
            <Segmented
              value={draft.endpointId}
              options={template.endpoints.map((item) => ({ value: item.id, label: item.label }))}
              onChange={changeEndpoint}
            />
          </Field>
        ) : null}
        <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 16 }}>
          <View style={{ flex: 1 }}>
            <Field label="ID" hint="Paseo 中的 Provider ID" error={idError}>
              <Input
                accessibilityLabel="Provider ID"
                value={draft.id}
                onChangeText={(id) => update({ id: id.toLowerCase() })}
                invalid={!!idError}
                mono
              />
            </Field>
          </View>
          <View style={{ flex: 1 }}>
            <Field label="显示名" hint="新建 agent 时在 Provider 列表中显示">
              <Input accessibilityLabel="显示名" value={draft.label} onChangeText={(label) => update({ label })} placeholder={draft.id} />
            </Field>
          </View>
        </View>
        {protocol === "acp" ? (
          <Field label="启动命令" hint="ACP agent 的完整启动命令，例如：gemini --acp">
            <Input accessibilityLabel="启动命令" value={draft.acpText} onChangeText={(acpText) => update({ acpText })} mono />
          </Field>
        ) : (
          <>
            <Field
              label="Base URL"
              hint={protocol === "openai" ? "通常以 /v1 结尾，服务商必须支持 Responses API" : "Anthropic Messages API 兼容地址"}
            >
              <Input
                accessibilityLabel="Base URL"
                value={draft.baseUrl}
                onChangeText={(baseUrl) => update({ baseUrl })}
                placeholder="https://"
                mono
              />
            </Field>
            <Field
              label="API Key"
              hint={
                keyStored
                  ? "留空表示保留已保存的密钥"
                  : target.kind === "duplicate"
                    ? "复制不会带上原来的密钥，请重新填写"
                    : "保存在 Paseo 的 config.json 中，只在启动这个 Provider 时注入"
              }
              trailing={keyStored ? <Body muted size={12}>已保存 ••••{keyStored}</Body> : undefined}
            >
              <Input
                accessibilityLabel="API Key"
                value={draft.apiKey}
                onChangeText={(apiKey) => update({ apiKey })}
                placeholder={keyStored ? `••••••••${keyStored}` : "sk-..."}
                secure
                mono
              />
            </Field>
            <Divider />
            <Field
              label="测试连接"
              trailing={
                <Button size="sm" icon="Activity" label={testResult ? "重新测试" : "测试连接"} busy={testing.isPending} onPress={() => testing.mutate()} />
              }
            >
              <TestArea pending={testing.isPending} result={testResult} existing={modelIds} onAddModel={addModel} />
            </Field>
          </>
        )}
      </Panel>

      {protocol !== "acp" ? (
        <Panel icon="Boxes" title="模型" description="点圆点设为默认模型；新建 agent 时按这里的顺序列出">
          {draft.models.length === 0 ? (
            <Body muted size={12}>
              还没有模型。先测试连接获取服务商的模型列表，或在下方手动添加。
            </Body>
          ) : (
            <ModelList
              models={draft.models}
              defaultModel={draft.defaultModel}
              builtin={builtin}
              onChange={(models) => update({ models })}
              onDefault={(id) => update({ defaultModel: id })}
              onRemove={removeModel}
            />
          )}
          {contextError ? (
            <ErrorText>{contextError}</ErrorText>
          ) : draft.models.length > 0 ? (
            <Body muted size={12}>
              {protocol === "openai" ? "codex" : "Claude Code"} 只能为整个会话设置一个上下文大小，实际使用已填写值中的最小值；留空表示使用 CLI 自带的值。拖动左侧手柄可调整模型顺序。
            </Body>
          ) : null}
          <Row gap={8}>
            <View style={{ flex: 1 }}>
              <Input accessibilityLabel="新模型 ID" value={newModel} onChangeText={setNewModel} placeholder="输入模型 ID 后添加" mono />
            </View>
            <Button
              icon="Plus"
              label="添加"
              disabled={!newModel.trim() || modelIds.has(newModel.trim())}
              onPress={() => {
                addModel(newModel);
                setNewModel("");
              }}
            />
          </Row>
        </Panel>
      ) : null}

      {protocol !== "acp" ? (
        <ThinkingPanel protocol={protocol} thinking={draft.thinking} onChange={(thinking) => update({ thinking })} />
      ) : null}

      {protocol !== "acp" && draft.models.length > 0 ? (
        <Panel icon="Workflow" title="辅助模型" description="子代理和后台任务不一定用主模型，显式指定可避免请求服务商没有的官方模型">
          <View style={{ marginHorizontal: -4 }}>
            {auxSelect("subagent", "子代理默认模型", protocol === "anthropic" ? "CLAUDE_CODE_SUBAGENT_MODEL" : "agents.default_subagent_model")}
            {protocol === "anthropic" ? (
              <>
                {auxSelect("haiku", "Haiku · 后台小任务", "ANTHROPIC_DEFAULT_HAIKU_MODEL，标题生成等后台任务使用")}
                {auxSelect("sonnet", "Sonnet", "ANTHROPIC_DEFAULT_SONNET_MODEL")}
                {auxSelect("opus", "Opus", "ANTHROPIC_DEFAULT_OPUS_MODEL")}
              </>
            ) : (
              <>
                {auxSelect("review", "代码审查", "review_model，用于 /review")}
                {auxSelect("memoryExtract", "记忆提取", "memories.extract_model")}
                {auxSelect("memoryConsolidation", "记忆整合", "memories.consolidation_model")}
              </>
            )}
          </View>
        </Panel>
      ) : null}

      {protocol !== "acp" ? (
        <UsagePanel
          draft={draft.usage}
          onChange={(patch) => setDraft((current) => ({ ...current, usage: { ...current.usage, ...patch } }))}
          hints={editing?.usageSecretHints ?? { apiKey: null, accessToken: null }}
          provider={{ existingId: editing?.id ?? null, protocol, baseUrl: draft.baseUrl, apiKey: draft.apiKey }}
        />
      ) : null}

      <Panel
        icon="SlidersHorizontal"
        title="高级"
        description={protocol === "acp" ? "额外环境变量" : "额外环境变量、禁用工具、可执行文件路径"}
        onPressHeader={() => setShowAdvanced((value) => !value)}
        collapsed={!showAdvanced}
      >
        <Field label="额外环境变量" hint="每行一个 KEY=VALUE，会覆盖模板的默认值" error={env.error}>
          <Input
            accessibilityLabel="额外环境变量"
            value={draft.envText}
            onChangeText={(envText) => update({ envText })}
            placeholder={"API_TIMEOUT_MS=3000000"}
            invalid={!!env.error}
            multiline
            mono
          />
        </Field>
        {protocol !== "acp" ? (
          <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 16 }}>
            <View style={{ flex: 1 }}>
              <Field label="禁用工具" hint="逗号分隔，例如 WebSearch, WebFetch">
                <Input
                  accessibilityLabel="禁用工具"
                  value={draft.disallowedText}
                  onChangeText={(disallowedText) => update({ disallowedText })}
                  mono
                />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="可执行文件" hint={`留空使用 PATH 中的 ${protocol === "anthropic" ? "claude" : "codex"}`}>
                <Input
                  accessibilityLabel="可执行文件"
                  value={draft.executable}
                  onChangeText={(executable) => update({ executable })}
                  placeholder={protocol === "anthropic" ? "claude" : "codex"}
                  mono
                />
              </Field>
            </View>
          </View>
        ) : null}
      </Panel>

      <Card>
        <View
          style={{
            flexDirection: layout.compact ? "column" : "row",
            alignItems: layout.compact ? "stretch" : "center",
            gap: 12,
            padding: 14,
          }}
        >
          <View style={{ flex: 1 }}>
            {saving.error ? (
              <ErrorText>{errorMessage(saving.error)}</ErrorText>
            ) : (
              <Row gap={8}>
                <Icon name="Info" size={14} color={colors.foregroundMuted} />
                <View style={{ flex: 1 }}>
                  <Body muted size={12}>
                    保存后立即写入 Paseo 配置，新建 agent 时即可选用
                  </Body>
                </View>
              </Row>
            )}
          </View>
          <Row gap={8} style={{ justifyContent: "flex-end" }}>
            <Button label="取消" onPress={onClose} />
            <Button
              variant="primary"
              icon="Check"
              label="保存并应用"
              busy={saving.isPending}
              disabled={!!idError || !!env.error || !!contextError}
              onPress={() => saving.mutate()}
            />
          </Row>
        </View>
      </Card>
    </View>
  );
}
