import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, View } from "react-native";
import { pick } from "../shared/i18n";
import { TEMPLATES, type ProviderTemplate } from "../shared/templates";
import type { Protocol } from "../shared/types";
import { useI18n } from "./strings";
import { Body, Heading, IconButton, IconTile, Pill, ProtocolAvatar, RADIUS, Row, Title, tint, useColors, useLook } from "./primitives";

const GROUPS = [
  { protocol: "anthropic", title: "picker.anthropic", hint: "picker.anthropicHint" },
  { protocol: "openai", title: "picker.openai", hint: "picker.openaiHint" },
  { protocol: "acp", title: "picker.acp", hint: "picker.acpHint" },
] as const satisfies readonly { protocol: Protocol; title: string; hint: string }[];

function TemplateTile({ template, onPick }: { template: ProviderTemplate; onPick(): void }) {
  const colors = useColors();
  const { layout } = useLook();
  const { t, lang } = useI18n();
  const name = pick(template.name, lang);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("picker.use", { name })}
      onPress={onPick}
      style={(state) => {
        const hovered = (state as typeof state & { hovered?: boolean }).hovered === true;
        return {
          flexBasis: layout.compact ? "100%" : "48%",
          flexGrow: 1,
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 12,
          padding: 14,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: hovered ? tint(colors.accent, 0.6) : colors.border,
          backgroundColor: hovered ? tint(colors.accent, 0.05) : colors.surface1,
          opacity: state.pressed ? 0.85 : 1,
        };
      }}
    >
      {template.custom ? (
        <IconTile icon={template.protocol === "acp" ? "Bot" : "PencilRuler"} size={36} tone="neutral" />
      ) : (
        <IconTile letter={name.slice(0, 1)} size={36} />
      )}
      <View style={{ flex: 1, gap: 4 }}>
        <Row gap={6}>
          <View style={{ flex: 1 }}>
            <Title size={14}>{name}</Title>
          </View>
          <Icon name="ChevronRight" size={16} color={colors.foregroundMuted} />
        </Row>
        <Body muted size={12}>
          {pick(template.description, lang)}
        </Body>
        {template.endpoints.length > 1 ? (
          <Row wrap gap={4} style={{ marginTop: 2 }}>
            {template.endpoints.map((endpoint) => (
              <Pill key={endpoint.id} label={pick(endpoint.label, lang)} />
            ))}
          </Row>
        ) : null}
      </View>
    </Pressable>
  );
}

export function TemplatePicker({ onPick, onCancel }: { onPick(templateId: string): void; onCancel(): void }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 24 }}>
      <Row gap={12}>
        <IconButton icon="ArrowLeft" label={t("common.back")} onPress={onCancel} />
        <View style={{ flex: 1, gap: 2 }}>
          <Heading>{t("picker.title")}</Heading>
          <Body muted size={12}>
            {t("picker.subtitle")}
          </Body>
        </View>
      </Row>
      {GROUPS.map((group) => (
        <View key={group.protocol} style={{ gap: 10 }}>
          <Row gap={10}>
            <ProtocolAvatar protocol={group.protocol} size={26} />
            <Title size={14}>{t(group.title)}</Title>
            <Body muted size={12}>
              {t(group.hint)}
            </Body>
          </Row>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {TEMPLATES.filter((template) => template.protocol === group.protocol).map((template) => (
              <TemplateTile key={template.id} template={template} onPick={() => onPick(template.id)} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
