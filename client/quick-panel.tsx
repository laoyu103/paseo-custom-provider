import { useRpc, type PluginHostProps, type PluginPopoverProps, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { listRpc, setEnabledRpc } from "../shared/rpc";
import type { ProviderView } from "../shared/types";
import {
  Body,
  Button,
  Divider,
  errorMessage,
  ErrorText,
  LookProvider,
  ProtocolAvatar,
  Row,
  Spinner,
  tint,
  Title,
  Toggle,
  useColors,
  useLook,
} from "./primitives";
import { LIST_QUERY_KEY } from "./queries";
import { useI18n } from "./strings";
import { UsageLine } from "./usage-display";

export const MANAGER_SCREEN = "manager";
export const SIDEBAR_ICON = "PlugZap";

function useProviderList() {
  const list = useRpc(listRpc);
  return useQuery({ queryKey: LIST_QUERY_KEY, queryFn: () => list({}) });
}

function StatusDot({ provider }: { provider: ProviderView }) {
  const colors = useColors();
  const color =
    provider.status === "active"
      ? colors.statusSuccess
      : provider.status === "needs_key"
        ? colors.statusWarning
        : provider.status === "missing"
          ? colors.statusDanger
          : colors.foregroundMuted;
  return <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />;
}

function ProviderRow({ provider, onOpen }: { provider: ProviderView; onOpen(): void }) {
  const colors = useColors();
  const { t, lang } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const setEnabled = useRpc(setEnabledRpc);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setEnabled({ id: provider.id, enabled, lang }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY }),
    onError: (error) => toast.error(errorMessage(error)),
  });
  const needsKey = provider.status === "needs_key";
  const missing = provider.status === "missing";
  const warning = needsKey ? t("panel.needsKey") : missing ? t("panel.missing") : null;

  return (
    <Row gap={10} style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("panel.edit", { name: provider.label })}
        onPress={onOpen}
        style={(state) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          marginVertical: -4,
          marginLeft: -6,
          paddingVertical: 4,
          paddingLeft: 6,
          borderRadius: 8,
          backgroundColor: (state as typeof state & { hovered?: boolean }).hovered ? colors.surface2 : "transparent",
        })}
      >
        <ProtocolAvatar protocol={provider.protocol} size={30} />
        <View style={{ flex: 1, gap: 1 }}>
          <Row gap={6}>
            <StatusDot provider={provider} />
            <View style={{ flex: 1 }}>
              <Title size={13}>{provider.label}</Title>
            </View>
          </Row>
          {warning ? (
            <Text numberOfLines={1} style={{ fontSize: 12, color: needsKey ? colors.statusWarning : colors.statusDanger }}>
              {warning}
            </Text>
          ) : null}
          <UsageLine provider={provider} compact />
        </View>
      </Pressable>
      <Toggle
        label={t("list.enable", { name: provider.label })}
        value={provider.enabled}
        disabled={needsKey || missing || toggle.isPending}
        onValueChange={(value) => toggle.mutate(value)}
      />
    </Row>
  );
}

