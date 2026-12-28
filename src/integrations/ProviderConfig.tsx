import { useState } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SettingRow, StateView, Surface } from "@/design-system/ui";
import type { TaskType } from "@/domain/types";
import { useI18n } from "@/i18n";
import { Gate, UpgradeHint } from "@/licensing/Gate";
import { services } from "@/services";
import { useApp } from "@/store/store";

const NONE = "__none";
const TASKS: [TaskType, string][] = [
  ["conversation", "Conversation"],
  ["research", "Research"],
  ["writing", "Writing"],
  ["planning", "Planning"],
];

function ProviderSelect({
  id,
  value,
  onChange,
  options,
  allowNone,
}: {
  id: string;
  value: string | null;
  onChange: (v: string | null) => void;
  options: { id: string; name: string }[];
  allowNone: string;
}) {
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger id={id} className="h-11 w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{allowNone}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Simple mode: one provider and model. Advanced mode: fallback, per-task routing and limits. */
export function ProviderConfig() {
  const { t } = useI18n();
  const providers = useApp((s) => s.providers);
  const config = useApp((s) => s.providerConfig);
  const [advanced, setAdvanced] = useState(false);
  const connected = providers.filter((p) => p.state === "connected");
  const primary = providers.find((p) => p.id === config.primary);

  if (connected.length === 0) {
    return (
      <StateView
        kind="disconnected"
        title={t("No AI provider connected")}
        description={t(
          "Connect a provider above to choose a primary provider and model. Until then, replies are scripted demonstrations.",
        )}
      />
    );
  }

  return (
    <Surface>
      <SettingRow
        htmlFor="cfg-primary"
        title={t("Primary provider")}
        description={t("Used for everything unless you say otherwise.")}
        control={
          <ProviderSelect
            id="cfg-primary"
            value={config.primary}
            options={connected}
            allowNone={t("None")}
            onChange={(v) =>
              services.providers.configure({
                primary: v,
                model: providers.find((p) => p.id === v)?.models[0] ?? null,
              })
            }
          />
        }
      />
      {primary ? (
        <SettingRow
          htmlFor="cfg-model"
          title={t("Preferred model")}
          description={t("Model names are placeholders in the demonstration.")}
          control={
            <Select
              value={config.model ?? primary.models[0] ?? ""}
              onValueChange={(model) => services.providers.configure({ model })}
            >
              <SelectTrigger id="cfg-model" className="h-11 w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {primary.models.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      ) : null}
      <SettingRow
        htmlFor="cfg-advanced"
        title={t("Advanced mode")}
        description={t("Fallback, task-specific providers and limits, for technical users.")}
        control={<Switch id="cfg-advanced" checked={advanced} onCheckedChange={setAdvanced} />}
      />
      {advanced ? (
        <>
          <SettingRow
            htmlFor="cfg-usage"
            title={t("Usage limit")}
            description={t("Requests per day before the assistant stops and tells you.")}
            control={
              <Input
                id="cfg-usage"
                type="number"
                min={0}
                step={50}
                className="h-11 w-28"
                value={config.usageLimit}
                onChange={(e) =>
                  services.providers.configure({
                    usageLimit: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            }
          />
          <SettingRow
            htmlFor="cfg-spend"
            title={t("Spending limit")}
            description={t(
              "US dollars per month charged by the provider. Not enforced in the demonstration.",
            )}
            control={
              <Input
                id="cfg-spend"
                type="number"
                min={0}
                step={5}
                className="h-11 w-28"
                value={config.spendingLimit}
                onChange={(e) =>
                  services.providers.configure({
                    spendingLimit: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            }
          />
          <Gate
            feature="ai.routing"
            fallback={
              <div className="pt-4">
                <UpgradeHint feature="ai.routing" />
              </div>
            }
          >
            <SettingRow
              htmlFor="cfg-fallback"
              title={t("Fallback provider")}
              description={t(
                "Used only when the primary provider is unavailable, and only if you authorize it here.",
              )}
              control={
                <ProviderSelect
                  id="cfg-fallback"
                  value={config.fallback}
                  options={connected.filter((p) => p.id !== config.primary)}
                  allowNone={t("No fallback")}
                  onChange={(fallback) => services.providers.configure({ fallback })}
                />
              }
            />
            {TASKS.map(([task, label]) => (
              <SettingRow
                key={task}
                htmlFor={`cfg-task-${task}`}
                title={t("{task} provider", { task: t(label) })}
                control={
                  <ProviderSelect
                    id={`cfg-task-${task}`}
                    value={config.taskPreferences[task] ?? null}
                    options={connected}
                    allowNone={t("Use primary")}
                    onChange={(v) => {
                      const { [task]: _removed, ...rest } = config.taskPreferences;
                      services.providers.configure({
                        taskPreferences: v ? { ...rest, [task]: v } : rest,
                      });
                    }}
                  />
                }
              />
            ))}
          </Gate>
        </>
      ) : null}
    </Surface>
  );
}
