import { Badge, Button, Popover, PopoverContent, PopoverTrigger, ProgressBar, SettingRow, Slider, StatusDot, Switch, VersionChip, confirm, generationVersion, type CommitInfo } from "@chris/ui";
import { useState } from "react";
import { call, useAct, useData } from "../api";
import { Loading } from "../ui";
import { PART_NAMES, SystemGraph, type Check, type Entry, type Generation, type Job, type Library } from "./SystemGraph";

// Settings → System (docs/system-service.md): a bar with the build service's state (running, waiting, "System
// updated" + Restart apps) and its controls, then one full-size graph of the system over time: versions, failed
// builds, library commits and bumps, each app, the health checks, and what's available. Every action goes through
// `sysbuild` (src-tauri/src/system.rs).

type RunningJob = Job & { step: string | null; detail: string | null; progress: number | null; created: number };
type Status = {
  running: RunningJob | null;
  queued: RunningJob[];
  pending: { apps: { name: string }[]; needs: string | null; kind: string | null };
  watch: Record<string, Check>;
  settings: { downloads: number; notify_upgrades: boolean };
};
type Updates = { checked_at?: string; entries?: Entry[]; libraries?: Library[]; errors?: string[] };
type SystemData = { status: Status | null; updates: Updates | null; log: Job[]; generations: Generation[]; commits?: Record<string, CommitInfo> };

const STEP: Record<string, string> = {
  queued: "Waiting", checking: "Checking", building: "Building", "fixing hashes": "Fixing a hash", switching: "Switching",
  restarting: "Restarting what changed", verifying: "Checking the new system", "rolling back": "Rolling back", cleaning: "Cleaning up",
};
// each step's share of the bar, like the top bar's item (apps/bar)
const SLICE: Record<string, [number, number]> = {
  checking: [0, 0.08], building: [0.08, 0.72], "fixing hashes": [0.08, 0.72], switching: [0.72, 0.82],
  restarting: [0.82, 0.88], verifying: [0.88, 1], "rolling back": [0.88, 1],
};