function QuickPanelBody({ close, openScreen }: Pick<PluginPopoverProps, "close" | "openScreen">) {
  const colors = useColors();
  const { layout } = useLook();
  const { t } = useI18n();
  const query = useProviderList();
  const go = (params: Record<string, string>) => {
    close();
    openScreen({ screenId: MANAGER_SCREEN, params });
  };
  const providers = query.data?.managed ?? [];
  const active = providers.filter((provider) => provider.status === "active").length;
  const pending = providers.filter((provider) => provider.status === "needs_key").length;

  return (
    // The host popover draws the frame and background; the panel only lays out its content.
    <View style={{ width: layout.compact ? "100%" : 320 }}>
      <Row gap={10} style={{ paddingHorizontal: 12, paddingTop: 4, paddingBottom: 10 }}>
        <View style={{ flex: 1, gap: 1 }}>
          <Title size={14}>Custom Provider</Title>
          <Body muted size={12}>
            {query.data
              ? providers.length === 0
                ? t("panel.empty")
                : t("panel.summary", { count: providers.length, active })
              : t("panel.loading")}
          </Body>
        </View>
      </Row>

      {pending > 0 ? (
        <Row
          gap={8}
          style={{
            marginHorizontal: 12,
            marginBottom: 8,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: 8,
            backgroundColor: tint(colors.statusWarning, 0.12),
          }}
        >
          <Icon name="TriangleAlert" size={14} color={colors.statusWarning} />
          <Text style={{ flex: 1, fontSize: 12, color: colors.statusWarning }}>{t("panel.pending", { count: pending })}</Text>
        </Row>
      ) : null}

      <Divider />
      {query.isPending ? (
        <Row gap={8} style={{ padding: 16, justifyContent: "center" }}>
          <Spinner />
          <Body muted size={12}>
            {t("panel.loadingProviders")}
          </Body>
        </Row>
      ) : query.error ? (
        <View style={{ padding: 14, gap: 8 }}>
          <ErrorText>{t("panel.loadFailed", { error: errorMessage(query.error) })}</ErrorText>
          <Button size="sm" icon="RefreshCw" label={t("common.retry")} onPress={() => query.refetch()} />
        </View>
      ) : providers.length === 0 ? (
        <View style={{ padding: 16, gap: 4, alignItems: "center" }}>
          <Body muted size={12}>
            {t("panel.emptyHint")}
          </Body>
        </View>
      ) : (
        <View style={{ paddingVertical: 4 }}>
          {providers.map((provider) => (
            <ProviderRow key={provider.id} provider={provider} onOpen={() => go({ action: "edit", id: provider.id })} />
          ))}
        </View>
      )}
      <Divider />

      <Row gap={8} style={{ paddingHorizontal: 4, paddingTop: 10, justifyContent: "flex-end" }}>
        <Button size="sm" variant="ghost" icon="Settings2" label={t("panel.manage")} onPress={() => go({})} />
        <Button size="sm" variant="primary" icon="Plus" label={t("list.add")} onPress={() => go({ action: "new" })} />
      </Row>
    </View>
  );
}

function QuickPanel(props: PluginPopoverProps) {
  return (
    <LookProvider theme={props.theme} layout={props.layout}>
      <QuickPanelBody close={props.close} openScreen={props.openScreen} />
    </LookProvider>
  );
}

/**
 * A warning count on the sidebar row when a provider still needs its key. It renders outside the
 * plugin's LookProvider, so it takes the theme from the sidebar item's props.
 */
function PendingBadge({ colors }: { colors: PluginHostProps["theme"]["colors"] }) {
  const { t } = useI18n();
  const query = useProviderList();
  const pending = query.data?.managed.filter((provider) => provider.status === "needs_key").length ?? 0;
  if (pending === 0) return null;
  return (
    <View
      accessibilityLabel={t("panel.pendingBadge", { count: pending })}
      style={{
        minWidth: 18,
        height: 18,
        paddingHorizontal: 5,
        borderRadius: 9,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: tint(colors.statusWarning, 0.18),
      }}
    >
      <Text style={{ color: colors.statusWarning, fontSize: 11, fontWeight: "600" }}>{pending}</Text>
    </View>
  );
}

export function SidebarItem({ theme, currentScreen, openScreen, openPopover }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon={SIDEBAR_ICON}
      label="Custom Provider"
      active={currentScreen?.screenId === MANAGER_SCREEN}
      trailing={<PendingBadge colors={theme.colors} />}
      onPress={() => {
        // Older apps may lack popovers: fall back to the full screen.
        if (typeof openPopover === "function") openPopover(QuickPanel);
        else openScreen({ screenId: MANAGER_SCREEN });
      }}
    />
  );
}
