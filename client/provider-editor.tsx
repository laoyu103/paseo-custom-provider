import { useRpc } from "@getpaseo/plugin/client";
import { Icon, SettingsSelect, useToast } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { builtinModelsRpc, modelLimitsRpc, saveRpc, testRpc } from "../shared/rpc";
import { pick, type Lang } from "../shared/i18n";
import { findTemplate, PROTOCOL_LABELS, TEMPLATES, type ProviderTemplate } from "../shared/templates";
import { originOfUrl } from "../shared/url";
import {
  AuxModelsSchema,
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_OUTPUT,
  defaultThinking,
  PROVIDER_ID_PATTERN,
  THINKING_LEVELS,
  type AuxModels,
  type ModelLimits,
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
import { formatContext, ModelList, parseContext, type ModelDraft } from "./model-list";
import { LIST_QUERY_KEY } from "./queries";
import { useI18n } from "./strings";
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

function fromTemplate(template: ProviderTemplate, taken: ReadonlySet<string>, lang: Lang): Draft {
  const endpoint = template.endpoints[0]!;
  return {
    id: uniqueId(template.suggestedId, taken),
    label: template.custom ? "" : pick(template.name, lang),
    templateId: template.id,
    endpointId: endpoint.id,
    baseUrl: endpoint.baseUrl,
    apiKey: "",
    models: template.recommendedModels.map((id) => ({
      id,
      contextText: String(DEFAULT_CONTEXT_WINDOW),
      outputText: template.protocol === "anthropic" ? String(DEFAULT_MAX_OUTPUT) : "",
      autoFill: true,
    })),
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
      outputText: model.maxOutputTokens ? String(model.maxOutputTokens) : "",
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

function initialDraft(target: EditorTarget, taken: ReadonlySet<string>, lang: Lang, copyLabel: string): Draft {
  if (target.kind === "new") return fromTemplate(findTemplate(target.templateId) ?? TEMPLATES[0]!, taken, lang);
  const draft = fromProvider(target.provider);
  if (target.kind === "edit") return draft;
  return { ...draft, id: uniqueId(`${target.provider.id}-copy`, taken), label: copyLabel };
}

/** A catalog value the editor accepts as a size, or null. */
function usable(tokens: number | null | undefined): number | null {
  return tokens && Number.isInteger(tokens) && tokens >= 1_000 && tokens <= 100_000_000 ? tokens : null;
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
  pendingText,
  result,
  existing,
  detailFor,
  limitsUnavailable,
  onAddModel,
}: {
  /** What is running, or null when idle. Earlier results stay visible above it. */
  pendingText: string | null;
  result: TestResult | null;
  existing: Set<string>;
  /** "context / output" for a listed model, or undefined while the limits load. */
  detailFor(id: string): string | undefined;
  /** The models.dev catalog could not be read, so the sizes shown are defaults. */
  limitsUnavailable: boolean;
  onAddModel(id: string): void;
}) {
  const colors = useColors();
  const { t } = useI18n();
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
      {result ? (
        <>
          {result.steps.map((step) => (
            <StepRow key={step.id} step={step} />
          ))}
          {fetched.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Divider />
              <Body muted size={12}>
                {t("editor.fetchedModels", { count: result.models.length })}
              </Body>
              <Row wrap gap={6}>
                {fetched.map((id) => (
                  <Chip key={id} icon="Plus" label={id} detail={detailFor(id)} onPress={() => onAddModel(id)} />
                ))}
              </Row>
              {limitsUnavailable ? (
                <Body muted size={12}>
                  {t("editor.limitsUnavailable")}
                </Body>
              ) : null}
            </View>
          ) : null}
        </>
      ) : pendingText ? null : (
        <Body muted size={12}>
          {t("editor.testIntro")}
        </Body>
      )}
      {pendingText ? (
        <Row gap={10}>
          <Spinner />
          <Body muted size={12}>
            {pendingText}
          </Body>
        </Row>
      ) : null}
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
  const { t } = useI18n();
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
      title={t("editor.thinking")}
      description={
        protocol === "openai" ? t("editor.thinkingOpenai") : t("editor.thinkingAnthropic")
      }
    >
      <Field label={t("editor.thinkingLevels")}>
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
        <Field label={t("editor.thinkingDefault")}>
          <Segmented
            value={thinking.default}
            options={all.filter((level) => selected.has(level.id)).map((level) => ({ value: level.id, label: level.label }))}
            onChange={(value) => onChange({ ...thinking, default: value })}
          />
        </Field>
      ) : (
        <Body muted size={12}>
          {t("editor.thinkingNone")}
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
  const { t, lang } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const save = useRpc(saveRpc);
  const test = useRpc(testRpc);
  const builtinModels = useRpc(builtinModelsRpc);
  const lookupLimits = useRpc(modelLimitsRpc);
  const editing = target.kind === "edit" ? target.provider : null;
  const otherIds = useMemo(() => {
    const ids = new Set(takenIds);
    if (editing) ids.delete(editing.id);
    return ids;
  }, [takenIds, editing]);
  const [draft, setDraft] = useState<Draft>(() =>
    initialDraft(target, otherIds, lang, target.kind === "new" ? "" : t("editor.copySuffix", { name: target.provider.label })),
  );
  const [newModel, setNewModel] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const template = findTemplate(draft.templateId) ?? TEMPLATES[0]!;
  const protocol = template.protocol;
  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  const env = parseEnv(draft.envText);
  const idError = !PROVIDER_ID_PATTERN.test(draft.id)
    ? t("editor.idInvalid")
    : otherIds.has(draft.id)
      ? t("editor.idTaken")
      : null;
  const keyStored = editing?.keyHint ?? null;
  // A saved key belongs to the service it was saved for; another origin needs its own key.
  const originChanged =
    !!editing && !!keyStored && protocol !== "acp" && originOfUrl(draft.baseUrl) !== originOfUrl(editing.baseUrl);
  const keyError = originChanged && !draft.apiKey.trim() ? t("editor.keyNewOrigin") : null;
  const envError = env.badLine !== null ? t("editor.envLine", { line: env.badLine }) : null;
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
  const contextError = draft.models.some(
    (model) => Number.isNaN(parseContext(model.contextText)) || (protocol === "anthropic" && Number.isNaN(parseContext(model.outputText))),
  )
    ? t("editor.contextInvalid")
    : null;

  // Limits from models.dev for the listed and configured models. The key changes only when a model
  // is added or removed, not while its sizes are typed.
  const lookupIds = useMemo(
    () => [...new Set([...(testResult?.models ?? []), ...draft.models.map((model) => model.id)])].sort(),
    [testResult, draft.models],
  );
  const limitsQuery = useQuery({
    queryKey: ["custom-providers", "model-limits", draft.templateId, draft.endpointId, lookupIds.join("\n")],
    queryFn: async () => ({
      ids: lookupIds,
      ...(await lookupLimits({ ids: lookupIds, templateId: draft.templateId, endpointId: draft.endpointId })),
    }),
    enabled: protocol !== "acp" && lookupIds.length > 0,
    // An answer without the catalog is not worth keeping: ask again until the daemon has it.
    staleTime: (query) => (query.state.data?.available ? 60 * 60_000 : 0),
    refetchInterval: (query) => (query.state.data && !query.state.data.available ? 60_000 : false),
    placeholderData: keepPreviousData,
  });
  const limits = limitsQuery.data?.limits ?? {};
  const limitsReady = !!limitsQuery.data?.available && !limitsQuery.isPlaceholderData;
  const limitsUnavailable = limitsQuery.data?.available === false || limitsQuery.isError;
  // Prefill order: codex's own window, then models.dev, then the defaults.
  const autoLimits = (id: string, known: ModelLimits | undefined) => ({
    contextText: builtin.has(id) ? "" : String(usable(known?.context) ?? DEFAULT_CONTEXT_WINDOW),
    outputText: protocol === "anthropic" ? String(usable(known?.output) ?? DEFAULT_MAX_OUTPUT) : "",
  });
  const limitsDetail = (id: string): string | undefined => {
    if (!limitsQuery.data) return undefined;
    const known = limits[id];
    const context = builtin.get(id) ?? usable(known?.context) ?? DEFAULT_CONTEXT_WINDOW;
    // codex has no output setting, so only a known output is worth showing there.
    const output = protocol === "anthropic" ? (usable(known?.output) ?? DEFAULT_MAX_OUTPUT) : usable(known?.output);
    return output ? `${formatContext(context)} / ${formatContext(output)}` : formatContext(context);
  };
  // Rows added with default sizes take the catalog's once its answer covers them. For codex, wait
  // for its own catalog too, since a model it knows keeps codex's window.
  const codexReady = protocol !== "openai" || catalog.isFetched;
  useEffect(() => {
    const data = limitsQuery.data;
    if (!data || !limitsReady || !codexReady) return;
    const covered = new Set(data.ids);
    setDraft((current) => {
      if (!current.models.some((model) => model.autoFill && covered.has(model.id))) return current;
      return {
        ...current,
        models: current.models.map((model) =>
          model.autoFill && covered.has(model.id) ? { ...model, ...autoLimits(model.id, data.limits[model.id]), autoFill: false } : model,
        ),
      };
    });
    // autoLimits reads only builtin and protocol, both listed.
  }, [limitsQuery.data, limitsReady, codexReady, builtin, protocol]);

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
      models: [
        ...current.models,
        // Already looked up when it came from the test's list; otherwise the lookup fills it in.
        { id: trimmed, ...autoLimits(trimmed, limits[trimmed]), autoFill: !(limitsReady && limitsQuery.data!.ids.includes(trimmed)) },
      ],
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

  // A connection test starts over; a request test adds its step to what the connection test found.
  const testing = useMutation({
    mutationFn: (mode: "connection" | "request") =>
      test({
        protocol,
        templateId: draft.templateId,
        endpointId: draft.endpointId,
        baseUrl: draft.baseUrl,
        apiKey: draft.apiKey || undefined,
        existingId: editing?.id ?? null,
        model: draft.defaultModel,
        executable: draft.executable.trim(),
        mode,
        lang,
      }),
    onMutate: (mode) => {
      if (mode === "connection") setTestResult(null);
    },
    onSuccess: (result, mode) =>
      setTestResult((current) =>
        mode === "connection" || !current
          ? result
          : { steps: [...current.steps.filter((step) => step.id !== "request"), ...result.steps], models: current.models },
      ),
    onError: (error) => toast.error(errorMessage(error)),
  });
  const testPendingText = !testing.isPending
    ? null
    : testing.variables === "request"
      ? t("editor.requesting", { model: draft.defaultModel })
      : t("editor.testing");

  const saving = useMutation({
    mutationFn: () => {
      if (envError) throw new Error(t("editor.envError", { error: envError }));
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
          const maxOutputTokens = protocol === "anthropic" ? parseContext(model.outputText) : undefined;
          return {
            id: model.id,
            ...(model.label ? { label: model.label } : {}),
            ...(contextWindow !== undefined && !Number.isNaN(contextWindow) ? { contextWindow } : {}),
            ...(maxOutputTokens !== undefined && !Number.isNaN(maxOutputTokens) ? { maxOutputTokens } : {}),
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
        lang,
      });
    },
    onSuccess: async ({ provider }) => {
      await queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY });
      await queryClient.invalidateQueries({ queryKey: USAGE_QUERY_KEY });
      toast.show(
        provider.status === "needs_key" ? t("editor.savedNeedsKey", { name: provider.label }) : t("editor.saved", { name: provider.label }),
        { variant: provider.status === "needs_key" ? "warning" : "success" },
      );
      onClose();
    },
  });

  const modelOptions = [
    { label: t("editor.auxFollow"), value: "" },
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

  const templateName = pick(template.name, lang);
  const protocolLabel = pick(PROTOCOL_LABELS[protocol], lang);
  const title =
    target.kind === "edit"
      ? t("editor.editTitle", { name: target.provider.label })
      : target.kind === "duplicate"
        ? t("editor.duplicateTitle")
        : t("editor.addTitle", { name: templateName });

  return (
    <View style={{ gap: 16 }}>
      <Row gap={12}>
        <IconButton icon="ArrowLeft" label={t("common.back")} onPress={onClose} />
        <ProtocolAvatar protocol={protocol} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Heading>{title}</Heading>
          <Body muted size={12} numberOfLines={1}>
            {template.custom ? protocolLabel : `${templateName} · ${protocolLabel}`}
          </Body>
        </View>
      </Row>

      <Panel icon="Link" title={t("editor.connection")} description={protocol === "acp" ? t("editor.connectionAcp") : t("editor.connectionHint")}>
        {template.endpoints.length > 1 ? (
          <Field label={t("editor.endpoint")}>
            <Segmented
              value={draft.endpointId}
              options={template.endpoints.map((item) => ({ value: item.id, label: pick(item.label, lang) }))}
              onChange={changeEndpoint}
            />
          </Field>
        ) : null}
        <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 16 }}>
          <View style={{ flex: 1 }}>
            <Field label={t("editor.id")} hint={t("editor.idHint")} error={idError}>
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
            <Field label={t("editor.label")} hint={t("editor.labelHint")}>
              <Input accessibilityLabel={t("editor.label")} value={draft.label} onChangeText={(label) => update({ label })} placeholder={draft.id} />
            </Field>
          </View>
        </View>
        {protocol === "acp" ? (
          <Field label={t("editor.command")} hint={t("editor.commandHint")}>
            <Input accessibilityLabel={t("editor.command")} value={draft.acpText} onChangeText={(acpText) => update({ acpText })} mono />
          </Field>
        ) : (
          <>
            <Field
              label="Base URL"
              hint={protocol === "openai" ? t("editor.baseUrlOpenai") : t("editor.baseUrlAnthropic")}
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
                  ? t("editor.keyKeep")
                  : target.kind === "duplicate"
                    ? t("editor.keyDuplicate")
                    : t("editor.keyNew")
              }
              error={keyError}
              trailing={keyStored && !originChanged ? <Body muted size={12}>{t("editor.keySaved", { hint: keyStored })}</Body> : undefined}
            >
              <Input
                accessibilityLabel="API Key"
                value={draft.apiKey}
                onChangeText={(apiKey) => update({ apiKey })}
                placeholder={keyStored && !originChanged ? `••••••••${keyStored}` : "sk-..."}
                secure
                mono
              />
            </Field>
            <Divider />
            <Field
              label={t("editor.test")}
              trailing={
                <Row gap={8} wrap style={{ justifyContent: "flex-end" }}>
                  <Button
                    size="sm"
                    icon="RefreshCw"
                    label={testResult?.steps.some((step) => step.id !== "request") ? t("editor.refetchModels") : t("editor.fetchModels")}
                    disabled={testing.isPending}
                    busy={testing.isPending && testing.variables === "connection"}
                    onPress={() => testing.mutate("connection")}
                  />
                  <Button
                    size="sm"
                    icon="Send"
                    label={t("editor.sendRequest")}
                    disabled={!draft.defaultModel || testing.isPending}
                    busy={testing.isPending && testing.variables === "request"}
                    onPress={() => testing.mutate("request")}
                  />
                </Row>
              }
            >
              <TestArea
                pendingText={testPendingText}
                result={testResult}
                existing={modelIds}
                detailFor={limitsDetail}
                limitsUnavailable={limitsUnavailable}
                onAddModel={addModel}
              />
            </Field>
          </>
        )}
      </Panel>

      {protocol !== "acp" ? (
        <Panel icon="Boxes" title={t("editor.models")} description={t("editor.modelsHint")}>
          {draft.models.length === 0 ? (
            <Body muted size={12}>
              {t("editor.noModels")}
            </Body>
          ) : (
            <ModelList
              models={draft.models}
              defaultModel={draft.defaultModel}
              builtin={builtin}
              showOutput={protocol === "anthropic"}
              onChange={(models) => update({ models })}
              onDefault={(id) => update({ defaultModel: id })}
              onRemove={removeModel}
            />
          )}
          {contextError ? (
            <ErrorText>{contextError}</ErrorText>
          ) : draft.models.length > 0 ? (
            <Body muted size={12}>
              {protocol === "anthropic" ? t("editor.limitsNote") : t("editor.contextNote", { cli: "codex" })}
            </Body>
          ) : null}
          <Row gap={8}>
            <View style={{ flex: 1 }}>
              <Input
                accessibilityLabel={t("editor.newModel")}
                value={newModel}
                onChangeText={setNewModel}
                placeholder={t("editor.newModelPlaceholder")}
                mono
              />
            </View>
            <Button
              icon="Plus"
              label={t("common.add")}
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
        <Panel icon="Workflow" title={t("editor.aux")} description={t("editor.auxHint")}>
          <View style={{ marginHorizontal: -4 }}>
            {auxSelect("subagent", t("editor.auxSubagent"), protocol === "anthropic" ? "CLAUDE_CODE_SUBAGENT_MODEL" : "agents.default_subagent_model")}
            {protocol === "anthropic" ? (
              <>
                {auxSelect("haiku", t("editor.auxHaiku"), t("editor.auxHaikuHint"))}
                {auxSelect("sonnet", "Sonnet", "ANTHROPIC_DEFAULT_SONNET_MODEL")}
                {auxSelect("opus", "Opus", "ANTHROPIC_DEFAULT_OPUS_MODEL")}
              </>
            ) : (
              <>
                {auxSelect("review", t("editor.auxReview"), t("editor.auxReviewHint"))}
                {auxSelect("memoryExtract", t("editor.auxMemoryExtract"), "memories.extract_model")}
                {auxSelect("memoryConsolidation", t("editor.auxMemoryConsolidation"), "memories.consolidation_model")}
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
        title={t("editor.advanced")}
        description={protocol === "acp" ? t("editor.advancedAcp") : t("editor.advancedHint")}
        onPressHeader={() => setShowAdvanced((value) => !value)}
        collapsed={!showAdvanced}
      >
        <Field label={t("editor.env")} hint={t("editor.envHint")} error={envError}>
          <Input
            accessibilityLabel={t("editor.env")}
            value={draft.envText}
            onChangeText={(envText) => update({ envText })}
            placeholder={"API_TIMEOUT_MS=3000000"}
            invalid={!!envError}
            multiline
            mono
          />
        </Field>
        {protocol !== "acp" ? (
          <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 16 }}>
            <View style={{ flex: 1 }}>
              <Field label={t("editor.disallowed")} hint={t("editor.disallowedHint")}>
                <Input
                  accessibilityLabel={t("editor.disallowed")}
                  value={draft.disallowedText}
                  onChangeText={(disallowedText) => update({ disallowedText })}
                  mono
                />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label={t("editor.executable")} hint={t("editor.executableHint", { cli: protocol === "anthropic" ? "claude" : "codex" })}>
                <Input
                  accessibilityLabel={t("editor.executable")}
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
                    {t("editor.saveNote")}
                  </Body>
                </View>
              </Row>
            )}
          </View>
          <Row gap={8} style={{ justifyContent: "flex-end" }}>
            <Button label={t("common.cancel")} onPress={onClose} />
            <Button
              variant="primary"
              icon="Check"
              label={t("editor.save")}
              busy={saving.isPending}
              disabled={!!idError || !!envError || !!contextError || !!keyError}
              onPress={() => saving.mutate()}
            />
          </Row>
        </View>
      </Card>
    </View>
  );
}
