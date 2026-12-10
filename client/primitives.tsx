import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  Switch,
  Text,
  View,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import type { Protocol } from "../shared/types";

type Theme = PluginHostProps["theme"];
type Layout = PluginHostProps["layout"];
type Colors = Theme["colors"];

interface HostLook {
  theme: Theme;
  layout: Layout;
}

const LookContext = createContext<HostLook | null>(null);

export function LookProvider({ theme, layout, children }: HostLook & { children: ReactNode }) {
  const value = useMemo(() => ({ theme, layout }), [theme, layout]);
  return <LookContext.Provider value={value}>{children}</LookContext.Provider>;
}

export function useLook(): HostLook {
  const look = useContext(LookContext);
  if (!look) throw new Error("LookProvider is missing");
  return look;
}

export function useColors(): Colors {
  return useLook().theme.colors;
}

export const RADIUS = { card: 12, control: 8, pill: 999 } as const;

/** A theme color at the given opacity. Unparseable colors give a transparent fill, never a solid one. */
export function tint(color: string, alpha: number): string {
  const hex = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? hex.split("").map((char) => char + char).join("") : hex.slice(0, 6);
    const [r, g, b] = [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = color.trim().match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  return "transparent";
}

/** Hover is reported by react-native-web but missing from the native type. */
function isHovered(state: PressableStateCallbackType): boolean {
  return (state as PressableStateCallbackType & { hovered?: boolean }).hovered === true;
}

// Typography

export function Heading({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <Text style={{ color: colors.foreground, fontSize: 18, fontWeight: "600", lineHeight: 24 }}>{children}</Text>;
}

export function Title({ children, size = 15 }: { children: ReactNode; size?: number }) {
  const colors = useColors();
  return (
    <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: size, fontWeight: "600", lineHeight: size + 6 }}>
      {children}
    </Text>
  );
}

export function Body({
  children,
  muted,
  mono,
  selectable,
  size = 13,
  numberOfLines,
}: {
  children: ReactNode;
  muted?: boolean;
  mono?: boolean;
  selectable?: boolean;
  size?: number;
  numberOfLines?: number;
}) {
  const colors = useColors();
  return (
    <Text
      selectable={selectable}
      numberOfLines={numberOfLines}
      style={{
        color: muted ? colors.foregroundMuted : colors.foreground,
        fontSize: size,
        lineHeight: Math.round(size * 1.5),
        ...(mono ? { fontFamily: "monospace" } : {}),
      }}
    >
      {children}
    </Text>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <Text style={{ color: colors.statusDanger, fontSize: 13, lineHeight: 19 }}>{children}</Text>;
}

// Layout

export function Row({
  children,
  wrap,
  gap = 8,
  style,
}: {
  children: ReactNode;
  wrap?: boolean;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap, flexWrap: wrap ? "wrap" : "nowrap" }, style]}>
      {children}
    </View>
  );
}

export function Divider() {
  const colors = useColors();
  return <View style={{ height: 1, backgroundColor: colors.border }} />;
}

