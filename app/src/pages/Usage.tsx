import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button, Input, dragRefProps, modelFromCloud, modelFromSurface, modelRef, type DragRef } from "@chris/ui";
import { CHART_COLORS, CycleChart, RingGauge } from "@chris/ui/charts";
import { call, useAct, useData } from "../api";
import { ClaudeLogo, GeminiLogo, GroqLogo, SupabaseLogo, Titled } from "../logos";
import { Empty, Loading } from "../ui";

// Settings → Usage (docs/settings-app.md → Usage): how much of each outside service's allowance is used, read from
// local files and the usage ledger (src-tauri/src/usage.rs). A full-window board, no scrolling: Supabase large top left, the Claude
// accounts top right, the local agent's free cloud models across the bottom (a panel per provider, a column per model); panels meet
// edge to edge on 1px lines and every chart grows to fill its panel. Narrow windows stack the panels and scroll.
// Add a service by adding a panel here (and a place for it in the grid) and its source in usage.rs.

type Count = { bytes: number; queries: number };
type Month = Count & { by_tool?: Record<string, number> };
/** db-usage.json: "YYYY-MM" → the month, and "days" → "YYYY-MM-DD" → the day (from 2026-12-17). */
type MeterFile = Record<string, Month> & { days?: Record<string, Count> };
type Meter = { name: string; months: MeterFile | null };
type Sample = { t: number; org: string; u: { fh?: number; sd?: number } };
/** The usage ledger's reading of one surface (`usage now --json`; ~/system docs/orchestration.md → 1). */
type LedgerWindow = { window: string; used_pct: number | null; resets: string | null; estimated: boolean };
type Surface = {
  surface: string;
  kind: "local" | "free cloud" | "claude";
  account: string | null;
  org: string | null;
  windows: LedgerWindow[];
  available: boolean;
  until: string | null;
  reading_at: string | null;
  stale: boolean;
  note?: string;
};
type CloudCount = { requests: number; prompt_tokens: number; completion_tokens: number; limited: number };
type CloudModel = {
  provider: string;
  model: string;
  hours?: Record<string, CloudCount>;
  days?: Record<string, CloudCount>;
  limits?: { requests_per_day: number | null; requests_left: number | null; requests_full_at: number; tokens_per_minute: number | null; at: number };
  last?: { at: number; status: number };
  /** Google sends no limits: the agent counts requests per its day (to midnight Pacific) until a 429 names the limit. */
  quota_day?: { date: string; requests: number; full_at: number };
};
type UsageData = {
  cloud: Record<string, CloudModel> | null;
  /** null where Supabase usage isn't set up (a machine on its own local database): no panel, no button. */
  supabase: { apps: Meter[]; limit: number; dashboard: string; cycle_day: number } | null;
  claude: { surfaces: Surface[] | null; desktop: Sample[] };
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const gb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(b >= 10 * 1024 ** 3 ? 1 : 2)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(0)} MB` : `${Math.round(b / 1024)} KB`);
const span = (ms: number) => {
  const m = Math.max(1, Math.round(ms / MIN));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
};
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** A reset time as short as it can be: "22:00" today, "Thu 17:00" this week. */
const resetAt = (t: number) => (t - Date.now() < 20 * HOUR ? time(t) : `${new Date(t).toLocaleDateString([], { weekday: "short" })} ${time(t)}`);
const date = (d: Date) => d.toLocaleDateString([], { day: "numeric", month: "short" });
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const floorHour = (t: number) => Math.floor(t / HOUR) * HOUR;

const BOARD = "grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,3fr)_minmax(19rem,2fr)] lg:overflow-hidden";

/** Claude: the plan limits of each account (the usage ledger). Under Providers → Claude. */
export function ClaudeUsagePage() {
  const { data, error } = useData<UsageData>("usage_get", 30000);
  if (!data) return <Loading error={error} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ClaudeSignIn />
      <div className={BOARD}>
        <Claude data={data.claude} wide />
      </div>
    </div>
  );
}

/** Add a Claude sign-in: a desktop app and a terminal login, for the orchestration. The owner signs in in both windows;
 *  the account's graph appears here once its desktop app has reported usage. (Settings → Providers → Claude.) */
function ClaudeSignIn() {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; tone: "good" | "bad" } | null>(null);
  const add = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await call<{ key: string; error: string }>("claude_account_add", { name });
      setName("");
      setNote(
        r.error
          ? { text: `Added ${r.key}, but a window did not open: ${r.error}`, tone: "bad" }
          : { text: `Added ${r.key}. Sign in in the Claude window and the terminal that opened; its graph appears here once it has reported.`, tone: "good" },
      );
    } catch (e) {
      setNote({ text: `Could not add the sign-in: ${String(e)}`, tone: "bad" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name for the new Claude sign-in"
        aria-label="New Claude sign-in name"
        className="max-w-xs"
      />
      <Button variant="primary" disabled={!name.trim()} loading={busy} onClick={add}>
        Add a sign-in
      </Button>
      {note && <span className={`text-sm ${note.tone === "bad" ? "text-destructive" : "text-muted-foreground"}`}>{note.text}</span>}
    </div>
  );
}

/** Supabase: the database transfer against the free allowance. Under Providers → Supabase. */
export function SupabaseUsagePage() {
  const { data, error, reload } = useData<UsageData>("usage_get", 30000);
  const act = useAct(reload);
  if (!data) return <Loading error={error} />;
  if (!data.supabase) return <Empty>Supabase is not set up on this machine.</Empty>;
  return (
    <div className={BOARD}>
      <Supabase data={data.supabase} open={() => act("Open Supabase usage", () => call("usage_open_supabase"))} />
    </div>
  );
}

/** One provider's free-tier graph (its models): shown on its card on the OpenCode page once its key is set. */
export function ProviderUsage({ provider }: { provider: string }) {
  const { data, error } = useData<UsageData>("usage_get", 30000);
  if (!data) return <Loading error={error} />;
  return (
    <div className="h-72 min-h-0 overflow-hidden">
      <Cloud data={data.cloud ?? {}} only={provider} />
    </div>
  );
}

/** The free cloud models OpenCode's providers serve (Groq, Gemini): what the local agent sent and what is left. */
export function CloudUsagePage() {
  const { data, error } = useData<UsageData>("usage_get", 30000);
  if (!data) return <Loading error={error} />;
  return (
    <div className={BOARD}>
      <Cloud data={data.cloud ?? {}} />
    </div>
  );
}

/** One panel of the board: a title line (with an action on the right), then content that fills the rest. Panels sit
 *  on the grid's border colour, so the 1px gaps between them are the lines. `fit` panels take only the height their
 *  content needs (a Claude account with nothing to chart). */
/** A panel; with `drag` it drags as that ref (an account or a model: `model:claude:cli:ACCOUNT`), into a chat, the
 *  terminal or another app (the library's ref system). */
function Panel({ title, hint, action, fit, className = "", style, drag, children }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; fit?: boolean; className?: string; style?: CSSProperties; drag?: DragRef; children: ReactNode }) {
  return (
    <section {...(drag ? dragRefProps(drag) : {})} style={style} className={`flex min-w-0 flex-col overflow-hidden border-b border-r border-border px-5 py-4 ${fit ? "flex-none" : "min-h-[22rem] flex-1 lg:min-h-0"} ${className}`}>
      <header className="flex items-start justify-between gap-4 pb-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{title}</div>
          {hint && <div className="truncate text-xs text-muted-foreground">{hint}</div>}
        </div>
        {action}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** Takes the height left in its column and hands it to a chart (the charts take a fixed height). The chart sits in an
 *  absolute box so its own size never feeds back into the measurement. */
function Fill({ min = 90, children }: { min?: number; children: (height: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setH(Math.floor(e.contentRect.height)));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="relative min-h-0 flex-1" style={{ minHeight: min }}>
      <div className="absolute inset-0">{h > 0 && children(h)}</div>
    </div>
  );
}

/** One big figure with its allowance on the left and the reset on the right: the line above each chart. */
function Headline({ value, of, right, sub }: { value: string; of: string; right: string; sub: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 pb-3">
      <div className="text-4xl font-semibold tabular-nums">
        {value} <span className="text-base font-normal text-muted-foreground">{of}</span>
      </div>
      <div className="text-right text-sm text-muted-foreground tabular-nums">
        {right}
        <br />
        {sub}
      </div>
    </div>
  );
}

// ---- Supabase ----------------------------------------------------------------------------------------------

/** The billing cycle containing today: from `day` of this month (or last month, before the `day`th) for a month. */
function cycle(day: number, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth() - (now.getDate() >= day ? 0 : 1), day);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, day);
  return { start, end };
}

/** A meter's running total through the cycle. Days it counted by day are points; what it counted only by month
 *  (before it kept days) and that falls inside the cycle is carried in at the first dated day, as an estimate. */
function runningTotal(m: MeterFile | null, start: Date, end: Date) {
  const days = Object.entries(m?.days ?? {}).filter(([d]) => d >= ymd(start) && d < ymd(end)).sort(([a], [b]) => (a < b ? -1 : 1));
  let carried = 0;
  for (const [key, value] of Object.entries(m ?? {})) {
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    const month = value as Month; // a "YYYY-MM" key is always a month ("days" is the only other key)
    const dated = Object.entries(m?.days ?? {}).filter(([d]) => d.startsWith(key));
    const rest = month.bytes - dated.reduce((n, [, c]) => n + c.bytes, 0);
    const [y, mo] = key.split("-").map(Number);
    const first = dated.map(([d]) => d).sort()[0];
    const to = first ? new Date(first + "T00:00") : new Date(y, mo, 1);
    if (rest > 0 && to > start && new Date(y, mo - 1, 1) < end) carried += rest;
  }
  const points: { t: Date; v: number }[] = [];
  let total = carried;
  const firstDay = days[0]?.[0];
  if (firstDay) points.push({ t: new Date(firstDay + "T00:00"), v: carried });
  for (const [d, c] of days) {
    total += c.bytes;
    const next = new Date(d + "T00:00").getTime() + DAY;
    points.push({ t: new Date(Math.min(next, Date.now())), v: total });
  }
  return { points, total, carried, firstDay };
}

function Supabase({ data, open }: { data: NonNullable<UsageData["supabase"]>; open: () => void }) {
  const { start, end } = cycle(data.cycle_day);
  const thisMonth = ymd(new Date()).slice(0, 7);
  const apps = data.apps.map((a, i) => ({
    key: `app${i}`,
    name: a.name,
    // spread over the greys so a monochrome theme still tells the apps apart (1st and 4th for two apps)
    color: CHART_COLORS[data.apps.length > 1 ? Math.round((i * 3) / (data.apps.length - 1)) % CHART_COLORS.length : 0],
    run: runningTotal(a.months, start, end),
    tools: Object.entries(a.months?.[thisMonth]?.by_tool ?? {}).sort((x, y) => y[1] - x[1]).slice(0, 3),
  }));
  const total = apps.reduce((n, a) => n + a.run.total, 0);

  // one row per time any app has a point; each app holds its last level between its own points
  const times = [...new Set(apps.flatMap((a) => a.run.points.map((p) => p.t.getTime())))].sort((a, b) => a - b);
  const rows = times.map((t) => {
    const row: Record<string, number | Date> & { x: Date } = { x: new Date(t) };
    for (const a of apps) row[a.key] = [...a.run.points].reverse().find((p) => p.t.getTime() <= t)?.v ?? (a.run.firstDay ? 0 : a.run.carried);
    return row;
  });
  const carried = apps.some((a) => a.run.carried > 0);
  const firstDay = apps.map((a) => a.run.firstDay).filter(Boolean).sort()[0];

  return (
    <Panel
      className="lg:col-start-1 lg:row-start-1"
      title={<Titled logo={SupabaseLogo}>Supabase</Titled>}
      hint="Data out, free plan"
      action={
        <Button variant="default" size="md" onClick={open}>
          Open Supabase usage
        </Button>
      }
    >
      <Headline value={gb(total)} of={`of ${gb(data.limit)}`} right={`Resets ${date(end)}`} sub={`in ${span(end.getTime() - Date.now())}`} />
      <Fill min={190}>
        {(h) => (
          <CycleChart
            data={rows}
            series={apps.map((a) => ({ key: a.key, label: a.name, color: a.color }))}
            start={start}
            end={end}
            limit={data.limit}
            limitLabel={`${gb(data.limit)} limit`}
            estimate={carried && firstDay ? { until: new Date(firstDay + "T00:00"), label: "counted by month" } : undefined}
            formatY={gb}
            height={h}
          />
        )}
      </Fill>
      {/* per app: its total this cycle, and what used the most this month (the room the board gives shows it outright) */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-x-8 gap-y-2 pt-3 text-xs text-muted-foreground">
        {apps.map((a) => (
          <div key={a.key} className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="size-2.5 shrink-0" style={{ backgroundColor: a.color }} />
              <span className="text-foreground">{a.name}</span>
              <span className="tabular-nums">{gb(a.run.total)}</span>
            </div>
            {a.tools.length > 0 && (
              <div className="truncate pl-4 tabular-nums">
                Most this month: {a.tools.map(([t, b]) => `${t} ${gb(b)}`).join(" · ")}
              </div>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ---- Claude ------------------------------------------------------------------------------------------------

/** A limit's state now: used (0 once its window ended), when it resets, and whether that time is exact. */
type Limit = { used: number | null; reset: number | null; exact: boolean };
type Account = { key: string; title: string; hint: string; five: Limit; week: Limit; trend: { x: Date; used: number }[]; estimateUntil: Date | null; ref?: DragRef };

function limit(used: number | null | undefined, at: number, reset: number | null, exact: boolean, length: number): Limit {
  const now = Date.now();
  if (used == null) return { used: null, reset, exact };
  if (reset != null && reset <= now) return length === WEEK ? { used: 0, reset: reset + WEEK, exact } : { used: 0, reset: null, exact };
  if (reset == null && now - at > length) return { used: 0, reset: null, exact };
  return { used, reset, exact };
}

/** How a surface stands, in a few words: ready (and how old the reading is), or out and until when. */
function state(s: Surface) {
  const at = s.reading_at ? Date.parse(s.reading_at) : null;
  const age = at == null ? "" : `read ${span(Date.now() - at)} ago`;
  if (!s.available) return s.until ? `Out until ${resetAt(Date.parse(s.until))}` : "Out, reset unknown";
  return s.stale ? `Ready, but ${age}: may have been used since` : `Ready${age ? `, ${age}` : ""}`;
}

/** One entry per Claude account. The CLI login and the desktop app signed in to the same account (its org) spend one
 *  allowance, so they are one panel: its rings from the newest reading of the two, its name the desktop app's (the
 *  CLI's logins are lower case keys), and the hint says where it's signed in. The rings are the ledger's
 *  windows (a desktop app's resets are worked out from its history: ~); the weekly chart is the account's desktop
 *  samples through last week and this one, so the last reset shows. */
function accounts(d: UsageData["claude"]): Account[] {
  const groups = new Map<string, Surface[]>();
  for (const s of (d.surfaces ?? []).filter((x) => x.kind === "claude")) {
    const id = (s.account ?? s.surface.split(":").pop()!).toLowerCase();
    const key = s.org ?? id;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.entries()].map(([key, group]) => {
    const read = (s: Surface) => (s.reading_at ? Date.parse(s.reading_at) : 0);
    const s = group.reduce((a, b) => (read(b) > read(a) ? b : a));
    const at = read(s);
    const lim = (name: string, length: number) => {
      const w = s.windows.find((x) => x.window === name);
      return limit(w?.used_pct, at, w?.resets ? Date.parse(w.resets) : null, !!w && !w.estimated, length);
    };
    const five = lim("5-hour", 5 * HOUR);
    const week = lim("week", WEEK);
    const org = group.find((x) => x.org)?.org;
    const xs = org ? d.desktop.filter((x) => x.org === org) : [];
    const weekStart = week.reset != null ? week.reset - 2 * WEEK : null;
    const trend = weekStart == null ? [] : xs.filter((x) => x.t >= weekStart && x.u.sd != null).map((x) => ({ x: new Date(x.t), used: x.u.sd! }));
    // with no reading near the week's start, don't draw a shape we never saw
    const estimateUntil = trend.length && weekStart != null && trend[0].x.getTime() - weekStart > 6 * HOUR ? trend[0].x : null;
    const desk = group.find((x) => x.surface.startsWith("claude:desktop:"));
    const id = (desk ?? s).account ?? (desk ?? s).surface.split(":").pop()!;
    // the desktop app's surface carries the account's display name; without one, the login's key, capitalised
    const name = desk ? id : `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
    const where = [desk && "desktop app", group.some((x) => x.surface.startsWith("claude:cli:")) && "CLI"].filter(Boolean).join(" and ");
    // the ledger's note on a shared reading ("same account as …") is what this panel already says
    const note = s.note && !s.note.startsWith("same account as") ? ` (${s.note})` : "";
    // dragged, the account is the model it serves on its newest reading's surface, named as here
    const ref = modelRef({ ...modelFromSurface(s), account: name, where: where || null });
    return { key, title: name, hint: `${state(s)}${note}. Signed in: ${where}`, five, week, trend, estimateUntil, ref };
  });
}

