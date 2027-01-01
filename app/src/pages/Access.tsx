import { SettingRow, Switch } from "@chris/ui";
import { call, useAct, useData } from "../api";
import { Loading, Section } from "../ui";

type Agent = { id: string; label: string; hint: string; read: boolean; act: boolean };
type App = { id: string; label: string; share: boolean; values: boolean };
type Change = { t: number; group: string; id: string; key: string; on: boolean };
type Access = { agents: Agent[]; apps: App[]; log: Change[]; file: string };

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Desktop access: which agents may read the open apps' controls (names, roles, states: no screenshots) and press the
 * ones an app declares, and which apps share them. Pressing a control is gated by its tool's tier as if the tool were
 * called: read, show and do run; apply and pay ask you first. Never-read fields (passwords, keys) never appear.
 * These switches run no declared tool, so no agent can change them (src-tauri/src/access.rs).
 */
export function AccessPage() {
  const { data, error, reload } = useData<Access>("access_get", 5000);
  const act = useAct(reload);
  if (!data) return <Loading error={error} />;
  const set = (what: string, group: "agents" | "apps", id: string, key: string, on: boolean) =>
    act(what, () => call("access_set", { group, id, key, on }));
  const label = (c: Change) =>
    (c.group === "agents" ? data.agents.find((a) => a.id === c.id)?.label : data.apps.find((a) => a.id === c.id)?.label) ?? c.id;
  const word: Record<string, string> = { read: "read the desktop", act: "act on controls", share: "share controls", values: "share field text" };

  return (
    <>
      <Section title="Agents" hint="Reading shows an agent the controls on screen. Acting lets it press the ones an app declares; anything at tier apply or pay still asks you first.">
        {data.agents.map((a) => (
          <SettingRow key={a.id} label={a.label} hint={a.hint}>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Read
                <Switch label={`${a.label}: read the desktop`} checked={a.read} onChange={(on) => set(`${a.label}: read`, "agents", a.id, "read", on)} />
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Act
                <Switch label={`${a.label}: act on controls`} checked={a.act} onChange={(on) => set(`${a.label}: act`, "agents", a.id, "act", on)} />
              </span>
            </div>
          </SettingRow>
        ))}
      </Section>

      <Section title="Apps" hint="An app that isn't shared answers no agent. Field text (what's typed in a search box, say) is off unless you turn it on; passwords and keys are never shared.">
        {data.apps.map((a) => (
          <SettingRow key={a.id} label={a.label}>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Controls
                <Switch label={`${a.label}: share controls`} checked={a.share} onChange={(on) => set(`${a.label}: controls`, "apps", a.id, "share", on)} />
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Field text
                <Switch label={`${a.label}: share field text`} checked={a.values} onChange={(on) => set(`${a.label}: field text`, "apps", a.id, "values", on)} />
              </span>
            </div>
          </SettingRow>
        ))}
      </Section>

      <Section title="Recent changes" hint={`Saved in ${data.file}; every change is logged.`}>
        {data.log.length === 0 ? (
          <p className="text-sm text-muted-foreground">No changes yet: nothing is shared.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {data.log.map((c, i) => (
              <li key={i} className="flex justify-between gap-4">
                <span>
                  {label(c)}: {c.on ? "may" : "may not"} {word[c.key] ?? c.key}
                </span>
                <span className="text-muted-foreground">{WHEN.format(new Date(c.t * 1000))}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
