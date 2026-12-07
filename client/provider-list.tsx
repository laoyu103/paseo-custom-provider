import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { adoptRpc, deleteRpc, setEnabledRpc } from "../shared/rpc";
import { findTemplate, PROTOCOL_LABELS } from "../shared/templates";
import { defaultThinking, THINKING_LEVELS, type ProviderView, type UnmanagedProvider } from "../shared/types";
import {
  Body,
  Button,
  Card,
  Divider,
  errorMessage,
  Heading,
  IconTile,
  Pill,
  ProtocolAvatar,
  Row,
  Title,
  Toggle,
  useColors,
  useLook,
  type Tone,
} from "./primitives";
import { LIST_QUERY_KEY } from "./queries";
import { UsageLine } from "./usage-display";

const STATUS: Record<ProviderView["status"], { label: string; tone: Tone }> = {
  active: { label: "已启用", tone: "success" },
  disabled: { label: "已停用", tone: "neutral" },
  needs_key: { label: "待填写密钥", tone: "warning" },
  missing: { label: "配置缺失", tone: "danger" },
};

function useInvalidateList() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY });
}

function MetaItem({ icon, children }: { icon: string; children: ReactNode }) {
  const colors = useColors();
  return (
    <Row gap={6}>
      <Icon name={icon} size={14} color={colors.foregroundMuted} />
      <Body muted size={12}>
        {children}
      </Body>
    </Row>
  );
}

function thinkingSummary(provider: ProviderView): string | null {
  if (provider.protocol === "acp") return null;
  const thinking = provider.thinking ?? defaultThinking(provider.protocol);
  if (thinking.levels.length === 0) return null;
  const order = THINKING_LEVELS[provider.protocol].map((level) => level.id);
  const levels = order.filter((id) => thinking.levels.includes(id));
  const range = levels.length > 1 ? `${levels[0]}–${levels[levels.length - 1]}` : levels[0];
  return `思考 ${range}，默认 ${thinking.default}`;
}

