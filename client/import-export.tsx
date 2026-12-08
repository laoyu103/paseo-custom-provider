import { useRpc } from "@getpaseo/plugin/client";
import { copyText, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { pick } from "../shared/i18n";
import { exportRpc, importApplyRpc, importPreviewRpc } from "../shared/rpc";
import { PROTOCOL_LABELS } from "../shared/templates";
import { PROVIDER_ID_PATTERN, type ImportDecision, type ImportPreviewItem, type ProviderView } from "../shared/types";
import { Field, Input } from "./form-parts";
import {
  Body,
  Button,
  Card,
  errorMessage,
  ErrorText,
  Heading,
  IconButton,
  Panel,
  Pill,
  ProtocolAvatar,
  Row,
  Segmented,
  Title,
  Toggle,
} from "./primitives";
import { LIST_QUERY_KEY } from "./queries";
import { useI18n } from "./strings";
import { downloadTextFile, FileTooLargeError, filesSupported, pickTextFile } from "./web";

/** e.g. `paseo-custom-providers-2026-12-08.json`, flagged when it holds plain-text keys. */
function exportFileName(includeKeys: boolean): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `paseo-custom-providers-${date}${includeKeys ? "-with-keys" : ""}.json`;
}

function PageHeader({ title, subtitle, onBack }: { title: string; subtitle: string; onBack(): void }) {
  const { t } = useI18n();
  return (
    <Row gap={12}>
      <IconButton icon="ArrowLeft" label={t("common.back")} onPress={onBack} />
      <View style={{ flex: 1, gap: 2 }}>
        <Heading>{title}</Heading>
        <Body muted size={12}>
          {subtitle}
        </Body>
      </View>
    </Row>
  );
}

