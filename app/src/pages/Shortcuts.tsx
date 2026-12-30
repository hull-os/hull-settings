import { Kbd, SearchField, SettingRow } from "@chris/ui";
import { useState } from "react";
import { useData } from "../api";
import { Empty, Loading, Section } from "../ui";

type Shortcuts = { groups: { name: string; items: { label: string; combos: string[][] }[] }[] };

/** Keyboard shortcuts: every bind of the running Hyprland, described in hyprland.lua ("Group: what it does"). Read only. */
export function ShortcutsPage() {
  const { data, error } = useData<Shortcuts>("shortcuts_get", 15000);
  const [q, setQ] = useState("");
  if (!data) return <Loading error={error} />;
  const needle = q.trim().toLowerCase();
  const groups = data.groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => !needle || `${g.name} ${i.label} ${i.combos.map((c) => c.join(" ")).join(" ")}`.toLowerCase().includes(needle)),
    }))
    .filter((g) => g.items.length > 0);
  return (
    <>
      <SearchField value={q} onChange={setQ} placeholder="Search shortcuts: a key, or what it does" aria-label="Search shortcuts" />
      {groups.length === 0 && <Empty>No shortcut matches “{q}”.</Empty>}
      {groups.map((g) => (
        <Section key={g.name} title={g.name}>
          {g.items.map((i) => (
            <SettingRow key={i.label} label={i.label}>
              <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                {i.combos.map((c, n) => (
                  <span key={n} className="flex items-center gap-1">
                    {c.map((k, m) => (
                      <Kbd key={m}>{k}</Kbd>
                    ))}
                  </span>
                ))}
              </span>
            </SettingRow>
          ))}
        </Section>
      ))}
    </>
  );
}
