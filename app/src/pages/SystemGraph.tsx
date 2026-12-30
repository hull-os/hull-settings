import { Badge, Button, CommitChip, Icon, Tooltip, type IconName, VersionChip, cn, generationChanges, generationVersion, type BuildVersion, type CommitInfo } from "@chris/ui";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

// Settings → System: one graph of the whole system over time. Columns are events in time order: system versions
// (generations), builds that failed, and commits to the shared libraries; the last column holds what's available
// but not installed. Rows: the versions, the two libraries, the system config, NixOS, each app (its own changes and
// its library bumps) and the health checks (when they had a problem). Click anything for its details.

// ---- data (as Settings' backend passes it: sysbuild status + log + generations, system-updates)

export type Job = {
  id: string;
  kind: string;
  state: string;
  requests: { why?: string }[];
  result: string | null;
  finished?: number;
  generation_after?: number;
};
type Pins = Record<string, { ui?: string; tokens?: string }>;
export type Generation = {
  number: number;
  date: string;
  version: string;
  current: boolean;
  booted: boolean;
  tasks?: { id: string; title: string }[];
  manifest?: { system?: string; apps?: Record<string, string>; pins?: Pins } | null;
};
export type LibCommit = { short: string; subject: string; date: string };
export type LibApp = { label: string; app: string; pin: string; behind: number | null };
export type Library = { lib: string; key: "ui" | "tokens"; latest: string; commits: LibCommit[]; apps: LibApp[] };
export type Entry = { group: string; name: string; installed: string; available: string; kind: string; note: string };
export type Check = { ok: boolean; detail: string; label: string; checked: number; since?: number; history?: { at: number; ok: boolean; detail: string }[] };

export type GraphActions = {
  busy: string | null;
  rollback: (g: Generation) => void;
  bump: (lib: "ui" | "tokens", app: string, label: string) => void; // app "all" = every app
  upgrade: (to: string) => void;
  build: () => void;
};

type Props = {
  generations: Generation[];
  jobs: Job[];
  libraries: Library[];
  entries: Entry[];
  packages: Entry[];
  watch: Record<string, Check>;
  /** Short id → what's known about the commit (Settings' backend looks them up). */
  commits: Record<string, CommitInfo>;
} & GraphActions;

// ---- the model

const APPS: [string, string][] = [["calendar", "Planner"], ["harness", "Job search"], ["settings", "Settings"], ["browse", "Browse"]];
/** Each app's mark (Lucide, monochrome): on its row's label and where it sits on the library lines. */
const APP_ICON: Record<string, IconName> = { calendar: "calendar", harness: "briefcase", settings: "settings", browse: "folder" };
/** Each shared library's mark: components (@chris/ui) and the theme's colours (@chris/tokens). */
const LIB_ICON: Record<"ui" | "tokens", IconName> = { ui: "component", tokens: "palette" };
export const PART_NAMES: Record<string, string> = Object.fromEntries(APPS);
const HEALTH = ["disk", "ssd", "services", "user-services", "drives", "map"];
const SHOW = 24; // versions on the graph

type Col =
  | { kind: "version"; t: number; g: Generation; job?: Job; changed: string[]; bumps: Record<string, { ui: boolean; tokens: boolean }> }
  | { kind: "failed"; t: number; job: Job }
  | { kind: "commit"; t: number; lib: "ui" | "tokens"; c: LibCommit }
  | { kind: "available"; t: number };

type Pick = { col: number } | { health: string } | { row: string } | null;
/** What a mark opens on hover: the same card as a commit chip or a version chip. */
type Card = { commit: CommitInfo } | { version: BuildVersion };

