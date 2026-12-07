import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo, useRef, useState } from "react";
import { PanResponder, Platform, Pressable, Text, TextInput, View, type ViewStyle } from "react-native";
import { Body, IconButton, RADIUS, tint, useColors, useLook } from "./primitives";

/** One model row in the editor. `contextText` stays text while the user types. */
export interface ModelDraft {
  id: string;
  label?: string;
  contextText: string;
}

const ROW_HEIGHT = 44;
const ROW_GAP = 6;
const STRIDE = ROW_HEIGHT + ROW_GAP;

/** "128000", "128k", "1m", "1.5M" → tokens; empty → undefined; anything else → NaN. */
export function parseContext(text: string): number | undefined {
  const trimmed = text.trim().toLowerCase().replace(/[,_\s]/g, "");
  if (!trimmed) return undefined;
  const match = trimmed.match(/^(\d+(?:\.\d+)?)([km])?$/);
  if (!match) return Number.NaN;
  const value = Number(match[1]) * (match[2] === "m" ? 1_000_000 : match[2] === "k" ? 1_000 : 1);
  return Number.isInteger(value) && value >= 1_000 && value <= 100_000_000 ? value : Number.NaN;
}

/** 128000 → "128K", 1000000 → "1M", 258400 → "258.4K". */
export function formatContext(tokens: number): string {
  if (tokens >= 1_000_000 && tokens % 100_000 === 0) return `${tokens / 1_000_000}M`;
  if (tokens >= 1_000) return `${Number((tokens / 1_000).toFixed(1))}K`;
  return String(tokens);
}

function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

interface DragState {
  index: number;
  dy: number;
}

function targetIndex(drag: DragState, count: number): number {
  return Math.max(0, Math.min(count - 1, drag.index + Math.round(drag.dy / STRIDE)));
}

/** How far a non-dragged row shifts to make room while another row is dragged over it. */
function shiftFor(index: number, drag: DragState | null, count: number): number {
  if (!drag || index === drag.index) return 0;
  const target = targetIndex(drag, count);
  if (drag.index < index && index <= target) return -STRIDE;
  if (target <= index && index < drag.index) return STRIDE;
  return 0;
}

function DragHandle({
  index,
  count,
  label,
  onDrag,
  onDrop,
  onMove,
}: {
  index: number;
  count: number;
  label: string;
  onDrag(drag: DragState | null): void;
  onDrop(from: number, to: number): void;
  onMove(from: number, to: number): void;
}) {
  const colors = useColors();
  // Handlers read the latest index and count through refs; the responder itself is made once.
  const latest = useRef({ index, count, onDrag, onDrop });
  latest.current = { index, count, onDrag, onDrop };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => latest.current.onDrag({ index: latest.current.index, dy: 0 }),
        onPanResponderMove: (_event, gesture) => latest.current.onDrag({ index: latest.current.index, dy: gesture.dy }),
        onPanResponderRelease: (_event, gesture) => {
          const { index: from, count: total } = latest.current;
          latest.current.onDrag(null);
          const to = targetIndex({ index: from, dy: gesture.dy }, total);
          if (to !== from) latest.current.onDrop(from, to);
        },
        onPanResponderTerminate: () => latest.current.onDrag(null),
      }),
    [],
  );
  const webCursor = (Platform.OS === "web" ? { cursor: "grab" } : {}) as ViewStyle;
  return (
    <View
      {...responder.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`拖动调整 ${label} 的顺序`}
      accessibilityActions={[
        { name: "increment", label: "下移" },
        { name: "decrement", label: "上移" },
      ]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "decrement" && index > 0) onMove(index, index - 1);
        if (event.nativeEvent.actionName === "increment" && index < count - 1) onMove(index, index + 1);
      }}
      style={[{ width: 22, height: ROW_HEIGHT, alignItems: "center", justifyContent: "center" }, webCursor]}
    >
      <Icon name="GripVertical" size={16} color={colors.foregroundMuted} />
    </View>
  );
}