export function ExportView({ providers, onClose }: { providers: ProviderView[]; onClose(): void }) {
  const { t } = useI18n();
  const toast = useToast();
  const runExport = useRpc(exportRpc);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(providers.map((provider) => provider.id)));
  const [includeKeys, setIncludeKeys] = useState(false);
  const [confirmKeys, setConfirmKeys] = useState(false);
  const exporting = useMutation({
    mutationFn: async (mode: "download" | "copy") => {
      const { json, count } = await runExport({ ids: [...selected], includeKeys });
      if (mode === "download") {
        const name = exportFileName(includeKeys);
        downloadTextFile(name, json);
        return t("export.downloaded", { count, name });
      }
      await copyText(json);
      return t("export.copied", { count });
    },
    onSuccess: (message) => toast.show(message, { variant: "success" }),
  });

  const toggle = (id: string, value: boolean) => {
    exporting.reset();
    setSelected((current) => {
      const next = new Set(current);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  return (
    <View style={{ gap: 16 }}>
      <PageHeader title={t("export.title")} subtitle={t("export.subtitle")} onBack={onClose} />
      <Panel icon="ListChecks" title={t("export.select")} description={t("export.selected", { count: selected.size, total: providers.length })}>
        <View style={{ gap: 10 }}>
          {providers.map((provider) => (
            <Row key={provider.id} gap={12}>
              <ProtocolAvatar protocol={provider.protocol} size={30} />
              <View style={{ flex: 1 }}>
                <Title size={13}>{provider.label}</Title>
                <Body muted size={12}>
                  {provider.id}
                </Body>
              </View>
              <Toggle
                label={t("export.toggle", { name: provider.label })}
                value={selected.has(provider.id)}
                onValueChange={(value) => toggle(provider.id, value)}
              />
            </Row>
          ))}
        </View>
      </Panel>
      <Panel
        icon="KeyRound"
        title={t("export.keys")}
        description={t("export.keysHint")}
        trailing={
          <Toggle
            label={t("export.keys")}
            value={includeKeys}
            onValueChange={(value) => {
              exporting.reset();
              if (value) setConfirmKeys(true);
              else setIncludeKeys(false);
            }}
          />
        }
      />
      <Row gap={8} wrap style={{ justifyContent: "flex-end" }}>
        <Button
          variant={filesSupported ? "secondary" : "primary"}
          icon="Copy"
          label={t("export.copyJson")}
          disabled={selected.size === 0 || exporting.isPending}
          busy={exporting.isPending && exporting.variables === "copy"}
          onPress={() => exporting.mutate("copy")}
        />
        {filesSupported ? (
          <Button
            variant="primary"
            icon="Download"
            label={t("export.download")}
            disabled={selected.size === 0 || exporting.isPending}
            busy={exporting.isPending && exporting.variables === "download"}
            onPress={() => exporting.mutate("download")}
          />
        ) : null}
      </Row>
      {exporting.error ? <ErrorText>{errorMessage(exporting.error)}</ErrorText> : null}
      <Modal title={t("export.confirmTitle")} open={confirmKeys} onOpenChange={setConfirmKeys}>
        <Modal.Content>
          <Body>{t("export.confirmBody")}</Body>
          <Row style={{ justifyContent: "flex-end" }}>
            <Button label={t("common.cancel")} onPress={() => setConfirmKeys(false)} />
            <Button
              variant="primary"
              label={t("export.confirm")}
              onPress={() => {
                setIncludeKeys(true);
                setConfirmKeys(false);
              }}
            />
          </Row>
        </Modal.Content>
      </Modal>
    </View>
  );
}

type DecisionChoice = "skip" | "overwrite" | "rename";

function DecisionCard({
  item,
  choice,
  newId,
  onChange,
}: {
  item: ImportPreviewItem;
  choice: DecisionChoice;
  newId: string;
  onChange(choice: DecisionChoice, newId: string): void;
}) {
  const { t, lang } = useI18n();
  const options = [
    { label: t("import.skip"), value: "skip" as const },
    ...(item.overwritable ? [{ label: t("import.overwrite"), value: "overwrite" as const }] : []),
    { label: t("import.rename"), value: "rename" as const },
  ];
  return (
    <Card>
      <View style={{ padding: 14, gap: 12 }}>
        <Row gap={12}>
          <ProtocolAvatar protocol={item.protocol} size={32} />
          <View style={{ flex: 1, gap: 2 }}>
            <Title size={14}>{item.label}</Title>
            <Body muted size={12}>
              {item.id} · {pick(PROTOCOL_LABELS[item.protocol], lang)}
            </Body>
          </View>
          <Row gap={6}>
            {!item.hasKey ? <Pill label={t("import.noKey")} tone="warning" /> : null}
            {item.conflict ? <Pill label={t("import.conflict")} tone="danger" dot /> : <Pill label={t("import.new")} tone="success" dot />}
          </Row>
        </Row>
        {item.conflict ? (
          <View style={{ gap: 10 }}>
            <Segmented value={choice} options={options} onChange={(value) => onChange(value, newId)} />
            {choice === "rename" ? (
              <Field label={t("import.newId")} error={PROVIDER_ID_PATTERN.test(newId) ? null : t("editor.idInvalid")}>
                <Input
                  accessibilityLabel={t("import.newIdOf", { id: item.id })}
                  value={newId}
                  onChangeText={(text) => onChange(choice, text.toLowerCase())}
                  invalid={!PROVIDER_ID_PATTERN.test(newId)}
                  mono
                />
              </Field>
            ) : null}
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/** Large enough for a whole Paseo config.json; anything bigger is not something we exported. */
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export function ImportView({ onClose }: { onClose(): void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const preview = useRpc(importPreviewRpc);
  const apply = useRpc(importApplyRpc);
  const [json, setJson] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, { choice: DecisionChoice; newId: string }>>({});

  const previewing = useMutation({
    mutationFn: (text: string) => preview({ json: text, lang }),
    onSuccess: ({ items }) =>
      setChoices(Object.fromEntries(items.map((item) => [item.id, { choice: "skip" as const, newId: `${item.id}-imported` }]))),
  });

  const applying = useMutation({
    mutationFn: () => {
      const decisions: Record<string, ImportDecision> = {};
      for (const item of previewing.data?.items ?? []) {
        if (!item.conflict) continue;
        const entry = choices[item.id] ?? { choice: "skip", newId: "" };
        decisions[item.id] = entry.choice === "rename" ? { action: "rename", newId: entry.newId } : { action: entry.choice };
      }
      return apply({ json, decisions, lang });
    },
    onSuccess: async ({ imported, needsKey }) => {
      await queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY });
      toast.show(
        needsKey.length > 0
          ? t("import.doneNeedsKey", { count: imported.length, pending: needsKey.length })
          : t("import.done", { count: imported.length }),
        { variant: needsKey.length > 0 ? "warning" : "success" },
      );
      onClose();
    },
  });

  const chooseFile = () => {
    pickTextFile(".json,application/json", MAX_IMPORT_BYTES).then(
      (file) => {
        if (!file) return;
        setJson(file.text);
        setFileName(file.name);
        applying.reset();
        previewing.mutate(file.text);
      },
      (error) =>
        toast.error(
          error instanceof FileTooLargeError ? t("import.fileTooLarge", { size: error.maxBytes / 1024 / 1024 }) : errorMessage(error),
        ),
    );
  };

  const items = previewing.data?.items ?? [];
  const renameInvalid = items.some(
    (item) => item.conflict && choices[item.id]?.choice === "rename" && !PROVIDER_ID_PATTERN.test(choices[item.id]!.newId),
  );

  return (
    <View style={{ gap: 16 }}>
      <PageHeader title={t("import.title")} subtitle={t("import.subtitle")} onBack={onClose} />
      {filesSupported ? (
        <Panel
          icon="FileJson"
          title={t("import.file")}
          description={fileName ? t("import.loaded", { name: fileName }) : t("import.fileHint")}
          trailing={<Button size="sm" variant="primary" icon="FolderOpen" label={t("import.chooseFile")} busy={previewing.isPending && !!fileName} onPress={chooseFile} />}
        >
          {fileName && previewing.error ? <ErrorText>{errorMessage(previewing.error)}</ErrorText> : null}
        </Panel>
      ) : null}
      <Panel
        icon="ClipboardPaste"
        title={filesSupported ? t("import.pasteOr") : t("import.paste")}
        description={t("import.pasteHint")}
        trailing={
          <Button
            size="sm"
            icon="ScanSearch"
            label={t("import.preview")}
            disabled={!!fileName || !json.trim()}
            busy={previewing.isPending && !fileName}
            onPress={() => previewing.mutate(json)}
          />
        }
      >
        <Input
          accessibilityLabel={t("import.paste")}
          value={fileName ? "" : json}
          onChangeText={(text) => {
            setFileName(null);
            setJson(text);
            previewing.reset();
          }}
          placeholder={'{ "format": "paseo-custom-providers", ... }'}
          multiline
          mono
        />
        {!fileName && previewing.error ? <ErrorText>{errorMessage(previewing.error)}</ErrorText> : null}
      </Panel>
      {previewing.data ? (
        <View style={{ gap: 10 }}>
          <Body muted size={12}>
            {t("import.count", { count: items.length })}
            {previewing.data.skipped.length > 0 ? t("import.skipped", { ids: previewing.data.skipped.join(", ") }) : ""}
          </Body>
          {items.map((item) => (
            <DecisionCard
              key={item.id}
              item={item}
              choice={choices[item.id]?.choice ?? "skip"}
              newId={choices[item.id]?.newId ?? ""}
              onChange={(choice, newId) => setChoices((current) => ({ ...current, [item.id]: { choice, newId } }))}
            />
          ))}
          {applying.error ? <ErrorText>{errorMessage(applying.error)}</ErrorText> : null}
          <Row style={{ justifyContent: "flex-end" }}>
            <Button
              variant="primary"
              icon="Check"
              label={t("import.apply")}
              disabled={items.length === 0 || renameInvalid}
              busy={applying.isPending}
              onPress={() => applying.mutate()}
            />
          </Row>
        </View>
      ) : null}
    </View>
  );
}