function ProviderCard({ provider, onEdit, onDuplicate }: { provider: ProviderView; onEdit(): void; onDuplicate(): void }) {
  const colors = useColors();
  const { layout } = useLook();
  const toast = useToast();
  const invalidate = useInvalidateList();
  const setEnabled = useRpc(setEnabledRpc);
  const remove = useRpc(deleteRpc);
  const [confirming, setConfirming] = useState(false);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setEnabled({ id: provider.id, enabled }),
    onSuccess: invalidate,
    onError: (error) => toast.error(errorMessage(error)),
  });
  const deletion = useMutation({
    mutationFn: () => remove({ id: provider.id }),
    onSuccess: () => {
      setConfirming(false);
      toast.show(`已删除 ${provider.label}`, { variant: "success" });
      return invalidate();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const status = STATUS[provider.status];
  const template = findTemplate(provider.templateId);
  const canToggle = provider.status === "active" || provider.status === "disabled";
  const thinking = thinkingSummary(provider);
  const location = provider.protocol === "acp" ? provider.acpCommand.join(" ") : provider.baseUrl;

  return (
    <Card>
      <View style={{ padding: 16, gap: 14 }}>
        <Row gap={12} style={{ alignItems: "flex-start" }}>
          <ProtocolAvatar protocol={provider.protocol} />
          <View style={{ flex: 1, gap: 4 }}>
            <Row wrap gap={8}>
              <Title>{provider.label}</Title>
              <Pill label={status.label} tone={status.tone} dot />
            </Row>
            <Body muted size={12} numberOfLines={1}>
              {provider.id} · {PROTOCOL_LABELS[provider.protocol]}
              {template && !template.custom ? ` · ${template.name}` : ""}
            </Body>
          </View>
          <Toggle
            label={`启用 ${provider.label}`}
            value={provider.enabled}
            disabled={!canToggle || toggle.isPending}
            onValueChange={(value) => toggle.mutate(value)}
          />
        </Row>

        {location ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 10,
              paddingVertical: 7,
              borderRadius: 8,
              backgroundColor: colors.surface0,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Icon name={provider.protocol === "acp" ? "Terminal" : "Link"} size={14} color={colors.foregroundMuted} />
            <View style={{ flex: 1 }}>
              <Body mono size={12} selectable numberOfLines={1}>
                {location}
              </Body>
            </View>
          </View>
        ) : null}

        <View style={{ flexDirection: layout.compact ? "column" : "row", flexWrap: "wrap", gap: layout.compact ? 6 : 18 }}>
          {provider.protocol !== "acp" ? (
            <MetaItem icon="Boxes">
              {provider.models.length} 个模型 · 默认 {provider.defaultModel || "未设置"}
            </MetaItem>
          ) : (
            <MetaItem icon="Boxes">使用 agent 自带的模型</MetaItem>
          )}
          {thinking ? <MetaItem icon="Brain">{thinking}</MetaItem> : null}
          {provider.protocol !== "acp" ? (
            <MetaItem icon="KeyRound">{provider.keyHint ? `••••${provider.keyHint}` : "未填写密钥"}</MetaItem>
          ) : null}
        </View>
        <UsageLine provider={provider} />
      </View>

      <Divider />
      <Row gap={4} style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
        <Button
          size="sm"
          variant="ghost"
          icon={provider.status === "needs_key" ? "KeyRound" : "Pencil"}
          label={provider.status === "needs_key" ? "填写密钥" : "编辑"}
          onPress={onEdit}
        />
        <Button size="sm" variant="ghost" icon="Copy" label="复制" onPress={onDuplicate} />
        <View style={{ flex: 1 }} />
        <Button size="sm" variant="danger" icon="Trash2" label="删除" onPress={() => setConfirming(true)} />
      </Row>

      <Modal title={`删除 ${provider.label}？`} open={confirming} onOpenChange={setConfirming}>
        <Modal.Content>
          <Body>
            将从 Paseo 配置中移除「{provider.id}」及其密钥。已在运行的 agent 不受影响，但之后不能再用它新建 agent。
          </Body>
          <Row style={{ justifyContent: "flex-end" }}>
            <Button label="取消" onPress={() => setConfirming(false)} />
            <Button variant="primary" icon="Trash2" label="删除" busy={deletion.isPending} onPress={() => deletion.mutate()} />
          </Row>
        </Modal.Content>
      </Modal>
    </Card>
  );
}

function UnmanagedCard({ provider, onAdopted }: { provider: UnmanagedProvider; onAdopted(view: ProviderView): void }) {
  const toast = useToast();
  const invalidate = useInvalidateList();
  const adopt = useRpc(adoptRpc);
  const adoption = useMutation({
    mutationFn: () => adopt({ id: provider.id }),
    onSuccess: async ({ provider: view }) => {
      await invalidate();
      onAdopted(view);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Card dashed>
      <Row gap={12} style={{ padding: 14 }}>
        <IconTile icon="FileCode2" size={36} tone="neutral" />
        <View style={{ flex: 1, gap: 2 }}>
          <Row wrap gap={8}>
            <Title size={14}>{provider.label}</Title>
            <Pill label={`extends: ${provider.extends}`} mono />
            {!provider.enabled ? <Pill label="已停用" /> : null}
          </Row>
          <Body muted size={12} numberOfLines={1}>
            {provider.baseUrl ? `${provider.id} · ${provider.baseUrl}` : provider.id}
          </Body>
        </View>
        <Button size="sm" icon="Import" label="纳入管理" busy={adoption.isPending} onPress={() => adoption.mutate()} />
      </Row>
    </Card>
  );
}

function EmptyState({ onAdd, onImport }: { onAdd(): void; onImport(): void }) {
  return (
    <Card dashed>
      <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 24, gap: 12 }}>
        <IconTile icon="PlugZap" size={52} />
        <Title>还没有自定义 Provider</Title>
        <View style={{ maxWidth: 420 }}>
          <Body muted>
            从 DeepSeek、Kimi、智谱 GLM、通义千问、MiniMax 等模板开始，或接入任意 Anthropic / OpenAI 兼容的服务。
          </Body>
        </View>
        <Row gap={8} style={{ marginTop: 4 }}>
          <Button icon="Upload" label="导入配置" onPress={onImport} />
          <Button variant="primary" icon="Plus" label="添加 Provider" onPress={onAdd} />
        </Row>
      </View>
    </Card>
  );
}

function SectionLabel({ children, trailing }: { children: string; trailing?: ReactNode }) {
  return (
    <Row style={{ justifyContent: "space-between", paddingHorizontal: 2 }}>
      <Body muted size={12}>
        {children}
      </Body>
      {trailing}
    </Row>
  );
}

export function ProviderList({
  managed,
  unmanaged,
  onAdd,
  onEdit,
  onDuplicate,
  onImport,
  onExport,
}: {
  managed: ProviderView[];
  unmanaged: UnmanagedProvider[];
  onAdd(): void;
  onEdit(provider: ProviderView): void;
  onDuplicate(provider: ProviderView): void;
  onImport(): void;
  onExport(): void;
}) {
  const { layout } = useLook();
  const active = managed.filter((provider) => provider.status === "active").length;
  const pending = managed.filter((provider) => provider.status === "needs_key").length;

  return (
    <View style={{ gap: 24 }}>
      <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 16, alignItems: layout.compact ? "stretch" : "center" }}>
        <Row gap={14} style={{ flex: 1 }}>
          <IconTile icon="PlugZap" size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Heading>我的 Provider</Heading>
            <Body muted size={12}>
              {managed.length === 0
                ? "接入第三方模型服务，通过本地 Claude Code 或 codex 运行"
                : `${managed.length} 个 Provider · ${active} 个已启用${pending > 0 ? ` · ${pending} 个待填写密钥` : ""}`}
            </Body>
          </View>
        </Row>
        <Row gap={8}>
          <Button icon="Upload" label="导入" onPress={onImport} />
          <Button icon="Download" label="导出" disabled={managed.length === 0} onPress={onExport} />
          <Button variant="primary" icon="Plus" label="添加 Provider" onPress={onAdd} />
        </Row>
      </View>

      {managed.length === 0 ? (
        <EmptyState onAdd={onAdd} onImport={onImport} />
      ) : (
        <View style={{ gap: 12 }}>
          {managed.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              onEdit={() => onEdit(provider)}
              onDuplicate={() => onDuplicate(provider)}
            />
          ))}
        </View>
      )}

      {unmanaged.length > 0 ? (
        <View style={{ gap: 10 }}>
          <SectionLabel>config.json 中的其它自定义条目 · 纳入管理后才能在这里编辑</SectionLabel>
          {unmanaged.map((provider) => (
            <UnmanagedCard key={provider.id} provider={provider} onAdopted={onEdit} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