function Ring({ l, name, size = 84 }: { l: Limit; name: string; size?: number }) {
  const caption = l.used == null ? "no reading" : l.reset == null ? (l.used === 0 && name === "5 hours" ? "starts on use" : "reset unknown") : `${l.exact ? "" : "~"}${resetAt(l.reset)}`;
  return (
    <div className="flex flex-col items-center gap-1" title={l.reset != null ? `Resets ${new Date(l.reset).toLocaleString()} (in ${span(l.reset - Date.now())})${l.exact ? "" : ", worked out from the desktop app's history"}` : undefined}>
      <RingGauge total={100} segments={[{ value: l.used ?? 0, color: CHART_COLORS[0] }]} size={size} strokeWidth={size / 10} label={<span className={`${size > 90 ? "text-xl" : "text-sm"} font-semibold tabular-nums`}>{l.used == null ? "—" : `${Math.round(l.used)}%`}</span>} />
      <span className="text-xs text-foreground">{name}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{caption}</span>
    </div>
  );
}

/** The right-hand column: one panel per account. An account with a weekly history takes the room left over for its
 *  chart; the others are just their two rings. */
/** `wide`: no Supabase panel beside it, so it takes the full width of the first row. */
function Claude({ data, wide }: { data: UsageData["claude"]; wide?: boolean }) {
  const list = accounts(data);
  const charted = list.filter((a) => a.week.reset != null && a.trend.length > 0);
  // accounts with nothing to chart are only their two rings: side by side in one row under the charted ones
  const small = [
    ...list.filter((a) => !charted.includes(a)).map((a) => ({ key: a.key, title: a.title, hint: a.hint, five: a.five, week: a.week })),
    ...(data.surfaces == null
      ? [{ key: "ledger-none", title: "accounts", hint: "The usage ledger didn't answer (usage now)", five: { used: null, reset: null, exact: true }, week: { used: null, reset: null, exact: true } }]
      : []),
  ];
  return (
    <div className={`flex flex-col gap-px lg:min-h-0 lg:row-start-1 ${wide ? "lg:col-span-2 lg:col-start-1" : "lg:col-start-2"}`}>
      {charted.map((a) => (
        <Panel key={a.key} drag={a.ref} title={<Titled logo={ClaudeLogo}>Claude · {a.title}</Titled>} hint={a.hint}>
          <div className="flex justify-around gap-6 pb-3">
            <Ring l={a.five} name="5 hours" size={80} />
            <Ring l={a.week} name="Week" size={80} />
          </div>
          <Fill min={90}>
            {(h) => (
              <CycleChart
                data={a.trend}
                series={[{ key: "used", label: "Weekly limit", color: CHART_COLORS[0] }]}
                start={new Date(a.week.reset! - 2 * WEEK)}
                end={new Date(a.week.reset!)}
                marks={[{ at: new Date(a.week.reset! - WEEK), label: "reset" }]}
                limit={100}
                limitLabel="limit"
                estimate={a.estimateUntil ? { until: a.estimateUntil } : undefined}
                formatX={date}
                formatY={(v) => `${Math.round(v)}%`}
                height={h}
              />
            )}
          </Fill>
        </Panel>
      ))}
      {small.length > 0 && (
        <div className={`flex gap-px max-sm:flex-col ${charted.length ? "" : "flex-1"}`}>
          {small.map((a) => (
            <Panel key={a.key} drag={(a as Partial<Account>).ref} fit style={{ flex: "1 1 0" }} title={<Titled logo={ClaudeLogo}>Claude · {a.title}</Titled>} hint={a.hint}>
              <div className="flex justify-around gap-2">
                <Ring l={a.five} name="5 hours" size={52} />
                <Ring l={a.week} name="Week" size={52} />
              </div>
            </Panel>
          ))}
        </div>
      )}
      {/* with no chart to grow, the rest of the column stays the panels' colour, not a band of border */}
      {!charted.length && <div className="hidden flex-1 lg:block" />}
    </div>
  );
}

