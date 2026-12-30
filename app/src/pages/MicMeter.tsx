import { AnimatedIcon, Button, Icon, SelectField, SettingRow } from "@chris/ui";
import { useEffect, useRef, useState } from "react";
import { call, type AudioNode } from "../api";
import { Section } from "../ui";

/** One reading of a mic (the Rust side's `mic_meter`): its level since the last one (0–100 = −60…0 dBFS) and whether
 * its link carries sound: "zeros" = audio arrives but is exact silence (a Bluetooth mic link that never opened),
 * "none" = nothing arrives. */
export type Reading = { level: number; link: "ok" | "zeros" | "none" };

const POLL_MS = 50;
const HISTORY = 200; // 10 s at 50 ms

/** Poll the mics' meters while the window is visible; keeps each one's last 10 s for the graph. */
export function useMeters(ids: number[]) {
  const hist = useRef<Record<string, Reading[]>>({});
  const [now, setNow] = useState<Record<string, Reading>>({});
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    (async () => {
      while (live) {
        if (!document.hidden && ids.length) {
          const got = await call<Record<string, Reading>>("mic_meter", { ids }).catch(() => null);
          if (got && live) {
            for (const [id, r] of Object.entries(got)) {
              const h = (hist.current[id] ??= []);
              h.push(r);
              if (h.length > HISTORY) h.splice(0, h.length - HISTORY);
            }
            setNow(got);
          }
        }
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    })();
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { now, hist: hist.current };
}

const SEGMENTS = 24;
const db = (level: number) => Math.round(level * 0.6 - 60); // 0–100 → −60…0 dBFS

/** A segmented level meter (like a mixing desk's): segments light up to the level, falling back slowly; the peak
 * holds for a second as a single lit segment. Monochrome: lit segments in the foreground colour. */
export function SegmentMeter({ reading, muted, label }: { reading?: Reading; muted?: boolean; label: string }) {
  const [shown, setShown] = useState(0);
  const peak = useRef({ level: 0, at: 0 });
  const level = muted || !reading || reading.link !== "ok" ? 0 : reading.level;
  useEffect(() => {
    setShown((old) => Math.max(level, old * 0.8));
    const t = performance.now();
    if (level >= peak.current.level || t - peak.current.at > 1000) peak.current = { level, at: t };
  }, [reading, level]);
  const lit = Math.round((shown / 100) * SEGMENTS);
  const hold = Math.min(SEGMENTS - 1, Math.round((peak.current.level / 100) * SEGMENTS) - 1);
  return (
    <span className="flex w-full items-center gap-2" role="meter" aria-label={label} aria-valuemin={-60} aria-valuemax={0} aria-valuenow={db(shown)}>
      <span className="flex h-2 flex-1 gap-px">
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span
            key={i}
            className={
              i < lit ? "flex-1 bg-foreground" : i === hold && peak.current.level > 0 ? "flex-1 bg-muted-foreground" : "flex-1 bg-secondary"
            }
          />
        ))}
      </span>
      <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {muted ? "muted" : reading?.link === "zeros" ? "silent" : reading?.link === "none" ? "no link" : shown > 0 ? `${db(shown)} dB` : "−60 dB"}
      </span>
    </span>
  );
}

/** What a mic's link state means, in words (shown under its meter when it isn't carrying sound). */
export function linkWords(r?: Reading) {
  if (r?.link === "zeros") return "Its link sends pure silence (not even room noise): the mic isn't really connected. For a Bluetooth headset, reconnect it.";
  if (r?.link === "none") return "No audio arrives from it at all.";
  return null;
}

/** The last 10 s of a mic's level as an area graph (newest on the right). Stretches where the link carried no sound
 * (pure zeros, or nothing) are hatched, so a dead link stands out from a quiet room. Gridlines at −45, −30, −15 dB. */
