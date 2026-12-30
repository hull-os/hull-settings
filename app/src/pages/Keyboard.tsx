import { SelectField, SettingRow, Slider, Switch } from "@chris/ui";
import { useState } from "react";
import { call, useAct, useData, type Appearance } from "../api";
import { Loading, Section } from "../ui";

/** Keyboard & Mouse: Hyprland input settings (applied with `hyprctl eval`, kept in ~/.config/settings-app/hypr.lua). */
export function KeyboardPage() {
  const { data, error, reload } = useData<Appearance>("appearance_get", 8000);
  const act = useAct(reload);
  if (!data) return <Loading error={error} />;
  const h = data.hypr;
  const set = (what: string, key: string, value: number | boolean | string) => act(what, () => call("hypr_set", { key, value }));
  return (
    <>
      <Section title="Keyboard" hint="Applies now and is kept across restarts.">
        <SettingRow label="Layout" fill>
          <SelectField
            aria-label="Keyboard layout"
            value={String(h["input.kb_layout"] ?? "us")}
            options={data.layouts.map((l) => ({ value: l }))}
            onValueChange={(v) => set("Keyboard layout", "input.kb_layout", v)}
          />
        </SettingRow>
        <Slide label="Repeat rate" unit="/s" min={5} max={60} value={Number(h["input.repeat_rate"] ?? 25)} onSet={(v) => set("Repeat rate", "input.repeat_rate", v)} />
        <Slide label="Repeat delay" unit=" ms" min={150} max={800} step={10} value={Number(h["input.repeat_delay"] ?? 600)} onSet={(v) => set("Repeat delay", "input.repeat_delay", v)} />
      </Section>
      <Section title="Mouse">
        <Slide label="Pointer speed" min={-1} max={1} step={0.1} value={Number(h["input.sensitivity"] ?? 0)} onSet={(v) => set("Pointer speed", "input.sensitivity", v)} />
        <SettingRow label="Natural scrolling" hint="Content follows the wheel">
          <Switch label="Natural scrolling" checked={h["input.natural_scroll"] === true} onChange={(v) => set("Natural scrolling", "input.natural_scroll", v)} />
        </SettingRow>
      </Section>
      {data.has_touchpad && (
        <Section title="Touchpad">
          <SettingRow label="Natural scrolling">
            <Switch label="Touchpad natural scrolling" checked={h["input.touchpad.natural_scroll"] === true} onChange={(v) => set("Natural scrolling", "input.touchpad.natural_scroll", v)} />
          </SettingRow>
          <SettingRow label="Tap to click">
            <Switch label="Tap to click" checked={h["input.touchpad.tap_to_click"] === true} onChange={(v) => set("Tap to click", "input.touchpad.tap_to_click", v)} />
          </SettingRow>
        </Section>
      )}
    </>
  );
}

function Slide({ label, value, min, max, step = 1, unit = "", onSet }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onSet: (v: number) => Promise<void> }) {
  const [local, setLocal] = useState<number | null>(null);
  const shown = local ?? value;
  return (
    <SettingRow label={label} hint={`${Number(shown.toFixed(1))}${unit}`} fill>
      <Slider label={label} min={min} max={max} step={step} value={shown} onChange={setLocal} onCommit={(v) => onSet(v).finally(() => setLocal(null))} />
    </SettingRow>
  );
}
