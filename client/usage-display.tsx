import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { usageQueryRpc } from "../shared/rpc";
import type { ProviderView } from "../shared/types";
import { formatAmount } from "../shared/usage";
import { errorMessage, useColors } from "./primitives";
import { useI18n } from "./strings";

export const USAGE_QUERY_KEY = ["custom-providers", "usage"] as const;

/**
 * The provider's balance. Refreshes on the provider's interval while something shows it; an
 * interval of 0 only queries when the user presses refresh.
 */
export function useProviderUsage(provider: ProviderView) {
  const query = useRpc(usageQueryRpc);
  const { lang } = useI18n();
  const queryClient = useQueryClient();
  const enabled = provider.usage?.enabled === true && provider.status !== "needs_key";
  const intervalMs = (provider.usage?.intervalMin ?? 0) * 60_000;
  const key = [...USAGE_QUERY_KEY, provider.id];
  const usage = useQuery({
    queryKey: key,
    queryFn: async () => (await query({ id: provider.id, force: false, lang })).result,
    enabled,
    refetchInterval: intervalMs > 0 ? intervalMs : false,
    staleTime: intervalMs > 0 ? intervalMs : Infinity,
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: async () => (await query({ id: provider.id, force: true, lang })).result,
    onSuccess: (result) => queryClient.setQueryData(key, result),
  });
  return { enabled, usage, refresh };
}

/** Teal for the balance amount: deeper on light themes so it stays readable, brighter on dark ones. */
function amountColor(background: string): string {
  const hex = background.trim().match(/^#([0-9a-f]{6})/i)?.[1];
  const rgb = hex
    ? [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16))
    : background.match(/\d+(\.\d+)?/g)?.slice(0, 3).map(Number);
  const dark = rgb && rgb.length === 3 ? (0.299 * rgb[0]! + 0.587 * rgb[1]! + 0.114 * rgb[2]!) / 255 < 0.5 : false;
  return dark ? "#2dd4bf" : "#0d9488";
}

/**
 * One line: wallet icon, balance (or state), refresh button. `compact` drops the plan name and
 * the used/total detail for the sidebar panel. Only the balance amount is teal.
 */
export function UsageLine({ provider, compact }: { provider: ProviderView; compact?: boolean }) {
  const colors = useColors();
  const { t } = useI18n();
  const { enabled, usage, refresh } = useProviderUsage(provider);
  if (!enabled) return null;

  const result = refresh.data ?? usage.data;
  const busy = usage.isFetching || refresh.isPending;
  const error = refresh.error ?? usage.error;
  const teal = { color: amountColor(colors.surface0) };

  let tone: string = colors.foregroundMuted;
  let content: ReactNode;
  if (error) {
    content = errorMessage(error);
    tone = colors.statusDanger;
  } else if (result === undefined) {
    content = t("usage.querying");
  } else if (result === null) {
    content = t("usage.pressRefresh");
  } else if (!result.ok) {
    content = result.message || t("usage.failed");
    tone = colors.statusWarning;
  } else {
    tone = colors.foreground;
    const remaining =
      result.remaining !== undefined ? (
        <>
          {t("usage.balance")} <Text style={teal}>{formatAmount(result.remaining, result.unit)}</Text>
        </>
      ) : null;
    const quota =
      result.used !== undefined && result.total !== undefined
        ? t("usage.used", { used: formatAmount(result.used, result.unit), total: formatAmount(result.total, result.unit) })
        : null;
    if (compact) {
      content = remaining ?? quota ?? "—";
    } else {
      content = (
        <>
          {result.planName ? `${result.planName} · ` : ""}
          {remaining}
          {remaining && quota ? " · " : ""}
          {quota}
          {!remaining && !quota ? t("usage.noBalance") : ""}
        </>
      );
    }
  }
  const checkedAt = result?.checkedAt ? new Date(result.checkedAt) : null;

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
      <Icon name="Wallet" size={compact ? 12 : 14} color={colors.foregroundMuted} />
      <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: tone }}>
        {content}
      </Text>
      {!compact && checkedAt && result?.ok ? (
        <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
          {checkedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("usage.refresh", { name: provider.label })}
        disabled={busy}
        onPress={() => refresh.mutate()}
        hitSlop={8}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, padding: 2 })}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.foregroundMuted} />
        ) : (
          <Icon name="RefreshCw" size={compact ? 12 : 13} color={colors.foregroundMuted} />
        )}
      </Pressable>
    </View>
  );
}
