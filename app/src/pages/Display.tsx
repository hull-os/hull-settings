import { Button, SelectField, SettingRow, Slider, Switch } from "@chris/ui";
import { useEffect, useState } from "react";
import { call, useAct, useData } from "../api";
import { Loading, Section } from "../ui";

type Mode = { value: string; w: number; h: number; hz: number };
type Monitor = { name: string; description: string; width: number; height: number; refresh: number; scale: number; modes: Mode[]; scales: number[] };
type Display = { monitors: Monitor[]; pending: number | null; night: { available: boolean; on: boolean; wanted: boolean; temp: number } };

const label = (m: Mode) => `${m.w} × ${m.h}  ·  ${Math.round(m.hz * 100) / 100} Hz`;
const percent = (s: number) => `${Math.round(s * 100)}%`;

/** Display: resolution, refresh rate and scale per monitor (kept only when confirmed), and night light. */
export function DisplayPage() {
  const { data, error, reload } = useData<Display>("display_get", 4000);
  const act = useAct(reload);
  const now = useNow(data?.pending != null);
  if (!data) return <Loading error={error} />;
  const left = data.pending != null ? Math.max(0, data.pending - now) : null;
  return (
    <>
      {left != null && (
        <Section title="Keep these display settings?" hint={`Going back to the previous ones in ${left} s if you do nothing.`}>
          <SettingRow label="The screen changed" hint="If you can read this, it worked.">
            <span className="flex gap-2">
              <Button onClick={() => act("Keep display settings", () => call("display_keep"))}>Keep</Button>
              <Button variant="ghost" onClick={() => act("Revert display settings", () => call("display_revert_now"))}>Revert</Button>
            </span>
          </SettingRow>
        </Section>
      )}
      {data.monitors.map((m) => (
        <MonitorCard key={m.name} m={m} act={act} />
      ))}
      <NightLight night={data.night} act={act} />
    </>
  );
}

function MonitorCard({ m, act }: { m: Monitor; act: ReturnType<typeof useAct> }) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const current = m.modes.find((x) => x.w === m.width && x.h === m.height && Math.abs(x.hz - m.refresh) < 0.5)?.value ?? m.modes[0]?.value ?? "";
  const apply = (mode: string, scale: number) => act("Display", () => call("display_apply", { output: m.name, mode, scale }));
  // a new resolution may not allow the current scale: fall back to 1
  const scaleFor = (mode: string) => {
    const x = m.modes.find((v) => v.value === mode);
    return x && Math.abs(x.w - m.width) < 1 && Math.abs(x.h - m.height) < 1 ? m.scale : 1;
  };
  const scaleIndex = Math.max(m.scales.findIndex((s) => Math.abs(s - m.scale) < 1e-6), 0);
  return (
    <Section title={m.name} hint={m.description}>
      <SettingRow label="Resolution and refresh rate" hint={`Now ${m.width} × ${m.height} at ${Math.round(m.refresh * 100) / 100} Hz`} fill>
        <SelectField
          aria-label={`${m.name} resolution and refresh rate`}
          value={current}
          options={m.modes.map((x) => ({ value: x.value, label: label(x) }))}
          onValueChange={(v) => apply(v, scaleFor(v))}
        />
      </SettingRow>
      <SettingRow label="Scale" hint={percent(m.scales[dragIndex ?? scaleIndex] ?? m.scale)} fill>
        <Slider
          label={`${m.name} scale`}
          min={0}
          max={Math.max(m.scales.length - 1, 0)}
          step={1}
          value={dragIndex ?? scaleIndex}
          onChange={setDragIndex}
          onCommit={(i) => apply(current, m.scales[Math.round(i)] ?? 1).finally(() => setDragIndex(null))}
        />
      </SettingRow>
    </Section>
  );
}

function NightLight({ night, act }: { night: Display["night"]; act: ReturnType<typeof useAct> }) {
  const [temp, setTemp] = useState<number | null>(null);
  const shown = temp ?? night.temp;
  if (!night.available) {
    return (
      <Section title="Night light" hint="Warmer colours in the evening.">
        <SettingRow label="Not installed" hint="Night light needs hyprsunset, which comes with the next system update.">
          <span />
        </SettingRow>
      </Section>
    );
  }
  const set = (on: boolean, t: number) => act("Night light", () => call("night_set", { on, temp: t }));
  return (
    <Section title="Night light" hint="Warms the colours of the whole screen. Lower is warmer.">
      <SettingRow label="Night light" hint={night.on ? "On" : "Off"}>
        <Switch label="Night light" checked={night.on} onChange={(v) => set(v, shown)} />
      </SettingRow>
      <SettingRow label="Warmth" hint={`${shown} K`} fill>
        <Slider label="Night light temperature" min={2500} max={6500} step={100} value={shown} onChange={setTemp} onCommit={(v) => set(true, v).finally(() => setTemp(null))} />
      </SettingRow>
    </Section>
  );
}

/** Seconds since the epoch, ticking once a second while `live`. */
function useNow(live: boolean) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [live]);
  return now;
}
