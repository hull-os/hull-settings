import { Button, Icon, Input, SelectField, SettingRow, StatusDot, Switch } from "@chris/ui";
import { useEffect, useState } from "react";
import { call, useAct, useData } from "../api";
import type { PageId } from "../pages";
import { Loading, Section } from "../ui";

type Rec = {
  running: boolean;
  record: "idle" | "starting" | "recording" | "paused";
  ms: number;
  scenes?: string[];
  scene?: string;
  items?: { id: number; name: string; kind: string; on: boolean }[];
  video?: { width: number; height: number; fps: number; base_width: number; base_height: number };
  folder?: string;
  format?: string;
  quality?: string;
  stream?: { service: string; server: string; has_key: boolean };
  streaming?: boolean;
  stream_ms?: number;
  reconnecting?: boolean;
};

const FORMATS = [
  { value: "hybrid_mp4", label: "MP4 (plays everywhere)" },
  { value: "mkv", label: "MKV (safe if the computer crashes)" },
  { value: "mov", label: "MOV" },
];
const QUALITIES = [
  { value: "Small", label: "Small file" },
  { value: "Stream", label: "Same as streaming" },
  { value: "HQ", label: "High quality" },
];
const SIZES = [
  { value: "1280x720", label: "1280 × 720" },
  { value: "1920x1080", label: "1920 × 1080" },
  { value: "2560x1440", label: "2560 × 1440" },
  { value: "3840x2160", label: "3840 × 2160" },
];
const FPS = [24, 30, 60].map((n) => ({ value: String(n), label: `${n} frames per second` }));

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
};

/** Recording & Streaming: what OBS produces (screen, camera, audio) and where it goes; OBS itself stays hidden. */
export function RecordingPage({ go }: { go: (p: PageId) => void }) {
  const { data, error, reload } = useData<Rec>("recording_get", 2000);
  const act = useAct(reload);
  if (!data) return <Loading error={error} />;
  const change = (name: string, args: Record<string, unknown>) => act("Recording", () => call("recording_act", { name, args }));

  if (!data.running || data.record === "starting" && !data.scenes) {
    return (
      <Section title="Recording & Streaming" hint="Screen recording and live streaming run on OBS in the background.">
        <SettingRow label={data.record === "starting" ? "Starting…" : "OBS is not running"} hint="It starts by itself with the record button on the top bar, or here.">
          <Button disabled={data.record === "starting"} onClick={() => act("Start OBS", () => call("recording_launch"))}>
            Start OBS
          </Button>
        </SettingRow>
      </Section>
    );
  }
  const live = data.record === "recording" || data.record === "paused";
  return (
    <>
      <Section title="Recording" hint="The same as the record button on the top bar.">
        <SettingRow label={live ? (data.record === "paused" ? "Paused" : "Recording") : "Not recording"} hint={live ? clock(data.ms) : "Records the whole screen with desktop sound and the microphone."}>
          <span className="flex items-center gap-2">
            <StatusDot tone={data.record === "recording" ? "bad" : "neutral"} label={data.record} />
            {live ? (
              <>
                <Button variant="ghost" onClick={() => act("Pause", () => call("recording_record", { what: "pause-toggle" }))}>
                  {data.record === "paused" ? "Resume" : "Pause"}
                </Button>
                <Button onClick={() => act("Stop recording", () => call("recording_record", { what: "stop" }))}>Stop and save</Button>
              </>
            ) : (
              <Button onClick={() => act("Start recording", () => call("recording_record", { what: "start" }))}>Start recording</Button>
            )}
          </span>
        </SettingRow>
      </Section>

      <Section title="What is recorded" hint="A scene is a set of sources. Switch scene, or hide a source, without stopping.">
        {data.scenes && data.scenes.length > 1 && (
          <SettingRow label="Scene" fill>
            <SelectField aria-label="Scene" value={data.scene ?? ""} options={data.scenes.map((s) => ({ value: s, label: s }))} onValueChange={(v) => change("scene", { name: v })} />
          </SettingRow>
        )}
        {(data.items ?? []).map((i) => (
          <SettingRow key={i.id} label={i.name} hint={kindName(i.kind)}>
            <Switch label={i.name} checked={i.on} onChange={(on) => change("item", { scene: data.scene, id: i.id, on })} />
          </SettingRow>
        ))}
        <SettingRow label="Which microphone and camera" hint="Chosen on the Mic & Camera page.">
          <Button variant="ghost" onClick={() => go("inputs")}>
            Open Mic & Camera <Icon name="chevron-right" />
          </Button>
        </SettingRow>
      </Section>

      <Section title="Output" hint="Where recordings go and how they are made. Video size and frame rate can only change while nothing is recording or streaming.">
        <SettingRow label="Save folder" fill>
          <TextCommit value={data.folder ?? ""} label="Save folder" onCommit={(v) => change("folder", { path: v })} />
        </SettingRow>
        <SettingRow label="File format" fill>
          <SelectField aria-label="File format" value={data.format ?? "hybrid_mp4"} options={FORMATS} onValueChange={(v) => change("format", { value: v })} />
        </SettingRow>
        <SettingRow label="Quality" fill>
          <SelectField aria-label="Quality" value={data.quality ?? "Stream"} options={QUALITIES} onValueChange={(v) => change("quality", { value: v })} />
        </SettingRow>
        {data.video && (
          <>
            <SettingRow label="Video size" hint={`Screen is ${data.video.base_width} × ${data.video.base_height}`} fill>
              <SelectField
                aria-label="Video size"
                value={`${data.video.width}x${data.video.height}`}
                options={SIZES.some((s) => s.value === `${data.video!.width}x${data.video!.height}`) ? SIZES : [{ value: `${data.video.width}x${data.video.height}`, label: `${data.video.width} × ${data.video.height}` }, ...SIZES]}
                onValueChange={(v) => change("video", { width: Number(v.split("x")[0]), height: Number(v.split("x")[1]), fps: data.video!.fps })}
              />
            </SettingRow>
            <SettingRow label="Frame rate" fill>
              <SelectField aria-label="Frame rate" value={String(data.video.fps)} options={FPS} onValueChange={(v) => change("video", { width: data.video!.width, height: data.video!.height, fps: Number(v) })} />
            </SettingRow>
          </>
        )}
      </Section>

      <StreamCard data={data} change={change} act={act} />

      <Section title="Advanced">
        <SettingRow label="OBS's own window" hint="Everything above is done here; this is only for things this page does not cover.">
          <Button variant="ghost" onClick={() => act("Open OBS", () => call("recording_show"))}>
            Open OBS
          </Button>
        </SettingRow>
      </Section>
    </>
  );
}

