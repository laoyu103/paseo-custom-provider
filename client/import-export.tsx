import { useRpc } from "@getpaseo/plugin/client";
import { copyText, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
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

function PageHeader({ title, subtitle, onBack }: { title: string; subtitle: string; onBack(): void }) {
  return (
    <Row gap={12}>
      <IconButton icon="ArrowLeft" label="返回列表" onPress={onBack} />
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
  const toast = useToast();
  const runExport = useRpc(exportRpc);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(providers.map((provider) => provider.id)));
  const [includeKeys, setIncludeKeys] = useState(false);
  const [confirmKeys, setConfirmKeys] = useState(false);
  const exporting = useMutation({ mutationFn: () => runExport({ ids: [...selected], includeKeys }) });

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
      <PageHeader title="导出" subtitle="生成 JSON，可在其它机器上用「导入」恢复" onBack={onClose} />
      <Panel icon="ListChecks" title="选择 Provider" description={`已选 ${selected.size} / ${providers.length}`}>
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
              <Toggle label={`导出 ${provider.label}`} value={selected.has(provider.id)} onValueChange={(value) => toggle(provider.id, value)} />
            </Row>
          ))}
        </View>
      </Panel>
      <Panel
        icon="KeyRound"
        title="包含密钥"
        description="默认不导出 API Key。包含后导出内容里是明文，请勿分享"
        trailing={
          <Toggle
            label="包含密钥"
            value={includeKeys}
            onValueChange={(value) => {
              exporting.reset();
              if (value) setConfirmKeys(true);
              else setIncludeKeys(false);
            }}
          />
        }
      />
      <Row style={{ justifyContent: "flex-end" }}>
        <Button
          variant="primary"
          icon="FileJson"
          label="生成导出内容"
          disabled={selected.size === 0}
          busy={exporting.isPending}
          onPress={() => exporting.mutate()}
        />
      </Row>
      {exporting.error ? <ErrorText>{errorMessage(exporting.error)}</ErrorText> : null}
      {exporting.data ? (
        <Panel
          icon="FileJson"
          title={`导出内容 · ${exporting.data.count} 个 Provider`}
          description={includeKeys ? "含明文密钥" : "不含密钥"}
          trailing={
            <Button
              size="sm"
              icon="Copy"
              label="复制"
              onPress={() =>
                copyText(exporting.data!.json).then(
                  () => toast.show("已复制到剪贴板", { variant: "success" }),
                  (error) => toast.error(errorMessage(error)),
                )
              }
            />
          }
        >
          <Input accessibilityLabel="导出内容" value={exporting.data.json} onChangeText={() => {}} multiline mono editable={false} />
        </Panel>
      ) : null}
      <Modal title="导出明文密钥？" open={confirmKeys} onOpenChange={setConfirmKeys}>
        <Modal.Content>
          <Body>导出内容会包含每个 Provider 的 API Key 明文，拿到这段内容的人都能使用这些密钥。</Body>
          <Row style={{ justifyContent: "flex-end" }}>
            <Button label="取消" onPress={() => setConfirmKeys(false)} />
            <Button
              variant="primary"
              label="包含密钥"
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
  const options = [
    { label: "跳过", value: "skip" as const },
    ...(item.overwritable ? [{ label: "覆盖", value: "overwrite" as const }] : []),
    { label: "改名导入", value: "rename" as const },
  ];
  return (
    <Card>
      <View style={{ padding: 14, gap: 12 }}>
        <Row gap={12}>
          <ProtocolAvatar protocol={item.protocol} size={32} />
          <View style={{ flex: 1, gap: 2 }}>
            <Title size={14}>{item.label}</Title>
            <Body muted size={12}>
              {item.id} · {PROTOCOL_LABELS[item.protocol]}
            </Body>
          </View>
          <Row gap={6}>
            {!item.hasKey ? <Pill label="无密钥" tone="warning" /> : null}
            {item.conflict ? <Pill label="ID 冲突" tone="danger" dot /> : <Pill label="新增" tone="success" dot />}
          </Row>
        </Row>
        {item.conflict ? (
          <View style={{ gap: 10 }}>
            <Segmented value={choice} options={options} onChange={(value) => onChange(value, newId)} />
            {choice === "rename" ? (
              <Field label="新 ID" error={PROVIDER_ID_PATTERN.test(newId) ? null : "只能用小写字母、数字和连字符，且以字母开头"}>
                <Input
                  accessibilityLabel={`${item.id} 的新 ID`}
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

export function ImportView({ onClose }: { onClose(): void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const preview = useRpc(importPreviewRpc);
  const apply = useRpc(importApplyRpc);
  const [json, setJson] = useState("");
  const [choices, setChoices] = useState<Record<string, { choice: DecisionChoice; newId: string }>>({});

  const previewing = useMutation({
    mutationFn: () => preview({ json }),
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
      return apply({ json, decisions });
    },
    onSuccess: async ({ imported, needsKey }) => {
      await queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY });
      toast.show(
        needsKey.length > 0
          ? `已导入 ${imported.length} 个，其中 ${needsKey.length} 个需要填写密钥后才会生效`
          : `已导入 ${imported.length} 个 Provider`,
        { variant: needsKey.length > 0 ? "warning" : "success" },
      );
      onClose();
    },
  });

  const items = previewing.data?.items ?? [];
  const renameInvalid = items.some(
    (item) => item.conflict && choices[item.id]?.choice === "rename" && !PROVIDER_ID_PATTERN.test(choices[item.id]!.newId),
  );

  return (
    <View style={{ gap: 16 }}>
      <PageHeader title="导入" subtitle="支持本插件导出的内容，也支持 Paseo config.json 中的 agents.providers 片段" onBack={onClose} />
      <Panel
        icon="ClipboardPaste"
        title="粘贴 JSON"
        description="整个 config.json 也可以，只会识别其中的自定义 Provider"
        trailing={<Button size="sm" icon="ScanSearch" label="预览" disabled={!json.trim()} busy={previewing.isPending} onPress={() => previewing.mutate()} />}
      >
        <Input
          accessibilityLabel="导入内容"
          value={json}
          onChangeText={(text) => {
            setJson(text);
            previewing.reset();
          }}
          placeholder={'{ "format": "paseo-custom-providers", ... }'}
          multiline
          mono
        />
        {previewing.error ? <ErrorText>{errorMessage(previewing.error)}</ErrorText> : null}
      </Panel>
      {previewing.data ? (
        <View style={{ gap: 10 }}>
          <Body muted size={12}>
            将导入 {items.length} 个 Provider{previewing.data.skipped.length > 0 ? `，无法识别已忽略：${previewing.data.skipped.join("、")}` : ""}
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
              label="导入"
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
