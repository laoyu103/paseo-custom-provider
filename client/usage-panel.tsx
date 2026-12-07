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
import { Body, Button, errorMessage, Panel, RADIUS, Row, Segmented, tint, Toggle, useColors, useLook } from "./primitives";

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
              ? `测试成功！${result.planName ? `[${result.planName}] ` : ""}${summarizeUsage(result)}`
              : `测试失败：${result.message || "查询失败"}`}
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
            <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{showRaw ? "收起原始响应 ▲" : "查看原始响应 ▼"}</Text>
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
      }),
  });
  const pickTemplate = (templateId: UsageTemplateId) => {
    onChange({ templateId, code: findUsageTemplate(templateId).code });
    testing.reset();
  };
  const twoColumns = { flexDirection: layout.compact ? ("column" as const) : ("row" as const), gap: 16 };
  const customized = draft.code.trim() !== template.code.trim();

  return (
    <Panel
      icon="Wallet"
      title="用量查询"
      description="查询服务商的账户余额，显示在 Provider 卡片和侧边栏面板中"
      trailing={<Toggle label="启用用量查询" value={draft.enabled} onValueChange={(enabled) => onChange({ enabled })} />}
      collapsed={!draft.enabled}
    >
      <Field label="预设模板" hint={template.description}>
        <Segmented
          value={draft.templateId}
          options={USAGE_TEMPLATES.map((item) => ({ value: item.id, label: item.name }))}
          onChange={pickTemplate}
        />
      </Field>

      <View style={twoColumns}>
        <View style={{ flex: 1 }}>
          <Field
            label={template.fields.baseUrl === "required" ? "请求地址" : "请求地址（可选）"}
            hint={template.fields.baseUrl === "required" ? "站点根地址，例如 https://api.newapi.com" : "留空则使用 Provider 的 Base URL"}
          >
            <Input
              accessibilityLabel="用量查询请求地址"
              value={draft.baseUrl}
              onChangeText={(baseUrl) => onChange({ baseUrl })}
              placeholder={template.fields.baseUrl === "required" ? "https://" : provider.baseUrl || "https://"}
              mono
            />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          {template.fields.accessToken ? (
            <Field
              label="访问令牌"
              hint="在站点的 个人设置 → 安全设置 中生成"
              trailing={hints.accessToken ? <Body muted size={12}>已保存 ••••{hints.accessToken}</Body> : undefined}
            >
              <Input
                accessibilityLabel="访问令牌"
                value={draft.accessToken}
                onChangeText={(accessToken) => onChange({ accessToken })}
                placeholder={hints.accessToken ? `••••••••${hints.accessToken}，留空保留` : "访问令牌"}
                secure
                mono
              />
            </Field>
          ) : (
            <Field
              label="API Key（可选）"
              hint="留空则使用 Provider 的 API Key"
              trailing={hints.apiKey ? <Body muted size={12}>已保存 ••••{hints.apiKey}</Body> : undefined}
            >
              <Input
                accessibilityLabel="用量查询 API Key"
                value={draft.apiKey}
                onChangeText={(apiKey) => onChange({ apiKey })}
                placeholder={hints.apiKey ? `••••••••${hints.apiKey}，留空保留` : "使用 Provider 的 API Key"}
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
            <Field label="用户 ID" hint="站点个人设置中显示的数字 ID">
              <Input accessibilityLabel="用户 ID" value={draft.userId} onChangeText={(userId) => onChange({ userId })} placeholder="例如：114514" mono />
            </Field>
          </View>
          <View style={{ flex: 1 }} />
        </View>
      ) : null}

      <View style={twoColumns}>
        <View style={{ flex: 1 }}>
          <Field label="超时时间（秒）">
            <Input accessibilityLabel="超时时间" value={draft.timeoutText} onChangeText={(timeoutText) => onChange({ timeoutText })} numeric mono />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="自动查询间隔（分钟）" hint="0 表示不自动查询，只在点击刷新时查询">
            <Input accessibilityLabel="自动查询间隔" value={draft.intervalText} onChangeText={(intervalText) => onChange({ intervalText })} numeric mono />
          </Field>
        </View>
      </View>

      <Field
        label="提取器代码"
        hint="返回 { request, extractor }；extractor 返回的对象需包含 remaining（剩余额度）等字段。可用变量：{{baseUrl}} {{apiKey}} {{accessToken}} {{userId}}"
        trailing={
          customized ? (
            <Button size="sm" variant="ghost" icon="RotateCcw" label="恢复模板代码" onPress={() => onChange({ code: template.code })} />
          ) : undefined
        }
      >
        <Input accessibilityLabel="提取器代码" value={draft.code} onChangeText={(code) => onChange({ code })} multiline minHeight={300} mono />
      </Field>

      <View style={{ gap: 10 }}>
        <Row style={{ justifyContent: "flex-end" }}>
          <Button size="sm" icon="Play" label="测试脚本" busy={testing.isPending} onPress={() => testing.mutate()} />
        </Row>
        {testing.error ? (
          <Body size={12}>测试失败：{errorMessage(testing.error)}</Body>
        ) : testing.data ? (
          <TestOutcome result={testing.data.result} raw={testing.data.raw} url={testing.data.url} />
        ) : null}
      </View>
    </Panel>
  );
}
