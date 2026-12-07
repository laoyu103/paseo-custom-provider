import { TextInput } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { RADIUS, useColors } from "./primitives";

export function Field({
  label,
  hint,
  error,
  trailing,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "500" }}>{label}</Text>
        {trailing}
      </View>
      {children}
      {error ? (
        <Text style={{ color: colors.statusDanger, fontSize: 12, lineHeight: 17 }}>{error}</Text>
      ) : hint ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Input({
  value,
  onChangeText,
  placeholder,
  secure,
  multiline,
  mono,
  editable = true,
  invalid,
  minHeight,
  numeric,
  accessibilityLabel,
}: {
  value: string;
  onChangeText(text: string): void;
  placeholder?: string;
  secure?: boolean;
  multiline?: boolean;
  mono?: boolean;
  editable?: boolean;
  invalid?: boolean;
  /** Height of a multiline input. */
  minHeight?: number;
  numeric?: boolean;
  accessibilityLabel: string;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      accessibilityLabel={accessibilityLabel}
      value={value}
      onChangeText={onChangeText}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      placeholderTextColor={colors.foregroundMuted}
      secureTextEntry={secure}
      multiline={multiline}
      editable={editable}
      keyboardType={numeric ? "number-pad" : "default"}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      style={{
        color: editable ? colors.foreground : colors.foregroundMuted,
        backgroundColor: colors.surface0,
        borderWidth: 1,
        borderColor: invalid ? colors.statusDanger : focused ? colors.accent : colors.border,
        borderRadius: RADIUS.control,
        paddingHorizontal: 12,
        paddingVertical: multiline ? 10 : 0,
        fontSize: 13,
        ...(multiline ? { minHeight: minHeight ?? 120, textAlignVertical: "top" as const } : { height: 38 }),
        ...(mono ? { fontFamily: "monospace" } : {}),
      }}
    />
  );
}

/** Splits a command line into arguments, honoring single and double quotes. */
export function splitCommand(line: string): string[] {
  const args: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let started = false;
  for (const char of line.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started || current) args.push(current);
      current = "";
      started = false;
    } else {
      current += char;
    }
  }
  if (started || current) args.push(current);
  return args;
}

export function joinCommand(args: string[]): string {
  return args.map((arg) => (/[\s"']/.test(arg) || arg === "" ? JSON.stringify(arg) : arg)).join(" ");
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function parseEnv(text: string): { env: Record<string, string>; error: string | null } {
  const env: Record<string, string> = {};
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    const name = separator > 0 ? line.slice(0, separator).trim() : "";
    if (!ENV_NAME.test(name)) return { env, error: `第 ${index + 1} 行格式应为 KEY=VALUE` };
    env[name] = line.slice(separator + 1).trim();
  }
  return { env, error: null };
}

export function formatEnv(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([name, value]) => `${name}=${value}`)
    .join("\n");
}
