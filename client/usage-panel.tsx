import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { usageTestRpc } from "../shared/rpc";
import type { Protocol } from "../shared/types";
import {
  defaultUsageConfig,
  findUsageTemplate,
  summarizeUsage,
  USAGE_TEMPLATES,
  type UsageConfig,
  type UsageResult,
  type UsageSecretHints,
  type UsageTemplateId,
} from "../shared/usage";
import { Field, Input } from "./form-parts";
import { pick } from "../shared/i18n";
import { Body, Button, errorMessage, Panel, RADIUS, Row, Segmented, tint, Toggle, useColors, useLook } from "./primitives";
import { useI18n } from "./strings";

/** The usage part of the editor's draft. Numbers stay text while the user types. */
export interface UsageDraft {
  enabled: boolean;
  templateId: UsageTemplateId;
  baseUrl: string;
  userId: string;
  timeoutText: string;
  intervalText: string;
  code: string;
  apiKey: string;
  accessToken: string;
}

export function usageDraftFrom(config: UsageConfig | undefined): UsageDraft {
  const usage = config ?? defaultUsageConfig();
  return {
    enabled: usage.enabled,
    templateId: usage.templateId,
    baseUrl: usage.baseUrl,
    userId: usage.userId,
    timeoutText: String(usage.timeoutSec),
    intervalText: String(usage.intervalMin),
    code: usage.code || findUsageTemplate(usage.templateId).code,
    apiKey: "",
    accessToken: "",
  };
}