const when = (t?: number) => (t ? new Date(t * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const ago = (iso?: string) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const why = (j: Job) => j.requests.map((r) => r.why).filter(Boolean).join("; ") || j.kind;

export function SystemPage() {
  const { data, error, reload } = useData<SystemData>("system_get", 3000);
  const act = useAct(reload);
  const [busy, setBusy] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<number | null>(null);
  const run = (key: string, what: string, action: string, arg?: string) => {
    setBusy(key);
    return act(what, () => call("system_do", { action, arg: arg ?? null })).finally(() => setBusy(null));
  };

  if (!data) return <Loading error={error} />;
  const st = data.status;
  const up = data.updates;
  const entries = (up?.entries ?? []).filter((e) => e.group !== "Packages" && e.group !== "Libraries");
  const packages = (up?.entries ?? []).filter((e) => e.group === "Packages");
  const job = st?.running;
  const slice = job?.step ? SLICE[job.step] : undefined;
  const progress = job && slice ? slice[0] + (slice[1] - slice[0]) * (job.step === "building" && job.progress != null ? job.progress : 0) : 0;
  const health = Object.entries(st?.watch ?? {}).filter(([k]) => !k.startsWith("versions"));
  const problems = health.filter(([, w]) => !w.ok).length;
  const checked = Math.max(0, ...health.map(([, w]) => w.checked ?? 0));
  // the version the last finished build made (its number as a chip)
  const lastGen = data.log[0]?.state === "done" ? data.log[0].generation_after ?? Number(/generation (\d+)/.exec(data.log[0].result ?? "")?.[1]) : undefined;
  const last = data.generations.find((g) => g.number === lastGen);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* the build service, at a glance */}
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-border px-4">
        {!st ? (
          <StatusDot tone="bad" label="The build service isn't answering (sysbuildd)" />
        ) : job ? (
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <StatusDot tone="info" label={`${job.kind === "upgrade" ? "Upgrading" : job.kind === "rollback" ? "Rolling back" : "Building"}: ${why(job)}`} />
            <span className="truncate text-xs text-muted-foreground">{[STEP[job.step ?? ""] ?? job.step, job.detail].filter(Boolean).join(" · ")}</span>
            <span className="w-40 shrink-0"><ProgressBar value={Math.round(progress * 100)} max={100} thin /></span>
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <StatusDot tone="good" label="Idle" />
            <span className="truncate text-xs text-muted-foreground">{data.log[0] ? `Last: ${why(data.log[0])} (${when(data.log[0].finished)})` : "Nothing built yet"}</span>
            {last && <VersionChip version={generationVersion(last, data.generations.find((g) => g.number === last.number - 1), { why: why(data.log[0]) }, PART_NAMES)} />}
          </span>
        )}
        {(st?.queued.length ?? 0) > 0 && <Badge tone="info" description={st!.queued.map(why).join("; ")}>{st!.queued.length} waiting</Badge>}
        {st && (st.pending.apps.length > 0 || st.pending.needs) && (
          <span className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {[st.pending.apps.length ? `${st.pending.kind === "upgrade" ? "Upgraded" : "Updated"}: ${st.pending.apps.map((a) => a.name).join(", ")} on the old version` : "", st.pending.needs ? `${st.pending.needs} to finish` : ""].filter(Boolean).join(" · ")}
            </span>
            {st.pending.apps.length > 0 && <Button variant="primary" loading={busy === "restart"} onClick={() => run("restart", "Restart apps", "restart-apps")}>Restart apps</Button>}
          </span>
        )}
        {(up?.errors ?? []).length > 0 && <Badge tone="warn" icon="triangle-alert" description={up!.errors!.join("; ")}>couldn't check</Badge>}
        <Badge tone={problems ? "bad" : "good"} description={`Health checks, last run ${when(checked)}`}>{problems ? `${problems} problem${problems > 1 ? "s" : ""}` : "healthy"}</Badge>
        <Button icon="refresh-cw" loading={busy === "health"} onClick={() => run("health", "Check health", "health")}>Check health</Button>
        <Button icon="refresh-cw" loading={busy === "check"} onClick={() => run("check", "Check for updates", "check")}>Check updates</Button>
        {st && (
          <Popover>
            <PopoverTrigger asChild>
              <Button size="icon" variant="ghost" icon="settings-2" aria-label="Build service settings" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96">
              <SettingRow label="Downloads at once" hint={`${downloads ?? st.settings.downloads} per build. Fewer helps a weak connection.`} fill>
                <Slider label="Downloads at once" min={1} max={32} value={downloads ?? st.settings.downloads} onChange={setDownloads}
                  onCommit={(v) => act("Downloads", () => call("system_do", { action: "downloads", arg: String(v) })).finally(() => setDownloads(null))} />
              </SettingRow>
              <SettingRow label="Notify me when upgrades are available" hint="Once per new NixOS release, with Upgrade and Later.">
                <Switch label="Notify me when upgrades are available" tool="setUpgradeNotifications" checked={st.settings.notify_upgrades}
                  onChange={(on) => act("Upgrade notifications", () => call("system_do", { action: "notify-upgrades", arg: on ? "on" : "off" }))} />
              </SettingRow>
              <p className="pt-2 text-xs text-muted-foreground">Updates checked {ago(up?.checked_at)}.</p>
            </PopoverContent>
          </Popover>
        )}
      </div>

      <SystemGraph
        generations={data.generations}
        jobs={data.log}
        libraries={up?.libraries ?? []}
        entries={entries}
        packages={packages}
        watch={Object.fromEntries(health)}
        commits={data.commits ?? {}}
        busy={busy}
        rollback={async (g) => {
          if (await confirm({ title: `Go back to version ${g.number}?`, description: `The system switches to the one built ${g.date}. Apps on the old version restart when you click.`, confirmText: "Roll back", danger: true }))
            run(`gen${g.number}`, "Roll back", "rollback", String(g.number));
        }}
        bump={(lib, app, label) => run(`bump:${lib}:${app}`, label, "bump", `${lib}:${app}`)}
        upgrade={async (to) => {
          if (await confirm({ title: `Upgrade NixOS to ${to}?`, description: "It builds first (a large download) and switches only if every check passes; it rolls back by itself if a check fails after the switch.", confirmText: "Upgrade" }))
            run("upgrade", "Upgrade", "upgrade");
        }}
        build={() => run("build", "Build", "build")}
      />
    </div>
  );
}
