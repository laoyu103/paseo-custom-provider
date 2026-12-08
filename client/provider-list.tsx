import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { adoptRpc, deleteRpc, setEnabledRpc } from "../shared/rpc";
import { pick } from "../shared/i18n";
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
import { useI18n, type Translate } from "./strings";
import { UsageLine } from "./usage-display";

const STATUS_TONE: Record<ProviderView["status"], Tone> = {
  active: "success",
  disabled: "neutral",
  needs_key: "warning",
  missing: "danger",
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

function thinkingSummary(t: Translate, provider: ProviderView): string | null {
  if (provider.protocol === "acp") return null;
  const thinking = provider.thinking ?? defaultThinking(provider.protocol);
  if (thinking.levels.length === 0) return null;
  const order = THINKING_LEVELS[provider.protocol].map((level) => level.id);
  const levels = order.filter((id) => thinking.levels.includes(id));
  const range = levels.length > 1 ? `${levels[0]}–${levels[levels.length - 1]}` : levels[0];
  return t("list.thinking", { range: range ?? "", default: thinking.default });
}

function ProviderCard({ provider, onEdit, onDuplicate }: { provider: ProviderView; onEdit(): void; onDuplicate(): void }) {
  const colors = useColors();
  const { layout } = useLook();
  const { t, lang } = useI18n();
  const toast = useToast();
  const invalidate = useInvalidateList();
  const setEnabled = useRpc(setEnabledRpc);
  const remove = useRpc(deleteRpc);
  const [confirming, setConfirming] = useState(false);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setEnabled({ id: provider.id, enabled, lang }),
    onSuccess: invalidate,
    onError: (error) => toast.error(errorMessage(error)),
  });
  const deletion = useMutation({
    mutationFn: () => remove({ id: provider.id, lang }),
    onSuccess: () => {
      setConfirming(false);
      toast.show(t("list.deleted", { name: provider.label }), { variant: "success" });
      return invalidate();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const tone = STATUS_TONE[provider.status];
  const template = findTemplate(provider.templateId);
  const canToggle = provider.status === "active" || provider.status === "disabled";
  const thinking = thinkingSummary(t, provider);
  const location = provider.protocol === "acp" ? provider.acpCommand.join(" ") : provider.baseUrl;

  return (
    <Card>
      <View style={{ padding: 16, gap: 14 }}>
        <Row gap={12} style={{ alignItems: "flex-start" }}>
          <ProtocolAvatar protocol={provider.protocol} />
          <View style={{ flex: 1, gap: 4 }}>
            <Row wrap gap={8}>
              <Title>{provider.label}</Title>
              <Pill label={t(`status.${provider.status}`)} tone={tone} dot />
            </Row>
            <Body muted size={12} numberOfLines={1}>
              {provider.id} · {pick(PROTOCOL_LABELS[provider.protocol], lang)}
              {template && !template.custom ? ` · ${pick(template.name, lang)}` : ""}
            </Body>
          </View>
          <Toggle
            label={t("list.enable", { name: provider.label })}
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
              {t("list.models", { count: provider.models.length, model: provider.defaultModel || t("list.noDefault") })}
            </MetaItem>
          ) : (
            <MetaItem icon="Boxes">{t("list.acpModels")}</MetaItem>
          )}
          {thinking ? <MetaItem icon="Brain">{thinking}</MetaItem> : null}
          {provider.protocol !== "acp" ? (
            <MetaItem icon="KeyRound">{provider.keyHint ? `••••${provider.keyHint}` : t("list.noKey")}</MetaItem>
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
          label={provider.status === "needs_key" ? t("list.enterKey") : t("list.edit")}
          onPress={onEdit}
        />
        <Button size="sm" variant="ghost" icon="Copy" label={t("list.duplicate")} onPress={onDuplicate} />
        <View style={{ flex: 1 }} />
        <Button size="sm" variant="danger" icon="Trash2" label={t("common.delete")} onPress={() => setConfirming(true)} />
      </Row>

      <Modal title={t("list.deleteTitle", { name: provider.label })} open={confirming} onOpenChange={setConfirming}>
        <Modal.Content>
          <Body>{t("list.deleteBody", { id: provider.id })}</Body>
          <Row style={{ justifyContent: "flex-end" }}>
            <Button label={t("common.cancel")} onPress={() => setConfirming(false)} />
            <Button variant="primary" icon="Trash2" label={t("common.delete")} busy={deletion.isPending} onPress={() => deletion.mutate()} />
          </Row>
        </Modal.Content>
      </Modal>
    </Card>
  );
}

function UnmanagedCard({ provider, onAdopted }: { provider: UnmanagedProvider; onAdopted(view: ProviderView): void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const invalidate = useInvalidateList();
  const adopt = useRpc(adoptRpc);
  const adoption = useMutation({
    mutationFn: () => adopt({ id: provider.id, lang }),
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
            {!provider.enabled ? <Pill label={t("status.disabled")} /> : null}
          </Row>
          <Body muted size={12} numberOfLines={1}>
            {provider.baseUrl ? `${provider.id} · ${provider.baseUrl}` : provider.id}
          </Body>
        </View>
        <Button size="sm" icon="Import" label={t("list.adopt")} busy={adoption.isPending} onPress={() => adoption.mutate()} />
      </Row>
    </Card>
  );
}

function EmptyState({ onAdd, onImport }: { onAdd(): void; onImport(): void }) {
  const { t } = useI18n();
  return (
    <Card dashed>
      <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 24, gap: 12 }}>
        <IconTile icon="PlugZap" size={52} />
        <Title>{t("list.emptyTitle")}</Title>
        <View style={{ maxWidth: 420 }}>
          <Body muted>{t("list.emptyBody")}</Body>
        </View>
        <Row gap={8} style={{ marginTop: 4 }}>
          <Button icon="Upload" label={t("list.importConfig")} onPress={onImport} />
          <Button variant="primary" icon="Plus" label={t("list.add")} onPress={onAdd} />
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
  const { t } = useI18n();
  const active = managed.filter((provider) => provider.status === "active").length;
  const pending = managed.filter((provider) => provider.status === "needs_key").length;

  return (
    <View style={{ gap: 24 }}>
      <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 16, alignItems: layout.compact ? "stretch" : "center" }}>
        <Row gap={14} style={{ flex: 1 }}>
          <IconTile icon="PlugZap" size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Heading>{t("list.title")}</Heading>
            <Body muted size={12}>
              {managed.length === 0
                ? t("list.emptySummary")
                : pending > 0
                  ? t("list.summaryPending", { count: managed.length, active, pending })
                  : t("list.summary", { count: managed.length, active })}
            </Body>
          </View>
        </Row>
        <Row gap={8}>
          <Button icon="Upload" label={t("list.import")} onPress={onImport} />
          <Button icon="Download" label={t("list.export")} disabled={managed.length === 0} onPress={onExport} />
          <Button variant="primary" icon="Plus" label={t("list.add")} onPress={onAdd} />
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
          <SectionLabel>{t("list.unmanagedTitle")}</SectionLabel>
          {unmanaged.map((provider) => (
            <UnmanagedCard key={provider.id} provider={provider} onAdopted={onEdit} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