export function LevelGraph({ hist, label }: { hist: Reading[]; label: string }) {
  const n = HISTORY;
  const pts = hist.slice(-n);
  const off = n - pts.length; // fill from the right
  const y = (r: Reading) => 100 - (r.link === "ok" ? r.level : 0);
  const line = pts.map((r, i) => `${i === 0 ? "M" : "L"}${off + i},${y(r).toFixed(1)}`).join(" ");
  const area = pts.length ? `${line} L${off + pts.length - 1},100 L${off},100 Z` : "";
  // runs of readings with no sound on the link
  const dead: [number, number][] = [];
  pts.forEach((r, i) => {
    if (r.link === "ok") return;
    const last = dead[dead.length - 1];
    if (last && last[1] === off + i) last[1] = off + i + 1;
    else dead.push([off + i, off + i + 1]);
  });
  return (
    <div className="relative h-24 w-full text-foreground" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <pattern id="dead-link" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" className="stroke-muted-foreground" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          </pattern>
        </defs>
        {[25, 50, 75].map((g) => (
          <line key={g} x1="0" x2={n} y1={g} y2={g} className="stroke-border" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {dead.map(([a, b]) => (
          <rect key={a} x={a} y="0" width={b - a} height="100" fill="url(#dead-link)" opacity="0.6" />
        ))}
        {area && <path d={area} className="fill-foreground" opacity="0.18" />}
        {line && <path d={line} fill="none" className="stroke-foreground" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
      </svg>
      <span className="pointer-events-none absolute inset-y-0 right-1 flex flex-col justify-between py-0.5 text-right text-xs leading-none text-muted-foreground">
        <span>0</span>
        <span>−15</span>
        <span>−30</span>
        <span>−45</span>
        <span>−60 dB</span>
      </span>
      <span className="pointer-events-none absolute bottom-0.5 left-1 text-xs leading-none text-muted-foreground">10 s ago</span>
    </div>
  );
}

type TestResult = { text: string; seconds: number; peak: number; silent: number };
const TEST_SECONDS = 5;

/** Record 5 s from a mic, then show what whisper heard (the same as the Assistant would) and offer it back. */
function MicTest({ mic }: { mic: AudioNode }) {
  const [state, setState] = useState<"idle" | "recording" | "hearing">("idle");
  const [left, setLeft] = useState(0);
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => (setResult(null), setError(null)), [mic.id]);
  const run = async () => {
    setResult(null);
    setError(null);
    setState("recording");
    setLeft(TEST_SECONDS);
    const start = Date.now();
    const tick = setInterval(() => {
      const s = TEST_SECONDS - Math.floor((Date.now() - start) / 1000);
      setLeft(Math.max(0, s));
      if (s <= 0) setState("hearing");
    }, 250);
    try {
      setResult(await call<TestResult>("mic_test", { id: mic.id, seconds: TEST_SECONDS }));
    } catch (e) {
      setError(String(e));
    } finally {
      clearInterval(tick);
      setState("idle");
    }
  };
  const verdict = !result
    ? null
    : result.silent > 0.9
      ? "Only silence came through: the mic's link isn't carrying sound."
      : result.peak < 25
        ? "Very quiet: move closer, or raise its volume above."
        : !result.text
          ? "It heard sound but no words."
          : null;
  return (
    <SettingRow label="Test" hint={`Say something for ${TEST_SECONDS} seconds, then see what it heard`} fill>
      <span className="flex w-full flex-col gap-2">
        <span className="flex items-center gap-2">
          <Button icon={state === "idle" ? "mic" : undefined} disabled={state !== "idle" || mic.muted} onClick={() => void run()}>
            {state === "recording" ? (
              <>
                <AnimatedIcon name="svg-spinners:pulse-2" /> Listening… {left}
              </>
            ) : state === "hearing" ? (
              <>
                <AnimatedIcon name="svg-spinners:3-dots-bounce" /> Hearing it…
              </>
            ) : (
              "Test this mic"
            )}
          </Button>
          {result && result.seconds > 0 && (
            <Button variant="ghost" icon="play" onClick={() => void call("mic_test_play").catch((e) => setError(String(e)))}>
              Play it back
            </Button>
          )}
        </span>
        {result && (
          <span className="flex flex-col gap-1 text-sm">
            <span className={result.text ? "text-foreground" : "text-muted-foreground"}>{result.text ? `“${result.text}”` : "No words heard."}</span>
            <span className="text-xs text-muted-foreground">
              Loudest {db(result.peak)} dB · {Math.round(result.silent * 100)}% exact silence{verdict ? ` · ${verdict}` : ""}
            </span>
          </span>
        )}
        {error && <span className="text-sm text-bad">{error}</span>}
      </span>
    </SettingRow>
  );
}

/** The live view: one mic's last 10 s as a graph, and its test. Starts on the default mic. */
export function MicLive({ mics, hist, now }: { mics: AudioNode[]; hist: Record<string, Reading[]>; now: Record<string, Reading> }) {
  const def = mics.find((m) => m.default) ?? mics[0];
  const [picked, setPicked] = useState<number | null>(null);
  const mic = mics.find((m) => m.id === picked) ?? def;
  if (!mic) return null;
  const words = linkWords(now[mic.id]);
  return (
    <Section title="Live" hint="The last 10 seconds of a mic. Hatched stretches: its link carried no sound at all.">
      {mics.length > 1 && (
        <SettingRow label="Microphone" fill>
          <SelectField
            aria-label="Microphone to show"
            value={String(mic.id)}
            options={mics.map((m) => ({ value: String(m.id), label: `${m.name}${m.default ? " (default)" : ""}` }))}
            onValueChange={(v) => setPicked(Number(v))}
          />
        </SettingRow>
      )}
      <div className="flex flex-col gap-2 py-2">
        <LevelGraph hist={hist[mic.id] ?? []} label={`${mic.name}: input level over the last 10 seconds`} />
        {words && (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Icon name="triangle-alert" /> {words}
          </span>
        )}
      </div>
      <MicTest mic={mic} />
    </Section>
  );
}
