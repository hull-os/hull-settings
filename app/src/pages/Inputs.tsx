import { Button, Icon, SelectField, SettingRow, Spinner } from "@chris/ui";
import { useEffect, useRef, useState } from "react";
import { call, useAct, useData, type Act, type Camera, type Inputs } from "../api";
import { CAMERA, CAMERA_OFF } from "../icons";
import { Empty, Loading, Section } from "../ui";
import { Devices, NodeRow } from "./Sound";
import { MicLive, SegmentMeter, linkWords, useMeters } from "./MicMeter";

/** Poll `fn` every `ms` while the window is visible; a call never overlaps the previous one. */
function usePoll(fn: () => Promise<void>, ms: number, key: string) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let live = true;
    (async () => {
      while (live) {
        if (!document.hidden) await ref.current().catch(() => {});
        await new Promise((r) => setTimeout(r, ms));
      }
    })();
    return () => void (live = false);
  }, [ms, key]);
}

/** The mics, each with a segmented meter, then the live graph and the test. The Rust side meters each mic while the
 * page keeps asking (MicMeter.tsx). */
function Mics({ data, act }: { data: Inputs; act: Act }) {
  const { now, hist } = useMeters(data.mics.map((m) => m.id));
  return (
    <>
    <Devices
      title="Microphones"
      hint="Speak: the meter under a mic lights up when it hears you."
      role="microphone"
      nodes={data.mics}
      act={act}
      none="No microphone found."
      row={(m) => (
        <NodeRow
          key={m.id}
          node={m}
          act={act}
          muteIcons={["mic", "mic-off"]}
          below={
            <span className="flex w-full flex-col gap-1">
              <SegmentMeter reading={now[m.id]} muted={m.muted} label={`${m.name} level`} />
              {!m.muted && linkWords(now[m.id]) && <span className="text-xs text-muted-foreground">{linkWords(now[m.id])}</span>}
            </span>
          }
        />
      )}
    />
    <MicLive mics={data.mics} hist={hist} now={now} />
    </>
  );
}

/** The camera's picture, ~10 frames a second, from the Rust side's ffmpeg. */
function Preview({ cam, busyWith }: { cam: Camera; busyWith: string | null }) {
  const [frame, setFrame] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => (setFrame(null), setError(null)), [cam.device]);
  usePoll(
    async () => {
      try {
        const r = await call<{ frame: string | null; error: string | null }>("camera_frame", { device: cam.device });
        setError(r.error);
        if (r.frame) setFrame(r.frame);
      } catch (e) {
        setError(String(e));
      }
    },
    100,
    cam.device,
  );
  const busy = error && /busy/i.test(error);
  return (
    <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-secondary text-sm text-muted-foreground">
      {frame && !error ? (
        <img src={frame} alt={`${cam.name} preview`} className="h-full w-full object-contain" />
      ) : error ? (
        <span className="flex flex-col items-center gap-2 px-6 text-center">
          <Icon name={CAMERA_OFF} />
          {busy ? `${busyWith ?? "Another app"} is using this camera, so it can't be previewed here.` : error}
        </span>
      ) : (
        <span className="flex items-center gap-2">
          <Spinner /> Starting camera…
        </span>
      )}
    </div>
  );
}

function Cameras({ data, act }: { data: Inputs; act: Act }) {
  const cams = data.cameras;
  const def = cams.find((c) => c.default);
  const [shown, setShown] = useState<string | null>(null);
  const cam = cams.find((c) => c.device === shown) ?? def ?? cams[0];
  const busyWith = cam ? (data.users.find((u) => u.kind === "camera" && u.device === cam.name)?.app ?? null) : null;
  return (
    <Section title="Cameras" hint="Recording & Streaming uses the default camera.">
      {!cam ? (
        <Empty>No camera is connected. Plug one in and it shows up here.</Empty>
      ) : (
        <>
          <SettingRow label="Default camera" hint={def ? undefined : "None chosen yet"} fill>
            <SelectField
              aria-label="Default camera"
              value={def?.id ?? ""}
              placeholder="Choose…"
              options={cams.map((c) => ({ value: c.id, label: c.name }))}
              onValueChange={(id) => {
                setShown(cams.find((c) => c.id === id)?.device ?? null);
                act("Default camera", () => call("camera_default", { id }));
              }}
            />
          </SettingRow>
          {cams.length > 1 &&
            cams.map((c) => (
              <SettingRow key={c.device} label={c.name} hint={c.device}>
                <Button variant={c.device === cam.device ? "default" : "ghost"} icon="eye" onClick={() => setShown(c.device)}>
                  {c.device === cam.device ? "Showing" : "Preview"}
                </Button>
              </SettingRow>
            ))}
          <div className="py-2">
            <Preview cam={cam} busyWith={busyWith} />
          </div>
        </>
      )}
    </Section>
  );
}

function InUse({ data }: { data: Inputs }) {
  return (
    <Section title="In use now" hint="Apps capturing a microphone or a camera right now.">
      {data.users.length === 0 ? (
        <Empty>Nothing is using a microphone or camera.</Empty>
      ) : (
        data.users.map((u) => (
          <SettingRow key={`${u.kind}${u.app}${u.device}`} label={u.app} hint={u.device}>
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon name={u.kind === "mic" ? "mic" : CAMERA} /> {u.kind === "mic" ? "Microphone" : "Camera"}
            </span>
          </SettingRow>
        ))
      )}
    </Section>
  );
}

/** Mic & Camera: what captures you. Meters and the preview run only while this page is open. */
export function InputsPage() {
  const { data, error, reload } = useData<Inputs>("inputs_get", 4000);
  const act = useAct(reload);
  useEffect(() => () => void call("capture_stop").catch(() => {}), []);
  if (!data) return <Loading error={error} />;
  return (
    <>
      <Mics data={data} act={act} />
      <Cameras data={data} act={act} />
      <InUse data={data} />
    </>
  );
}
