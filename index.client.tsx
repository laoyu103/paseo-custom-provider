import type { PluginClientContext, PluginScreenProps, PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Manager } from "./client/manager";
import { MANAGER_SCREEN, SIDEBAR_ICON, SidebarItem } from "./client/quick-panel";
import { commandTitles } from "./client/strings";

function SettingsEntry(props: PluginSurfaceProps) {
  return <Manager theme={props.theme} layout={props.layout} host={props.host} embedded />;
}

function ManagerScreen(props: PluginScreenProps) {
  return (
    <Manager
      theme={props.theme}
      layout={props.layout}
      host={props.host}
      entry={{ action: props.params.action, providerId: props.params.id }}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addSettingsScreen({ id: "providers", title: "Custom Provider", icon: SIDEBAR_ICON, Component: SettingsEntry }),
    client.addScreen({ id: MANAGER_SCREEN, title: "Custom Provider", Component: ManagerScreen }),
    client.addSidebarFooterItem({ id: "quick-panel", title: "Custom Provider", Component: SidebarItem }),
    client.addCommandCenterItem({
      id: "add-provider",
      title: commandTitles ? commandTitles.message("add") : "Add custom provider",
      icon: SIDEBAR_ICON,
      keywords: ["provider", "custom", "model", "自定义", "模型", "服务商"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: MANAGER_SCREEN, params: { action: "new" } });
      },
    }),
    client.addCommandCenterItem({
      id: "manage-providers",
      title: commandTitles ? commandTitles.message("manage") : "Manage custom providers",
      icon: SIDEBAR_ICON,
      keywords: ["provider", "custom", "自定义", "服务商"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: MANAGER_SCREEN });
      },
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
