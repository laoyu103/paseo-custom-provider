import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Loading, ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { listRpc } from "../shared/rpc";
import type { ProviderView } from "../shared/types";
import { ExportView, ImportView } from "./import-export";
import { Button, Card, errorMessage, ErrorText, LookProvider } from "./primitives";
import { ProviderEditor, type EditorTarget } from "./provider-editor";
import { ProviderList } from "./provider-list";
import { LIST_QUERY_KEY } from "./queries";
import { useI18n } from "./strings";
import { TemplatePicker } from "./template-picker";

type Page =
  | { kind: "list" }
  | { kind: "pick" }
  | { kind: "editor"; target: EditorTarget }
  | { kind: "import" }
  | { kind: "export" };

function editorKey(target: EditorTarget): string {
  return target.kind === "new" ? `new:${target.templateId}` : `${target.kind}:${target.provider.id}`;
}

/** How the screen was opened: `new` starts at the template picker, `edit` opens `providerId`. */
export interface ManagerEntry {
  action?: string;
  providerId?: string;
}

function ManagerBody({ entry }: { entry: ManagerEntry }) {
  const { t } = useI18n();
  const list = useRpc(listRpc);
  const query = useQuery({ queryKey: LIST_QUERY_KEY, queryFn: () => list({}) });
  const [page, setPage] = useState<Page>(() => (entry.action === "new" ? { kind: "pick" } : { kind: "list" }));
  const [pendingEdit, setPendingEdit] = useState(entry.action === "edit" ? entry.providerId : undefined);
  const back = () => setPage({ kind: "list" });

  // An edit request waits for the list, then opens that provider once.
  useEffect(() => {
    if (!pendingEdit || !query.data) return;
    const provider = query.data.managed.find((item) => item.id === pendingEdit);
    if (provider) setPage({ kind: "editor", target: { kind: "edit", provider } });
    setPendingEdit(undefined);
  }, [pendingEdit, query.data]);

  const takenIds = useMemo(() => {
    const data = query.data;
    if (!data) return new Set<string>();
    return new Set([...data.managed.map((provider) => provider.id), ...data.reservedIds]);
  }, [query.data]);

  if (query.isPending) return <Loading />;
  if (query.error) {
    return (
      <Card>
        <View style={{ padding: 16, gap: 12 }}>
          <ErrorText>{t("manager.loadFailed", { error: errorMessage(query.error) })}</ErrorText>
          <View style={{ alignItems: "flex-start" }}>
            <Button icon="RefreshCw" label={t("common.retry")} onPress={() => query.refetch()} />
          </View>
        </View>
      </Card>
    );
  }

  const data = query.data;
  switch (page.kind) {
    case "pick":
      return (
        <TemplatePicker
          onPick={(templateId) => setPage({ kind: "editor", target: { kind: "new", templateId } })}
          onCancel={back}
        />
      );
    case "editor":
      return <ProviderEditor key={editorKey(page.target)} target={page.target} takenIds={takenIds} onClose={back} />;
    case "import":
      return <ImportView onClose={back} />;
    case "export":
      return <ExportView providers={data.managed} onClose={back} />;
    default:
      return (
        <ProviderList
          managed={data.managed}
          unmanaged={data.unmanaged}
          onAdd={() => setPage({ kind: "pick" })}
          onEdit={(provider: ProviderView) => setPage({ kind: "editor", target: { kind: "edit", provider } })}
          onDuplicate={(provider: ProviderView) => setPage({ kind: "editor", target: { kind: "duplicate", provider } })}
          onImport={() => setPage({ kind: "import" })}
          onExport={() => setPage({ kind: "export" })}
        />
      );
  }
}

/**
 * `embedded` is the Settings > Plugins page, which already pads and scrolls its content; the
 * standalone screen opened from the Command Center needs its own.
 */
export function Manager({
  theme,
  layout,
  entry = {},
  embedded,
}: PluginHostProps & { entry?: ManagerEntry; embedded?: boolean }) {
  const body = <ManagerBody entry={entry} />;
  if (embedded) {
    return (
      <LookProvider theme={theme} layout={layout}>
        <View style={{ paddingTop: 4, paddingBottom: 24 }}>{body}</View>
      </LookProvider>
    );
  }
  return (
    <LookProvider theme={theme} layout={layout}>
      <ScrollView style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
        <View
          style={{
            paddingHorizontal: layout.compact ? 16 : 24,
            paddingVertical: layout.compact ? 16 : 20,
            maxWidth: 880,
            width: "100%",
            alignSelf: "center",
          }}
        >
          {body}
        </View>
      </ScrollView>
    </LookProvider>
  );
}