const genTime = (g: Generation) => new Date(g.date.replace(" ", "T")).getTime() / 1000;
const why = (j?: Job) => j?.requests.map((r) => r.why).filter(Boolean).join("; ") || j?.kind || "";
const genOf = (j: Job) => j.generation_after ?? Number(/generation (\d+)/.exec(j.result ?? "")?.[1] ?? NaN);
const short = (sha?: string) => (sha ?? "").slice(0, 7);
/** A commit id as a chip, with whatever is known about it. */
const commitChip = (commits: Record<string, CommitInfo>, sha?: string, repo?: string) =>
  sha ? <CommitChip commit={commits[short(sha)] ?? { sha, repo }} /> : <span className="text-xs text-muted-foreground">?</span>;
const day = (t: number) => new Date(t * 1000).toLocaleDateString([], { month: "short", day: "numeric" });
const stamp = (t: number) => new Date(t * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });


// ---- the graph

export const SystemGraph = (p: Props) => {
  const { generations, jobs, libraries, entries, watch, commits } = p;
  const gens = useMemo(() => [...generations].sort((a, b) => a.number - b.number), [generations]);
  const lib = (k: "ui" | "tokens") => libraries.find((l) => l.key === k);
  const os = entries.find((e) => e.group === "OS" && e.kind === "release");
  const unbuilt = (label: string) => entries.find((e) => e.group === "Our apps" && e.name === label);
  const now = Date.now() / 1000;

  const cols = useMemo<Col[]>(() => {
    const shown = gens.slice(-SHOW);
    if (!shown.length) return [];
    const from = genTime(shown[0]) - 1;
    const byGen = new Map(jobs.filter((j) => j.state === "done").map((j) => [genOf(j), j]));
    const out: Col[] = [
      ...shown.map((g): Col => ({ kind: "version", t: genTime(g), g, job: byGen.get(g.number), ...generationChanges(g, gens[gens.indexOf(g) - 1]) })),
      ...jobs.filter((j) => j.state === "failed" && j.finished && j.finished >= from).map((j): Col => ({ kind: "failed", t: j.finished!, job: j })),
      ...libraries.flatMap((l) =>
        l.commits.map((c): Col => ({ kind: "commit", t: new Date(c.date).getTime() / 1000, lib: l.key, c })).filter((c) => c.t >= from),
      ),
    ].sort((a, b) => a.t - b.t);
    out.push({ kind: "available", t: Math.max(now, out[out.length - 1]?.t ?? now) + 1 });
    return out;
  }, [gens, jobs, libraries, now]);

  const n = cols.length;
  const x = (i: number) => (n <= 1 ? 50 : 2 + (i / (n - 1)) * 94);
  /** A moment as a position: between the columns around it. */
  const xAt = (t: number) => {
    if (n < 2 || t <= cols[0].t) return x(0);
    for (let i = 0; i < n - 1; i++) if (t < cols[i + 1].t) return x(i + (t - cols[i].t) / (cols[i + 1].t - cols[i].t));
    return x(n - 1);
  };
  const current = cols.findIndex((c) => c.kind === "version" && c.g.current);
  const [pick, setPick] = useState<Pick>(null);
  const sel: Pick = pick ?? (current >= 0 ? { col: current } : null);
  const selCol = sel && "col" in sel ? cols[sel.col] : undefined;
  const isSel = (i: number) => !!sel && "col" in sel && sel.col === i;

  // rows share the height (the graph fills the page), never shorter than 28 px
  const area = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // keep the newest end in view
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [n]);

  if (n === 0) return <p className="p-6 text-sm text-muted-foreground">No system versions yet.</p>;

  // ---- rows
  type Row = { key: string; label: ReactNode; group?: string; marks: ReactNode };
  const chip = (c: Extract<Col, { kind: "version" }>) =>
    generationVersion(c.g, gens[gens.indexOf(c.g) - 1], { why: c.job ? why(c.job) : undefined }, PART_NAMES);
  /** The card a commit id opens (what's known about it). */
  const commitOf = (sha: string | undefined, repo: string): Card | undefined => (sha ? { commit: commits[short(sha)] ?? { sha, repo } } : undefined);
  /** A mark on the graph: a shape you can click (picks its column) that opens its card on hover (a commit, a
   * version: the same card as the chips), or a plain tooltip. */
  const dot = (i: number, node: ReactNode, tip: ReactNode, label: string, dx = 0, card?: Card) => {
    const btn = (
      <button
        type="button"
        aria-label={label}
        onClick={() => setPick({ col: i })}
        className={cn("absolute top-1/2 grid -translate-x-1/2 -translate-y-1/2 place-items-center outline-none transition-transform hover:scale-125 focus-visible:scale-125", isSel(i) && "scale-125")}
        style={{ left: `calc(${x(i)}% + ${dx}px)` }}
      >
        {node}
      </button>
    );
    const key = `${i}:${dx}`;
    if (card && "commit" in card) return <CommitChip key={key} commit={card.commit}>{btn}</CommitChip>;
    if (card) return <VersionChip key={key} version={card.version}>{btn}</VersionChip>;
    return <Tooltip key={key} content={tip}>{btn}</Tooltip>;
  };
  const square = (on: boolean, hollow = false) => (
    <span className={cn("block size-2", hollow ? "border border-muted-foreground" : on ? "bg-foreground" : "bg-muted-foreground")} />
  );
  const diamond = (on: boolean, hollow = false) => (
    <span className={cn("block size-2 rotate-45", hollow ? "border border-muted-foreground" : on ? "bg-foreground" : "bg-muted-foreground")} />
  );

  const versionsRow: Row = {
    key: "versions",
    label: "Versions",
    marks: cols.map((c, i) =>
      // the running and the picked version show as their chips above the line: no dot under them
      c.kind === "version" && (c.g.current || isSel(i))
        ? null
        : c.kind === "version"
        ? dot(
            i,
            <span className={cn("block rounded-full border-2", c.g.current ? "size-3.5 border-foreground bg-foreground" : "size-2.5 border-muted-foreground bg-background", isSel(i) && "border-foreground", c.g.booted && !c.g.current && "border-dashed")} />,
            <span className="flex flex-col"><span>Version {c.g.number}{c.g.current ? " (running)" : ""} · {c.g.date}</span>{c.job && <span>{why(c.job)}</span>}</span>,
            `Version ${c.g.number}`,
            0,
            { version: chip(c) },
          )
        : c.kind === "failed"
          ? dot(i, <span className="text-xs leading-none text-destructive">✕</span>, `Build failed · ${why(c.job)}`, "Failed build")
          : c.kind === "available" && (os || entries.length > 0)
            ? dot(i, <span className="block size-2.5 rounded-full border-2 border-dashed border-muted-foreground" />, "Available: not installed yet", "Available updates")
            : null,
    ),
  };

  const libRow = (k: "ui" | "tokens"): Row => {
    const l = lib(k);
    const behind = (l?.apps ?? []).filter((a) => a.behind);
    const pinned = new Set((l?.apps ?? []).map((a) => a.pin));
    return {
      key: `lib:${k}`,
      group: "Libraries",
      label: (
        <span className="flex items-center gap-1.5">
          <Icon name={LIB_ICON[k]} size="sm" />
          {l?.lib ?? `@chris/${k}`}
        </span>
      ),
      marks: [
        ...cols.map((c, i) =>
        c.kind !== "commit" || c.lib !== k
          ? null
          : c.c.short === l?.latest
            ? // the library's newest commit: the chip itself sits on the line, in place of its dot
              <span key={i} className="absolute top-1/2 z-10 flex items-center gap-1" style={{ left: `${x(i)}%`, transform: x(i) > 80 ? "translate(calc(-100% + 40px), -50%)" : "translate(-14px, -50%)" }}>
                <span onClickCapture={() => setPick({ col: i })}>{commitChip(commits, c.c.short, k)}</span>
                {behind.length > 0 ? (
                  <Tooltip content={`Bump all: move ${behind.map((a) => a.label).join(", ")} to ${l?.lib} ${l?.latest}`}>
                    <Button size="icon" icon="arrow-up-from-line" aria-label={`Bump all (${behind.length})`} loading={p.busy === `bump:${k}:all`} onClick={() => p.bump(k, "all", `Bump every app to ${l?.lib} ${l?.latest}`)} />
                  </Tooltip>
                ) : (
                  <Tooltip content={`Every app is on ${l?.lib} ${l?.latest}`}>
                    <span tabIndex={0} aria-label="All apps current" className="grid size-7 place-items-center text-muted-foreground">
                      <Icon name="circle-check" />
                    </span>
                  </Tooltip>
                )}
              </span>
            : pinned.has(c.c.short)
              ? // a commit an app is built with (its pill's line ends here): its chip, so the id shows
                <span key={i} onClickCapture={() => setPick({ col: i })} className="absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(i)}%` }}>
                  {commitChip(commits, c.c.short, k)}
                </span>
              : dot(i, <span className="block size-1.5 rounded-full bg-muted-foreground" />, null, `${k} ${c.c.short}`, 0, commitOf(c.c.short, k)),
        ),
      ],
    };
  };

  const changeRow = (key: string, label: string, available?: ReactNode): Row => ({
    key,
    group: "System",
    label,
    marks: [
      ...cols.map((c, i) => (c.kind === "version" && c.changed.includes(key) ? dot(i, square(isSel(i)), `Version ${c.g.number}: ${label} changed`, `${label} changed in ${c.g.number}`, 0, key === "system" ? commitOf(c.g.manifest?.system, "~/system") : undefined) : null)),
      available,
    ],
  });

  // each app's library pills (one per library, at the version of its last bump) are tied by a line to the commit
  // they're on, up on that library's line: drawn after the rows are laid out (see `ties`)
  const ties: { app: string; k: "ui" | "tokens"; from: number; to: number }[] = [];
  const appRow = ([app, label]: [string, string]): Row => {
    const ub = unbuilt(label);
    const pill = (k: "ui" | "tokens") => {
      const at = lib(k)?.apps.find((a) => a.app === app);
      const pin = at?.pin ?? short(gens[gens.length - 1]?.manifest?.pins?.[app]?.[k]);
      const behind = at?.behind ?? 0;
      // the version where it last moved to a new commit of this library (or the start of the graph, if earlier)
      const bumpCol = cols.map((c, i) => (c.kind === "version" && c.bumps[app]?.[k] ? i : -1)).filter((i) => i >= 0).pop();
      const commitCol = cols.findIndex((c) => c.kind === "commit" && c.lib === k && c.c.short === pin);
      if (commitCol >= 0) ties.push({ app, k, from: commitCol, to: commitCol }); // straight down from its commit
      const el = (
        <Badge key={k} size="md" variant="outline" className={cn("h-8 gap-1 bg-background pl-1 text-foreground", behind ? "pr-0.5" : "pr-1.5")}
          description={bumpCol !== undefined ? `${label} moved to this ${k} commit in version ${(cols[bumpCol] as Extract<Col, { kind: "version" }>).g.number}` : `${label} moved to this ${k} commit before the oldest version shown`}>
          {/* the library's icon; hovering it shows the commit the app is on */}
          <CommitChip commit={commits[short(pin)] ?? { sha: pin ?? "", repo: k }}>
            <button type="button" aria-label={`${label}: ${k} ${pin}`} className="grid size-6 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring">
              <Icon name={LIB_ICON[k]} size="sm" />
            </button>
          </CommitChip>
          {behind ? (
            <Tooltip content={`Bump ${label} to ${lib(k)?.lib} ${lib(k)?.latest} (${behind} behind)`}>
              <Button size="icon" variant="primary" icon="arrow-up-from-line" aria-label={`Bump ${label} ${k}`} loading={p.busy === `bump:${k}:${app}`} onClick={() => p.bump(k, app, `Bump ${label} to @chris/${k}`)} />
            </Tooltip>
          ) : (
            <Tooltip content={`${label} is on the newest ${k}`}>
              <span tabIndex={0} aria-label={`${label} ${k} current`} className="grid place-items-center text-muted-foreground"><Icon name="circle-check" size="sm" /></span>
            </Tooltip>
          )}
        </Badge>
      );
      return { col: commitCol, el };
    };
    const pills = [pill("ui"), pill("tokens")];
    // each pill sits under the commit it's on (its line drops straight down); a commit older than the graph puts
    // it at the start. Two close together lean apart (the left one ends at its point, the right one starts at its)
    const at = pills.map((q) => (q.col >= 0 ? x(q.col) : x(0)));
    const close = Math.abs(at[0] - at[1]) < 16;
    const shift = (i: number) => {
      if (close) return at[i] <= at[1 - i] && !(at[i] === at[1 - i] && i === 1) ? "calc(-100% + 10px)" : "-10px";
      return at[i] > 88 ? "calc(-100% + 10px)" : at[i] < 8 ? "-10px" : "-50%";
    };
    return {
      key: `app:${app}`,
      group: "Apps",
      label: (
        <span className="flex items-center gap-1.5">
          <Icon name={APP_ICON[app]} size="sm" />
          {label}
        </span>
      ),
      marks: [
        ...cols.flatMap((c, i) => {
          if (c.kind !== "version") return [];
          const out: ReactNode[] = [];
          const b = c.bumps[app];
          if (c.changed.includes(app)) out.push(dot(i, square(isSel(i)), `Version ${c.g.number}: ${label} changed`, `${label} changed in ${c.g.number}`, b?.ui || b?.tokens ? -5 : 0, commitOf(c.g.manifest?.apps?.[app], label)));
          if (b?.ui) out.push(dot(i, diamond(isSel(i)), `Version ${c.g.number}: ${label} moved to @chris/ui ${short(c.g.manifest?.pins?.[app]?.ui)}`, `${label} ui bump in ${c.g.number}`, c.changed.includes(app) ? 5 : 0, commitOf(c.g.manifest?.pins?.[app]?.ui, "ui")));
          if (b?.tokens) out.push(dot(i, diamond(isSel(i), true), `Version ${c.g.number}: ${label} moved to @chris/tokens ${short(c.g.manifest?.pins?.[app]?.tokens)}`, `${label} tokens bump in ${c.g.number}`, c.changed.includes(app) || b.ui ? 10 : 0, commitOf(c.g.manifest?.pins?.[app]?.tokens, "tokens")));
          return out;
        }),
        ...pills.map((q, i) => (
          <span key={`pill:${i}`} className="absolute top-1/2 z-10" style={{ left: `${at[i]}%`, transform: `translate(${shift(i)}, -50%)` }}>
            {q.el}
          </span>
        )),
        // work committed but not built yet: Build, at the "available" end
        ub ? (
          <span key="build" className="absolute top-1/2 z-10 -translate-x-full -translate-y-1/2" style={{ left: `calc(${x(n - 1)}% + 8px)` }}>
            <Badge size="md" variant="outline" description={ub.note} className="h-8 gap-2 bg-background pr-0.5 text-foreground">
              <span className="text-muted-foreground">not built</span>
              <Button variant="primary" loading={p.busy === "build"} onClick={p.build}>Build</Button>
            </Badge>
          </span>
        ) : null,
      ],
    };
  };

  const healthRow = (name: string): Row | null => {
    const w = watch[name];
    if (!w) return null;
    const spans: [number, number, string][] = [];
    const hist = w.history ?? [];
    hist.forEach((h, i) => !h.ok && spans.push([h.at, hist[i + 1]?.at ?? now, h.detail]));
    if (!w.ok && !hist.length) spans.push([w.since ?? w.checked, now, w.detail]);
    return {
      key: `health:${name}`,
      group: "Health",
      label: w.label,
      marks: [
        ...spans.map(([a, b, d], i) => (
        <Tooltip key={i} content={<span className="flex flex-col"><span>{stamp(a)} → {b >= now - 60 ? "now" : stamp(b)}</span><span>{d}</span></span>}>
          <button
            type="button"
            aria-label={`${w.label}: problem`}
            onClick={() => setPick({ health: name })}
            className="absolute top-1/2 h-1.5 min-w-1.5 -translate-y-1/2 bg-destructive/70 outline-none hover:bg-destructive"
            style={{ left: `${xAt(a)}%`, width: `calc(${Math.max(0, xAt(b) - xAt(a))}% + 6px)` }}
          />
        </Tooltip>
        )),
        // where it stands now: the check's own reading, on the line at the "now" end (green ok, red problem)
        <span key="now" className="absolute top-1/2 z-10 -translate-x-full -translate-y-1/2" style={{ left: `calc(${x(n - 1)}% + 8px)` }}>
          <Badge
            tone={w.ok ? "good" : "bad"}
            onClick={() => setPick({ health: name })}
            description={`Checked ${stamp(w.checked)}${w.since ? ` · ${w.ok ? "fine" : "a problem"} since ${stamp(w.since)}` : ""}`}
            className="max-w-72"
          >
            <span className="truncate">{w.detail}</span>
          </Badge>
        </span>,
      ],
    };
  };

  const rows: Row[] = [
    versionsRow,
    libRow("ui"),
    libRow("tokens"),
    changeRow("system", "System config"),
    changeRow(
      "nixos",
      "NixOS",
      // the NixOS pill, on the line in the "available" column: the running release → the new one, with Upgrade
      <span key="nixos-pill" className="absolute top-1/2 z-10 -translate-x-full -translate-y-1/2" style={{ left: `calc(${x(n - 1)}% + 8px)` }}>
        <Badge size="md" variant="outline" description={os?.note} className={cn("h-8 gap-2 text-foreground", os && "pr-1")}>
          <span className="text-muted-foreground">NixOS</span>
          <span className={cn("font-mono", os && "text-muted-foreground")}>{os?.installed ?? gens[gens.length - 1]?.version.split(".").slice(0, 3).join(".")}</span>
          {os ? (
            <>
              <Icon name="arrow-right" size="sm" />
              <span className="font-mono">{os.available}</span>
              <Button variant="primary" loading={p.busy === "upgrade"} onClick={() => p.upgrade(os.available)}>Upgrade</Button>
            </>
          ) : (
            <span className="text-muted-foreground">up to date</span>
          )}
        </Badge>
      </span>,
    ),
    ...APPS.map(appRow),
    ...HEALTH.map(healthRow).filter((r): r is Row => !!r),
  ];

  // day labels: the first column of each day; version numbers: the running, the picked, the first and last
  const header = cols.map((c, i) => {
    const first = i === 0 || day(cols[i - 1].t) !== day(c.t);
    return c.kind === "available" ? (
      <span key={i} className="absolute -translate-x-1/2 text-[10px] text-muted-foreground" style={{ left: `${x(i)}%` }}>available</span>
    ) : first ? (
      <span key={i} className="absolute border-l border-border pl-1 text-[10px] text-muted-foreground" style={{ left: `${x(i)}%` }}>{day(c.t)}</span>
    ) : null;
  });
  const numbers = cols.map((c, i) =>
    c.kind === "version" && (c.g.current || isSel(i)) ? (
      <span key={i} className="absolute -translate-x-1/2" style={{ left: `${x(i)}%` }}>
        <VersionChip version={chip(c)} />
      </span>
    ) : null,
  );


  const groups = new Set(rows.map((r) => r.group).filter(Boolean)).size;
  const rowH = Math.max(28, Math.floor((height - 24 - 40 - 28 * groups - 16) / rows.length));
  let lastGroup: string | undefined;
  const mid: Record<string, number> = {}; // each row's centre line, from the top of the rows
  let y = 0;
  const rowEls: ReactNode[] = [];
  const labelEls: ReactNode[] = [];
  for (const r of rows) {
    if (r.group && r.group !== lastGroup) {
      for (const list of [labelEls, rowEls])
        list.push(
          <div key={`g:${r.group}:${list.length}`} className="flex h-7 items-end pb-1">
            {list === labelEls && <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{r.group}</span>}
          </div>,
        );
      lastGroup = r.group;
      y += 28;
    }
    mid[r.key] = y + rowH / 2;
    y += rowH;
    labelEls.push(<div key={r.key} style={{ height: rowH }} className="flex items-center truncate pr-3 text-xs text-muted-foreground">{r.label}</div>);
    rowEls.push(
      <div key={r.key} style={{ height: rowH }} className="relative">
        <div className={cn("absolute inset-x-0 top-1/2 h-px", r.key === "versions" ? "bg-border" : "bg-border/40")} />
        {r.marks}
      </div>,
    );
  }

  // the picked version draws a line down its column to every row it changed (its parts and its library bumps)
  const picked = selCol?.kind === "version" ? selCol : undefined;
  const reached = picked
    ? [
        ...picked.changed.map((k) => (k === "system" || k === "nixos" ? k : `app:${k}`)),
        ...Object.entries(picked.bumps).filter(([, b]) => b.ui || b.tokens).map(([app]) => `app:${app}`),
      ].filter((k) => k in mid)
    : [];
  const bottom = Math.max(mid.versions ?? 0, ...reached.map((k) => mid[k]));
  const link =
    picked ? (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-px -translate-x-1/2 bg-foreground/50"
        // from the version's chip (in the row above the rows) down to the last part it changed
        style={{ left: `${x(sel && "col" in sel ? sel.col : 0)}%`, top: -2, height: bottom + 2 }}
      />
    ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={area} className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex px-4 py-3">
          <div className="w-32 shrink-0">
            <div className="h-12" />
            {labelEls}
          </div>
          <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto">
            <div style={{ minWidth: `${n * 14}px` }}>
              <div className="relative h-5">{header}</div>
              <div className="relative h-7">{numbers}</div>
              <div className="relative">
                <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
                  {ties.map((t) => (
                    <line key={`${t.app}:${t.k}`} x1={`${x(t.from)}%`} y1={mid[`app:${t.app}`]} x2={`${x(t.to)}%`} y2={mid[`lib:${t.k}`]} className="stroke-muted-foreground/40" strokeWidth={1} />
                  ))}
                </svg>
                {rowEls}
                {link}
              </div>
            </div>
          </div>
        </div>
      </div>
      <Details {...p} pick={sel} col={selCol} cols={cols} os={os} />
    </div>
  );
};

