import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, View } from "react-native";
import { TEMPLATES, type ProviderTemplate } from "../shared/templates";
import type { Protocol } from "../shared/types";
import { Body, Heading, IconButton, IconTile, Pill, ProtocolAvatar, RADIUS, Row, Title, tint, useColors, useLook } from "./primitives";

const GROUPS: { protocol: Protocol; title: string; hint: string }[] = [
  { protocol: "anthropic", title: "Anthropic 兼容", hint: "通过本地 Claude Code 运行" },
  { protocol: "openai", title: "OpenAI 兼容", hint: "通过本地 codex 运行，服务商需支持 Responses API" },
  { protocol: "acp", title: "ACP agent", hint: "任意 Agent Client Protocol agent" },
];

function TemplateTile({ template, onPick }: { template: ProviderTemplate; onPick(): void }) {
  const colors = useColors();
  const { layout } = useLook();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`使用模板 ${template.name}`}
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
        <IconTile letter={template.name.slice(0, 1)} size={36} />
      )}
      <View style={{ flex: 1, gap: 4 }}>
        <Row gap={6}>
          <View style={{ flex: 1 }}>
            <Title size={14}>{template.name}</Title>
          </View>
          <Icon name="ChevronRight" size={16} color={colors.foregroundMuted} />
        </Row>
        <Body muted size={12}>
          {template.description}
        </Body>
        {template.endpoints.length > 1 ? (
          <Row wrap gap={4} style={{ marginTop: 2 }}>
            {template.endpoints.map((endpoint) => (
              <Pill key={endpoint.id} label={endpoint.label} />
            ))}
          </Row>
        ) : null}
      </View>
    </Pressable>
  );
}

export function TemplatePicker({ onPick, onCancel }: { onPick(templateId: string): void; onCancel(): void }) {
  return (
    <View style={{ gap: 24 }}>
      <Row gap={12}>
        <IconButton icon="ArrowLeft" label="返回列表" onPress={onCancel} />
        <View style={{ flex: 1, gap: 2 }}>
          <Heading>选择服务商</Heading>
          <Body muted size={12}>
            模板会预填地址、环境变量和推荐模型，之后都可以修改
          </Body>
        </View>
      </Row>
      {GROUPS.map((group) => (
        <View key={group.protocol} style={{ gap: 10 }}>
          <Row gap={10}>
            <ProtocolAvatar protocol={group.protocol} size={26} />
            <Title size={14}>{group.title}</Title>
            <Body muted size={12}>
              {group.hint}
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
