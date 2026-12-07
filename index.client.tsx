import type { PluginClientContext, PluginScreenProps, PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Manager } from "./client/manager";

function SettingsEntry(props: PluginSurfaceProps) {
  return <Manager theme={props.theme} layout={props.layout} host={props.host} embedded />;
}

function ManagerScreen(props: PluginScreenProps) {
  return <Manager theme={props.theme} layout={props.layout} host={props.host} initialAction={props.params.action} />;
}

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addSettingsScreen({ id: "providers", title: "Custom Provider", icon: "Plug", Component: SettingsEntry }),
    client.addScreen({ id: "manager", title: "Custom Provider", Component: ManagerScreen }),
    client.addCommandCenterItem({
      id: "add-provider",
      title: "添加 Custom Provider",
      icon: "Plug",
      keywords: ["provider", "custom", "model", "自定义", "模型", "服务商"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: "manager", params: { action: "new" } });
      },
    }),
    client.addCommandCenterItem({
      id: "manage-providers",
      title: "管理 Custom Provider",
      icon: "Plug",
      keywords: ["provider", "custom", "自定义", "服务商"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: "manager" });
      },
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