function clampInt(text: string, min: number, max: number, fallback: number): number {
  const value = Number.parseInt(text.trim(), 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function usageConfigFrom(draft: UsageDraft): UsageConfig {
  return {
    enabled: draft.enabled,
    templateId: draft.templateId,
    baseUrl: draft.baseUrl.trim(),
    userId: draft.userId.trim(),
    timeoutSec: clampInt(draft.timeoutText, 1, 120, 10),
    intervalMin: clampInt(draft.intervalText, 0, 1440, 5),
    code: draft.code,
  };
}

function TestOutcome({ result, raw, url }: { result: UsageResult; raw: string | null; url: string | null }) {
  const colors = useColors();
  const { t, lang } = useI18n();
  const [showRaw, setShowRaw] = useState(false);
  const color = result.ok ? colors.statusSuccess : colors.statusDanger;
  return (
    <View
      style={{
        gap: 8,
        padding: 12,
        borderRadius: RADIUS.control + 2,
        borderWidth: 1,
        borderColor: tint(color, 0.35),
        backgroundColor: tint(color, 0.07),
      }}
    >
      <Row gap={8} style={{ alignItems: "flex-start" }}>
        <Icon name={result.ok ? "CircleCheck" : "CircleX"} size={18} color={color} />
        <View style={{ flex: 1, gap: 2 }}>
          <Body size={13}>
            {result.ok
              ? t("usage.testOk", { plan: result.planName ? `[${result.planName}] ` : "", summary: summarizeUsage(result, lang) })
              : t("usage.testFailed", { message: result.message || t("usage.failed") })}
          </Body>
          {url ? (
            <Body muted mono size={11} numberOfLines={1}>
              {url}
            </Body>
          ) : null}
        </View>
      </Row>
      {raw ? (
        <View style={{ gap: 6 }}>
          <Pressable accessibilityRole="button" onPress={() => setShowRaw((value) => !value)}>
            <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{showRaw ? t("usage.hideRaw") : t("usage.showRaw")}</Text>
          </Pressable>
          {showRaw ? (
            <Body mono size={11} selectable>
              {raw}
            </Body>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function UsagePanel({
  draft,
  onChange,
  hints,
  provider,
}: {
  draft: UsageDraft;
  onChange(patch: Partial<UsageDraft>): void;
  hints: UsageSecretHints;
  /** The provider form's current values, used as defaults and for the test. */
  provider: { existingId: string | null; protocol: Protocol; baseUrl: string; apiKey: string };
}) {
  const { layout } = useLook();
  const { t, lang } = useI18n();
  const test = useRpc(usageTestRpc);
  const template = findUsageTemplate(draft.templateId);
  const testing = useMutation({
    mutationFn: () =>
      test({
        existingId: provider.existingId,
        protocol: provider.protocol,
        providerBaseUrl: provider.baseUrl,
        ...(provider.apiKey.trim() ? { providerApiKey: provider.apiKey.trim() } : {}),
        usage: usageConfigFrom(draft),
        usageSecrets: { apiKey: draft.apiKey, accessToken: draft.accessToken },
        lang,
      }),
  });
  const pickTemplate = (templateId: UsageTemplateId) => {
    onChange({ templateId, code: findUsageTemplate(templateId).code });
    testing.reset();
  };
  const twoColumns = { flexDirection: layout.compact ? ("column" as const) : ("row" as const), gap: 16 };
  const customized = draft.code.trim() !== template.code.trim();
  const required = template.fields.baseUrl === "required";

  return (
    <Panel
      icon="Wallet"
      title={t("usage.title")}
      description={t("usage.description")}
      trailing={<Toggle label={t("usage.enable")} value={draft.enabled} onValueChange={(enabled) => onChange({ enabled })} />}
      collapsed={!draft.enabled}
    >
      <Field label={t("usage.template")} hint={pick(template.description, lang)}>
        <Segmented
          value={draft.templateId}
          options={USAGE_TEMPLATES.map((item) => ({ value: item.id, label: pick(item.name, lang) }))}
          onChange={pickTemplate}
        />
      </Field>

      <View style={twoColumns}>
        <View style={{ flex: 1 }}>
          <Field
            label={required ? t("usage.baseUrl") : t("usage.baseUrlOptional")}
            hint={required ? t("usage.baseUrlRequiredHint") : t("usage.baseUrlOptionalHint")}
          >
            <Input
              accessibilityLabel={t("usage.baseUrl")}
              value={draft.baseUrl}
              onChangeText={(baseUrl) => onChange({ baseUrl })}
              placeholder={required ? "https://" : provider.baseUrl || "https://"}
              mono
            />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          {template.fields.accessToken ? (
            <Field
              label={t("usage.accessToken")}
              hint={t("usage.accessTokenHint")}
              trailing={hints.accessToken ? <Body muted size={12}>{t("editor.keySaved", { hint: hints.accessToken })}</Body> : undefined}
            >
              <Input
                accessibilityLabel={t("usage.accessToken")}
                value={draft.accessToken}
                onChangeText={(accessToken) => onChange({ accessToken })}
                placeholder={hints.accessToken ? t("usage.accessTokenKeep", { hint: hints.accessToken }) : t("usage.accessToken")}
                secure
                mono
              />
            </Field>
          ) : (
            <Field
              label={t("usage.apiKeyOptional")}
              hint={t("usage.apiKeyHint")}
              trailing={hints.apiKey ? <Body muted size={12}>{t("editor.keySaved", { hint: hints.apiKey })}</Body> : undefined}
            >
              <Input
                accessibilityLabel={t("usage.apiKeyOptional")}
                value={draft.apiKey}
                onChangeText={(apiKey) => onChange({ apiKey })}
                placeholder={hints.apiKey ? t("usage.apiKeyKeep", { hint: hints.apiKey }) : t("usage.apiKeyPlaceholder")}
                secure
                mono
              />
            </Field>
          )}
        </View>
      </View>

      {template.fields.userId ? (
        <View style={twoColumns}>
          <View style={{ flex: 1 }}>
            <Field label={t("usage.userId")} hint={t("usage.userIdHint")}>
              <Input
                accessibilityLabel={t("usage.userId")}
                value={draft.userId}
                onChangeText={(userId) => onChange({ userId })}
                placeholder={t("usage.userIdPlaceholder")}
                mono
              />
            </Field>
          </View>
          <View style={{ flex: 1 }} />
        </View>
      ) : null}

      <View style={twoColumns}>
        <View style={{ flex: 1 }}>
          <Field label={t("usage.timeout")}>
            <Input accessibilityLabel={t("usage.timeout")} value={draft.timeoutText} onChangeText={(timeoutText) => onChange({ timeoutText })} numeric mono />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label={t("usage.interval")} hint={t("usage.intervalHint")}>
            <Input accessibilityLabel={t("usage.interval")} value={draft.intervalText} onChangeText={(intervalText) => onChange({ intervalText })} numeric mono />
          </Field>
        </View>
      </View>

      <Field
        label={t("usage.code")}
        hint={t("usage.codeHint")}
        trailing={
          customized ? (
            <Button size="sm" variant="ghost" icon="RotateCcw" label={t("usage.restore")} onPress={() => onChange({ code: template.code })} />
          ) : undefined
        }
      >
        <Input accessibilityLabel={t("usage.code")} value={draft.code} onChangeText={(code) => onChange({ code })} multiline minHeight={300} mono />
      </Field>

      <View style={{ gap: 10 }}>
        <Row style={{ justifyContent: "flex-end" }}>
          <Button size="sm" icon="Play" label={t("usage.test")} busy={testing.isPending} onPress={() => testing.mutate()} />
        </Row>
        {testing.error ? (
          <Body size={12}>{t("usage.testFailed", { message: errorMessage(testing.error) })}</Body>
        ) : testing.data ? (
          <TestOutcome result={testing.data.result} raw={testing.data.raw} url={testing.data.url} />
        ) : null}
      </View>
    </Panel>
  );
}