export function Card({ children, style, dashed }: { children: ReactNode; style?: StyleProp<ViewStyle>; dashed?: boolean }) {
  const colors = useColors();
  return (
    <View
      style={[
        {
          borderWidth: 1,
          borderStyle: dashed ? "dashed" : "solid",
          borderColor: colors.border,
          borderRadius: RADIUS.card,
          backgroundColor: dashed ? "transparent" : colors.surface1,
          overflow: "hidden",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** A tinted square holding an icon, used to lead headers and list items. */
export function IconTile({
  icon,
  provider,
  letter,
  size = 36,
  tone = "accent",
}: {
  icon?: string;
  provider?: string;
  letter?: string;
  size?: number;
  tone?: "accent" | "neutral";
}) {
  const colors = useColors();
  const foreground = tone === "accent" ? colors.accent : colors.foreground;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: tone === "accent" ? tint(colors.accent, 0.12) : colors.surface2,
        borderWidth: tone === "neutral" ? 1 : 0,
        borderColor: colors.border,
      }}
    >
      {provider && ProviderIcon != null ? (
        <ProviderIcon provider={provider} size={Math.round(size * 0.5)} color={foreground} />
      ) : provider ? (
        // ProviderIcon arrived after Paseo 0.18.2; older apps get a generic icon.
        <Icon name={provider === "claude" ? "Asterisk" : "Aperture"} size={Math.round(size * 0.48)} color={foreground} />
      ) : icon ? (
        <Icon name={icon} size={Math.round(size * 0.48)} color={foreground} />
      ) : (
        <Text style={{ color: foreground, fontSize: Math.round(size * 0.42), fontWeight: "600" }}>{letter}</Text>
      )}
    </View>
  );
}

/** The CLI behind a protocol, drawn with Paseo's own provider icon. */
export function ProtocolAvatar({ protocol, size = 40 }: { protocol: Protocol; size?: number }) {
  if (protocol === "acp") return <IconTile icon="Bot" size={size} tone="neutral" />;
  return <IconTile provider={protocol === "anthropic" ? "claude" : "codex"} size={size} tone="neutral" />;
}

/** A titled card section: icon, title, description and actions on top, content below. */
export function Panel({
  icon,
  title,
  description,
  trailing,
  children,
  onPressHeader,
  collapsed,
}: {
  icon: string;
  title: string;
  description?: string;
  trailing?: ReactNode;
  children?: ReactNode;
  onPressHeader?: () => void;
  collapsed?: boolean;
}) {
  const colors = useColors();
  const { layout } = useLook();
  const header = (
    <Row gap={12} style={{ padding: 16 }}>
      <IconTile icon={icon} size={32} />
      <View style={{ flex: 1, gap: 2 }}>
        <Title size={14}>{title}</Title>
        {description ? (
          <Body muted size={12}>
            {description}
          </Body>
        ) : null}
      </View>
      {trailing}
      {onPressHeader ? (
        <Icon name={collapsed ? "ChevronDown" : "ChevronUp"} size={18} color={colors.foregroundMuted} />
      ) : null}
    </Row>
  );
  return (
    <Card>
      {onPressHeader ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ expanded: !collapsed }}
          onPress={onPressHeader}
          style={(state) => ({ backgroundColor: isHovered(state) ? colors.surface2 : "transparent" })}
        >
          {header}
        </Pressable>
      ) : (
        header
      )}
      {children && !collapsed ? (
        <>
          <Divider />
          <View style={{ padding: layout.compact ? 14 : 16, gap: 16 }}>{children}</View>
        </>
      ) : null}
    </Card>
  );
}

// Controls

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  label,
  onPress,
  variant = "secondary",
  icon,
  disabled,
  busy,
  size = "md",
}: {
  label: string;
  onPress(): void;
  variant?: ButtonVariant;
  icon?: string;
  disabled?: boolean;
  busy?: boolean;
  size?: "sm" | "md";
}) {
  const colors = useColors();
  const inactive = disabled || busy;
  const foreground =
    variant === "primary" ? colors.accentForeground : variant === "danger" ? colors.statusDanger : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      disabled={inactive}
      onPress={onPress}
      style={(state) => {
        const hovered = isHovered(state) && !inactive;
        const background =
          variant === "primary"
            ? colors.accent
            : variant === "secondary"
              ? hovered
                ? colors.surface2
                : colors.surface0
              : hovered
                ? variant === "danger"
                  ? tint(colors.statusDanger, 0.1)
                  : colors.surface2
                : "transparent";
        return {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          height: size === "sm" ? 30 : 36,
          paddingHorizontal: size === "sm" ? 10 : 14,
          borderRadius: RADIUS.control,
          borderWidth: variant === "secondary" ? 1 : 0,
          borderColor: colors.border,
          backgroundColor: background,
          opacity: inactive ? 0.45 : state.pressed ? 0.8 : variant === "primary" && hovered ? 0.9 : 1,
        };
      }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={foreground} />
      ) : icon ? (
        <Icon name={icon} size={size === "sm" ? 14 : 16} color={foreground} />
      ) : null}
      <Text style={{ color: foreground, fontSize: size === "sm" ? 12 : 13, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  danger,
  disabled,
}: {
  icon: string;
  label: string;
  onPress(): void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={(state) => ({
        width: 32,
        height: 32,
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: isHovered(state)
          ? danger
            ? tint(colors.statusDanger, 0.1)
            : colors.surface2
          : "transparent",
        opacity: disabled ? 0.4 : state.pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={16} color={danger ? colors.statusDanger : colors.foregroundMuted} />
    </Pressable>
  );
}

export function Toggle({ value, onValueChange, disabled, label }: { value: boolean; onValueChange(value: boolean): void; disabled?: boolean; label: string }) {
  const colors = useColors();
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      disabled={disabled}
      onValueChange={onValueChange}
      trackColor={{ true: colors.accent, false: colors.border }}
      thumbColor="#ffffff"
      // react-native-web colors the active thumb separately; match Paseo's own white thumb.
      {...({ activeThumbColor: "#ffffff" } as object)}
    />
  );
}

export type Tone = "neutral" | "success" | "warning" | "danger" | "accent";

function toneColor(colors: Colors, tone: Tone): string {
  return {
    neutral: colors.foregroundMuted,
    success: colors.statusSuccess,
    warning: colors.statusWarning,
    danger: colors.statusDanger,
    accent: colors.accent,
  }[tone];
}

/** A small tinted label with an optional leading dot. */
export function Pill({ label, tone = "neutral", dot, mono, icon }: { label: string; tone?: Tone; dot?: boolean; mono?: boolean; icon?: string }) {
  const colors = useColors();
  const color = toneColor(colors, tone);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        alignSelf: "flex-start",
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: RADIUS.pill,
        backgroundColor: tone === "neutral" ? colors.surface2 : tint(color, 0.12),
      }}
    >
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} /> : null}
      {icon ? <Icon name={icon} size={12} color={tone === "neutral" ? colors.foregroundMuted : color} /> : null}
      <Text
        style={{
          color: tone === "neutral" ? colors.foregroundMuted : color,
          fontSize: 11,
          fontWeight: "500",
          ...(mono ? { fontFamily: "monospace" } : {}),
        }}
      >
        {label}
      </Text>
    </View>
  );
}

