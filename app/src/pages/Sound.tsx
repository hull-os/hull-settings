import { Button, SelectField, SettingRow, Slider, type IconName } from "@chris/ui";
import { useState, type ReactNode } from "react";
import { call, useAct, useData, type Act, type Audio, type AudioNode } from "../api";
import { Empty, Loading, Section } from "../ui";

/** A device or app: mute button + volume slider. `muteIcons` swaps the speaker icons (mics use mic / mic-off);
 *  `below` goes under the controls (the mic level meter). */
export function NodeRow({ node, act, hint, muteIcons = ["volume-2", "volume-x"], below }: { node: AudioNode; act: Act; hint?: string; muteIcons?: [IconName, IconName]; below?: ReactNode }) {
  const [local, setLocal] = useState<number | null>(null);
  const shown = local ?? node.volume;
  return (
    <SettingRow label={node.name} hint={hint ?? `${shown}%${node.muted ? " · muted" : ""}`} fill>
      <span className="flex w-full flex-col gap-1.5">
      <span className="flex w-full items-center">
      <Button
        variant="ghost"
        size="icon"
        icon={node.muted ? muteIcons[1] : muteIcons[0]}
        aria-label={node.muted ? `Unmute ${node.name}` : `Mute ${node.name}`}
        onClick={() => act("Mute", () => call("audio_mute", { id: node.id, muted: !node.muted }))}
      />
      <Slider
        label={`${node.name} volume`}
        value={shown}
        onChange={setLocal}
        onCommit={(v) => act("Volume", () => call("audio_volume", { id: node.id, percent: v })).finally(() => setLocal(null))}
        className="ml-2"
      />
      </span>
      {below}
      </span>
    </SettingRow>
  );
}

/** A device list: "Default <role>" picker, then one NodeRow per device (`row` overrides how a device is drawn). */
export function Devices({ title, hint, nodes, act, none, role, row }: { title: string; hint?: string; nodes: AudioNode[]; act: Act; none: string; role: string; row?: (n: AudioNode) => ReactNode }) {
  const def = nodes.find((n) => n.default);
  return (
    <Section title={title} hint={hint}>
      {nodes.length === 0 ? (
        <Empty>{none}</Empty>
      ) : (
        <SettingRow label={`Default ${role}`} hint={def ? undefined : `No default ${role} is set`} fill>
          <SelectField
            aria-label={`Default ${role}`}
            value={def ? String(def.id) : ""}
            placeholder="Choose…"
            options={nodes.map((n) => ({ value: String(n.id), label: n.name }))}
            onValueChange={(id) => act(`Switching ${role}`, () => call("audio_default", { id: Number(id) }))}
          />
        </SettingRow>
      )}
      {nodes.map((n) => (row ? row(n) : <NodeRow key={n.id} node={n} act={act} />))}
    </Section>
  );
}

/** Sound: what you hear. Outputs and per-app volume; mics are on the Mic & Camera page. */
export function SoundPage() {
  const { data, error, reload } = useData<Audio>("audio_get", 4000);
  const act = useAct(reload);
  return (
    <>
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Devices title="Output" role="output" nodes={data.sinks} act={act} none="No audio outputs found." />
          <Section title="Apps" hint="Volume per app that is playing sound.">
            {data.streams.length === 0 ? <Empty>No app is playing audio right now.</Empty> : data.streams.map((s) => <NodeRow key={s.id} node={s} act={act} />)}
          </Section>
        </>
      )}
    </>
  );
}