// ---- Free cloud models (the local agent's: Groq, Gemini) -----------------------------------------------------

const PROVIDER_NAMES: Record<string, string> = { groq: "Groq", gemini: "Gemini" };
/** A provider's mark before its name, where we have one (logos.tsx). */
const PROVIDER_LOGOS: Record<string, typeof ClaudeLogo> = { groq: GroqLogo, gemini: GeminiLogo };
/** The agent's cloud providers: each has a panel, even before its first request. */
const PROVIDERS = ["groq", "gemini"];
const count = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`);
const hourKey = (t: number) => {
  const d = new Date(t);
  return `${ymd(d)}T${String(d.getHours()).padStart(2, "0")}`;
};

/** Requests used of the day's allowance, by the provider's own count (its headers: every request on the key, not only
 *  the agent's). Once the time it said it'd be full again has passed, nothing is used. */
function requestsUsed(m: CloudModel): Limit {
  const l = m.limits;
  if (!l?.requests_per_day || l.requests_left == null) return { used: null, reset: null, exact: true };
  if (l.requests_full_at <= Date.now()) return { used: 0, reset: null, exact: true };
  return { used: ((l.requests_per_day - l.requests_left) / l.requests_per_day) * 100, reset: l.requests_full_at, exact: true };
}

/** The agent's requests to one model over the last 24 hours, as a running total by hour (the chart's levels). */
function lastDay(m: CloudModel) {
  const now = Date.now();
  const start = floorHour(now - DAY);
  const rows: { x: Date; requests: number }[] = [];
  let total = 0;
  for (let t = start; t <= now; t += HOUR) {
    total += m.hours?.[hourKey(t)]?.requests ?? 0;
    rows.push({ x: new Date(Math.min(t + HOUR, now)), requests: total });
  }
  return { rows: [{ x: new Date(start), requests: 0 }, ...rows], start: new Date(start), total };
}

/** One model's column: requests left today as a ring with its name and figures beside it, then the agent's last 24
 *  hours below, filling the column. */
function CloudModelColumn({ m }: { m: CloudModel }) {
  const used = requestsUsed(m);
  const day = lastDay(m);
  const today = m.days?.[ymd(new Date())];
  const perDay = m.limits?.requests_per_day ?? null;
  const left = used.used === 0 ? perDay : m.limits?.requests_left;
  // no limits sent (Google): what the agent counted today, until a 429 names the daily limit
  const counted = !m.limits && m.quota_day ? (m.quota_day.full_at > Date.now() ? m.quota_day.requests : 0) : null;
  const caption =
    counted != null ? "used today · limit not known yet" : used.reset != null ? `full ${resetAt(used.reset)}` : used.used === 0 ? "all left" : "no reading";
  const provider = PROVIDER_NAMES[m.provider] ?? m.provider;
  return (
    <div {...dragRefProps(modelRef(modelFromCloud(m)))} className="flex min-h-64 min-w-0 flex-col border-border py-2 md:min-h-0 md:border-l md:px-4 md:py-0 md:first:border-l-0 md:first:pl-0 md:last:pr-0 [&:not(:first-child)]:max-md:border-t">
      <div className="flex items-center gap-3 pb-2" title={used.reset != null ? `${provider} gives all ${perDay} requests back by ${new Date(used.reset).toLocaleString()}` : undefined}>
        <RingGauge total={100} segments={[{ value: used.used ?? 0, color: CHART_COLORS[0] }]} size={60} strokeWidth={6} label={<span className="text-sm font-semibold tabular-nums">{counted != null ? counted : left == null ? "—" : left}</span>} />
        <div className="min-w-0 flex-1 text-xs text-muted-foreground tabular-nums">
          <div className="truncate text-sm text-foreground" title={m.model}>{m.model.split("/").pop()}</div>
          <div className="truncate">{perDay ? `left of ${perDay} · ${caption}` : caption}</div>
          <div className="flex flex-wrap gap-x-3">
            <span>
              Today <span className="text-foreground">{today?.requests ?? 0}</span> requests
            </span>
            <span>
              <span className="text-foreground">{count((today?.prompt_tokens ?? 0) + (today?.completion_tokens ?? 0))}</span> tokens
            </span>
            {!!today?.limited && (
              <span>
                <span className="text-foreground">{today.limited}</span> at the limit (handed on)
              </span>
            )}
            {m.limits?.tokens_per_minute && <span>{count(m.limits.tokens_per_minute)} tokens a minute</span>}
          </div>
        </div>
      </div>
      <Fill min={110}>
        {(h) => (
          <CycleChart
            data={day.rows}
            series={[{ key: "requests", label: "Requests (agent)", color: CHART_COLORS[0] }]}
            start={day.start}
            end={new Date()}
            limit={perDay ?? undefined}
            limitLabel={perDay ? `${perDay} a day` : undefined}
            formatX={(d) => time(d.getTime())}
            formatY={(v) => `${Math.round(v)}`}
            height={h}
          />
        )}
      </Fill>
    </div>
  );
}

/** The bottom row, the board's full width: one panel per provider side by side, each as wide as its models need, one
 *  column per model. A provider the agent hasn't used yet still has its panel, saying so. */
function Cloud({ data, only }: { data: Record<string, CloudModel>; only?: string }) {
  const providers = only ? [only] : [...new Set([...PROVIDERS, ...Object.values(data).map((m) => m.provider)])];
  return (
    <div className="flex flex-col gap-px lg:col-span-2 lg:col-start-1 lg:min-h-0 lg:flex-row lg:row-start-2">
      {providers.map((p) => {
        const models = Object.entries(data).filter(([, m]) => m.provider === p);
        const name = PROVIDER_NAMES[p] ?? p;
        const title = PROVIDER_LOGOS[p] ? <Titled logo={PROVIDER_LOGOS[p]}>{name}</Titled> : name;
        if (!models.length)
          return (
            <Panel key={p} fit title={title} hint={`Free tier, used by the local agent: appears after its first request to ${name}`} className="lg:flex-1">
              <div />
            </Panel>
          );
        return (
          <Panel key={p} title={title} hint="Free tier, used by the local agent: each model has its own limits" style={{ flexGrow: models.length }}>
            <div className="grid flex-1 md:min-h-0 md:grid-cols-[repeat(var(--models),minmax(0,1fr))]" style={{ "--models": models.length } as CSSProperties}>
              {models.map(([key, m]) => (
                <CloudModelColumn key={key} m={m} />
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