/** A selectable chip. */
export function Chip({
  label,
  detail,
  accessibilityLabel,
  selected,
  onPress,
  icon,
}: {
  label: string;
  /** Muted text after the label, such as a model's limits. */
  detail?: string;
  accessibilityLabel?: string;
  selected?: boolean;
  onPress(): void;
  icon?: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (detail ? `${label} ${detail}` : label)}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={(state) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        borderWidth: 1,
        borderColor: selected ? colors.accent : isHovered(state) ? colors.foregroundMuted : colors.border,
        backgroundColor: selected ? tint(colors.accent, 0.14) : colors.surface0,
        borderRadius: RADIUS.pill,
        paddingHorizontal: 11,
        height: 28,
        opacity: state.pressed ? 0.75 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={13} color={selected ? colors.accent : colors.foregroundMuted} /> : null}
      <Text style={{ color: selected ? colors.accent : colors.foreground, fontSize: 12, fontWeight: selected ? "600" : "400" }}>
        {label}
      </Text>
      {detail ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{detail}</Text> : null}
    </Pressable>
  );
}

/** One choice among a few, drawn as a segmented control. */
export function Segmented<Value extends string>({
  value,
  options,
  onChange,
}: {
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange(value: Value): void;
}) {
  const colors = useColors();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignSelf: "flex-start",
        padding: 3,
        gap: 3,
        borderRadius: RADIUS.control + 2,
        backgroundColor: colors.surface2,
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={(state) => ({
              paddingHorizontal: 12,
              height: 28,
              justifyContent: "center",
              borderRadius: RADIUS.control,
              backgroundColor: selected ? colors.surface0 : isHovered(state) ? tint(colors.foreground, 0.05) : "transparent",
              borderWidth: selected ? 1 : 0,
              borderColor: colors.border,
            })}
          >
            <Text style={{ color: selected ? colors.foreground : colors.foregroundMuted, fontSize: 12, fontWeight: selected ? "600" : "400" }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Spinner() {
  const colors = useColors();
  return <ActivityIndicator size="small" color={colors.foregroundMuted} />;
}

export function useToggle(initial = false): [boolean, () => void] {
  const [value, setValue] = useState(initial);
  return [value, () => setValue((current) => !current)];
}

/** The handler's own message, without the transport's "Request failed: … requestType=…" wrapper. */
export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/(\s+requestType=\S+(\s+code=\S+)?)+\s*$/, "")
    .replace(/^(Request failed:\s*)+/, "")
    .trim();
}