// ---- the picked thing

function Details({ pick, col, watch, libraries, entries, packages, os, generations, commits, ...p }: { pick: Pick; col?: Col; cols: Col[]; watch: Record<string, Check>; libraries: Library[]; entries: Entry[]; packages: Entry[]; os?: Entry; generations: Generation[]; commits: Record<string, CommitInfo> } & GraphActions) {
  let body: ReactNode = <span className="text-sm text-muted-foreground">Click a point for its details.</span>;
  let action: ReactNode = null;
  if (pick && "health" in pick) {
    const w = watch[pick.health];
    body = (
      <>
        <span className="text-sm text-foreground">{w.label}: {w.ok ? "ok" : "problem"}</span>
        <span className="text-xs text-muted-foreground">{w.detail}</span>
        <span className="text-xs text-muted-foreground">Checked {stamp(w.checked)}{w.since ? ` · this state since ${stamp(w.since)}` : ""}</span>
        {(w.history ?? []).filter((h) => !h.ok).slice(-3).map((h) => (
          <span key={h.at} className="truncate text-xs text-muted-foreground">· {stamp(h.at)}: {h.detail}</span>
        ))}
      </>
    );
  } else if (col?.kind === "version") {
    const g = col.g;
    const prev = generations.filter((k) => k.number < g.number).sort((a, b) => b.number - a.number)[0];
    const bumped = Object.entries(col.bumps).flatMap(([app, b]) => [b.ui && `${APPS.find(([k]) => k === app)?.[1]} → ui ${short(g.manifest?.pins?.[app]?.ui)}`, b.tokens && `${APPS.find(([k]) => k === app)?.[1]} → tokens ${short(g.manifest?.pins?.[app]?.tokens)}`]).filter(Boolean);
    body = (
      <>
        <span className="flex items-center gap-2 text-sm text-foreground">
          <VersionChip version={generationVersion(g, prev, { why: col.job ? why(col.job) : undefined }, PART_NAMES)} />
          {g.current ? "running" : g.booted ? "started at boot" : ""}
        </span>
        <span className="text-xs text-muted-foreground">{g.date} · NixOS {g.version}{col.job ? ` · built for: ${why(col.job)}` : ""}</span>
        {col.changed.length > 0 && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            Changed:
            {col.changed.map((c) => (
              <span key={c} className="flex items-center gap-1.5">
                {APPS.find(([k]) => k === c)?.[1] ?? (c === "system" ? "System config" : "NixOS")}
                {c === "system" ? commitChip(commits, g.manifest?.system, "system") : c !== "nixos" ? commitChip(commits, g.manifest?.apps?.[c], c) : null}
              </span>
            ))}
          </span>
        )}
        {bumped.length > 0 && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            Library bumps:
            {Object.entries(col.bumps).flatMap(([app, b]) =>
              (["ui", "tokens"] as const).filter((k) => b[k]).map((k) => (
                <span key={app + k} className="flex items-center gap-1.5">
                  {APPS.find(([a]) => a === app)?.[1]} → {k} {commitChip(commits, g.manifest?.pins?.[app]?.[k], k)}
                </span>
              )),
            )}
          </span>
        )}
        {(g.tasks ?? []).map((t) => <span key={t.id} className="truncate text-xs text-muted-foreground">· {t.title}</span>)}
      </>
    );
    if (!g.current) action = <Button variant="danger" loading={p.busy === `gen${g.number}`} onClick={() => p.rollback(g)}>Roll back to {g.number}</Button>;
  } else if (col?.kind === "failed") {
    body = (
      <>
        <span className="text-sm text-destructive">Build failed: nothing changed</span>
        <span className="text-xs text-muted-foreground">{stamp(col.t)} · {why(col.job)}</span>
        <span className="line-clamp-3 text-xs text-muted-foreground">{col.job.result}</span>
      </>
    );
  } else if (col?.kind === "commit") {
    const l = libraries.find((k) => k.key === col.lib);
    const on = (l?.apps ?? []).filter((a) => a.pin === col.c.short).map((a) => a.label);
    body = (
      <>
        <span className="flex items-center gap-2 text-sm text-foreground">{l?.lib} {commitChip(commits, col.c.short, col.lib)}{col.c.short === l?.latest ? " latest" : ""}</span>
        <span className="text-xs text-muted-foreground">{stamp(col.t)} · {col.c.subject}</span>
        {on.length > 0 && <span className="text-xs text-muted-foreground">Apps on this commit: {on.join(", ")}</span>}
      </>
    );
  } else if (col?.kind === "available") {
    const notable = packages.filter((k) => k.kind === "notable").slice(0, 8);
    body = (
      <>
        <span className="text-sm text-foreground">Available, not installed yet</span>
        {entries.length === 0 && <span className="text-xs text-muted-foreground">Everything is current.</span>}
        {entries.map((e) => (
          <span key={e.group + e.name} className="truncate text-xs text-muted-foreground">· {e.name}: {e.installed} → {e.available}{e.note ? ` (${e.note})` : ""}</span>
        ))}
        {packages.length > 0 && <span className="text-xs text-muted-foreground">{packages.length} packages change with the upgrade{notable.length ? `: ${notable.map((k) => `${k.name} ${k.installed} → ${k.available}`).join(", ")}` : ""}</span>}
      </>
    );
    if (os) action = <Button loading={p.busy === "upgrade"} onClick={() => p.upgrade(os.available)}>Upgrade NixOS</Button>;
  }
  return (
    <div className="flex h-36 shrink-0 items-start gap-4 border-t border-border px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-y-auto">{body}</div>
      {action}
    </div>
  );
}