function StreamCard({ data, change, act }: { data: Rec; change: (n: string, a: Record<string, unknown>) => Promise<unknown>; act: ReturnType<typeof useAct> }) {
  const [key, setKey] = useState("");
  const s = data.stream ?? { service: "", server: "", has_key: false };
  const ready = s.has_key && (s.service || s.server);
  return (
    <Section title="Streaming" hint="The same pipeline as recording, sent to a streaming service instead of a file.">
      <SettingRow label="Service" hint="The name OBS knows it by, e.g. Twitch or YouTube - RTMP" fill>
        <TextCommit value={s.service} label="Streaming service" onCommit={(v) => change("stream-settings", { service: v })} />
      </SettingRow>
      <SettingRow label="Server" hint="Only for a custom service" fill>
        <TextCommit value={s.server} label="Streaming server" onCommit={(v) => change("stream-settings", { server: v })} />
      </SettingRow>
      <SettingRow label="Stream key" hint={s.has_key ? "A key is saved. It is never shown again." : "Paste it here yourself; it is stored in OBS only."} fill>
        <span className="flex w-full items-center gap-2">
          <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.has_key ? "Replace the saved key" : "Stream key"} aria-label="Stream key" autoComplete="off" />
          <Button disabled={!key} onClick={() => change("stream-settings", { key }).then(() => setKey(""))}>
            Save key
          </Button>
        </span>
      </SettingRow>
      <SettingRow label={data.streaming ? (data.reconnecting ? "Reconnecting…" : "Live") : "Not streaming"} hint={data.streaming ? clock(data.stream_ms ?? 0) : ready ? undefined : "Set the service and a key first."}>
        <span className="flex items-center gap-2">
          <StatusDot tone={data.streaming ? "bad" : "neutral"} label={data.streaming ? "live" : "off"} />
          {data.streaming ? (
            <Button onClick={() => act("Stop streaming", () => call("recording_act", { name: "stream", args: { on: false } }))}>Stop streaming</Button>
          ) : (
            <Button disabled={!ready} onClick={() => act("Start streaming", () => call("recording_act", { name: "stream", args: { on: true } }))}>
              Go live
            </Button>
          )}
        </span>
      </SettingRow>
    </Section>
  );
}

/** A text box that sends its value on Enter or when it loses focus, only if it changed. */
function TextCommit({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const send = () => text.trim() !== value && onCommit(text.trim());
  return <Input value={text} aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={send} onKeyDown={(e) => e.key === "Enter" && send()} />;
}

function kindName(kind: string) {
  if (kind.includes("screen")) return "Screen";
  if (kind === "pulse_input_capture") return "Microphone";
  if (kind === "pulse_output_capture") return "Sound from the computer";
  if (kind.includes("v4l2")) return "Camera";
  if (kind.includes("window")) return "Window";
  return kind;
}