function ContextInput({
  value,
  placeholder,
  invalid,
  label,
  onChange,
}: {
  value: string;
  placeholder: string;
  invalid: boolean;
  label: string;
  onChange(text: string): void;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      accessibilityLabel={`${label} 的上下文大小`}
      value={value}
      onChangeText={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      placeholderTextColor={colors.foregroundMuted}
      autoCapitalize="none"
      autoCorrect={false}
      style={{
        width: 104,
        height: 30,
        paddingHorizontal: 8,
        borderRadius: RADIUS.control - 2,
        borderWidth: 1,
        borderColor: invalid ? colors.statusDanger : focused ? colors.accent : colors.border,
        backgroundColor: colors.surface1,
        color: colors.foreground,
        fontSize: 12,
        fontFamily: "monospace",
        textAlign: "right",
      }}
    />
  );
}

export function ModelList({
  models,
  defaultModel,
  builtin,
  onChange,
  onDefault,
  onRemove,
}: {
  models: ModelDraft[];
  defaultModel: string;
  /** Windows the CLI already knows, by model ID; such models may leave the size empty. */
  builtin: ReadonlyMap<string, number | null>;
  onChange(models: ModelDraft[]): void;
  onDefault(id: string): void;
  onRemove(id: string): void;
}) {
  const colors = useColors();
  const { layout } = useLook();
  const [drag, setDrag] = useState<DragState | null>(null);
  const move = (from: number, to: number) => onChange(moveItem(models, from, to));

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingLeft: 40, gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Body muted size={11}>
            模型
          </Body>
        </View>
        <View style={{ width: 104, alignItems: "flex-end" }}>
          <Body muted size={11}>
            上下文（token）
          </Body>
        </View>
        <View style={{ width: 32 }} />
      </View>
      <View style={{ gap: ROW_GAP }}>
        {models.map((model, index) => {
          const isDefault = model.id === defaultModel;
          const dragging = drag?.index === index;
          const parsed = parseContext(model.contextText);
          const known = builtin.get(model.id);
          const placeholder = known ? `内置 ${formatContext(known)}` : "CLI 默认";
          const translateY = dragging ? drag.dy : shiftFor(index, drag, models.length);
          return (
            <View
              key={model.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: layout.compact ? 6 : 10,
                height: ROW_HEIGHT,
                paddingRight: 6,
                paddingLeft: 4,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: dragging ? colors.accent : isDefault ? tint(colors.accent, 0.5) : colors.border,
                backgroundColor: isDefault ? tint(colors.accent, 0.06) : colors.surface0,
                transform: [{ translateY }],
                zIndex: dragging ? 10 : 0,
                opacity: dragging ? 0.92 : 1,
                ...(dragging ? { shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 } : {}),
              }}
            >
              <DragHandle
                index={index}
                count={models.length}
                label={model.id}
                onDrag={setDrag}
                onDrop={move}
                onMove={move}
              />
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel={`设 ${model.id} 为默认模型`}
                accessibilityState={{ checked: isDefault }}
                onPress={() => onDefault(model.id)}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}
              >
                <View
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: 8,
                    borderWidth: isDefault ? 5 : 1.5,
                    borderColor: isDefault ? colors.accent : colors.foregroundMuted,
                  }}
                />
                <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontSize: 13, fontFamily: "monospace" }}>
                  {model.id}
                </Text>
                {isDefault ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>默认</Text> : null}
              </Pressable>
              <ContextInput
                value={model.contextText}
                placeholder={placeholder}
                invalid={Number.isNaN(parsed)}
                label={model.id}
                onChange={(contextText) =>
                  onChange(models.map((item) => (item.id === model.id ? { ...item, contextText } : item)))
                }
              />
              <IconButton icon="X" label={`移除 ${model.id}`} onPress={() => onRemove(model.id)} />
            </View>
          );
        })}
      </View>
    </View>
  );
}
