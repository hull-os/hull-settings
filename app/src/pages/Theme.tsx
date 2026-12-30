import { Button, ColorPicker, Icon, Input, SettingRow } from "@chris/ui";
import { applyOverrides, applyTheme } from "@chris/tokens/runtime";
import { useEffect, useState } from "react";
import { call, useAct, useData, type ThemeColor, type ThemePalette } from "../api";
import { Loading, Section } from "../ui";

/** The order of a palette strip: surfaces dark to light-ish, lines, text, accent, status (as `ui-theme palettes` names them). */
const STRIP = [
  "color.desktop", "color.bar", "color.surface_dim", "color.surface", "color.hover", "color.pressed", "color.selection",
  "color.border", "color.focus", "color.handle", "color.text_dim", "color.text_muted", "color.text",
  "color.brand", "status.good", "status.warn", "status.bad", "status.info",
];

/** One theme's colours as a band of edge-to-edge swatches, with its 16 terminal colours as a thin band under it. */
export function PaletteStrip({ palette, tall = false }: { palette: ThemePalette; tall?: boolean }) {
  const c = palette.colors;
  return (
    <div className="flex flex-col overflow-hidden" style={{ boxShadow: `inset 0 0 0 1px ${c["color.border"]}` }} aria-hidden>
      <div className={`flex ${tall ? "h-10" : "h-6"}`}>
        {STRIP.map((id) => (
          <span key={id} className="flex-1" style={{ backgroundColor: c[id] }} />
        ))}
      </div>
      {palette.terminal.length > 0 && (
        <div className="flex h-1.5">
          {palette.terminal.map((t, i) => (
            <span key={i} className="flex-1" style={{ backgroundColor: t }} />
          ))}
        </div>
      )}
    </div>
  );
}

/** One theme's colours filling the whole box, edge to edge: a column per colour, the terminal colours along the bottom. */
export function PaletteFill({ palette }: { palette: ThemePalette }) {
  const c = palette.colors;
  return (
    <div className="absolute inset-0 flex flex-col" aria-hidden>
      <div className="flex flex-1">
        {STRIP.map((id) => (
          <span key={id} className="flex-1" style={{ backgroundColor: c[id] }} />
        ))}
      </div>
      {palette.terminal.length > 0 && (
        <div className="flex h-3">
          {palette.terminal.map((t, i) => (
            <span key={i} className="flex-1" style={{ backgroundColor: t }} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A theme to pick: its name and words above, its palette below (after the fate.energy app's theme picker). */
function ThemeCard({ palette, onPick }: { palette: ThemePalette; onPick: () => void }) {
  const active = palette.active;
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={`flex flex-col gap-3 p-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-secondary" : "hover:bg-accent"}`}
      style={{ boxShadow: active ? "inset 0 0 0 2px var(--color-foreground)" : "inset 0 0 0 1px var(--color-border)" }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium leading-tight">{palette.label}</p>
          <p className="mt-1 text-xs leading-snug text-muted-foreground">{palette.description || " "}</p>
        </div>
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          {palette.edited && "edited · "}
          {palette.scheme}
          {active && <Icon name="check" className="size-4 text-foreground" />}
        </span>
      </div>
      <div className="mt-auto">
        <PaletteStrip palette={palette} />
      </div>
    </button>
  );
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** A small palette to start from: neutrals, then hues. Any #rrggbb can be typed in the box. */
const PICK = [
  "#000000", "#18181b", "#3f3f46", "#71717a", "#a1a1aa", "#e4e4e7", "#f4f4f5", "#ffffff",
  "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#06b6d4", "#3b82f6", "#6366f1", "#8b5cf6", "#ec4899",
].map((c) => ({ key: c, label: c, color: c }));

/** Relative luminance, to write a swatch's name in whichever of the theme's text / background reads on it. */
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The active theme's colours, every one labelled (after the fate.energy app's debug palette); click one to edit it. */
function ColourGrid({ colors, selected, onSelect }: { colors: ThemeColor[]; selected: string; onSelect: (id: string) => void }) {
  const text = colors.find((c) => c.id === "color.text")?.value ?? "";
  const ground = colors.find((c) => c.id === "color.desktop")?.value ?? "";
  const ink = (bg: string) => (HEX.test(bg) && HEX.test(text) && HEX.test(ground) ? (Math.abs(lum(bg) - lum(text)) > Math.abs(lum(bg) - lum(ground)) ? text : ground) : undefined);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]">
      {colors.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onSelect(c.id)}
          aria-pressed={selected === c.id}
          title={`${c.label}: ${c.value}${c.edited ? ` (theme: ${c.base})` : ""}`}
          className="relative flex h-16 flex-col justify-between p-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{
            backgroundColor: c.value,
            color: ink(c.value),
            boxShadow: selected === c.id ? "inset 0 0 0 2px var(--color-foreground)" : undefined,
          }}
        >
          <span className="text-xs leading-none">{c.label}</span>
          <span className="flex items-center justify-between font-mono text-[0.65rem] leading-none opacity-80">
            {c.value}
            {c.edited && <Icon name="pencil" className="size-3" />}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Themes & Appearance → Theme: every theme as a palette card, then the active theme's colours to edit. */
export function ThemePage() {
  const { data: palettes, error, reload } = useData<ThemePalette[]>("theme_palettes_get", 8000);
  const { data: colors, reload: reloadColors } = useData<ThemeColor[]>("theme_colors_get", 8000);
  const both = async () => void (await Promise.all([reload(), reloadColors()]));
  const act = useAct(both);
  const [id, setId] = useState("color.surface");
  const current = colors?.find((c) => c.id === id);
  const [hex, setHex] = useState("");
  useEffect(() => setHex(current?.value ?? ""), [current?.value, id]);
  if (!palettes) return <Loading error={error} />;
  const active = palettes.find((p) => p.active);
  const edited = colors?.filter((c) => c.edited) ?? [];

  // show a change at once (the poll would take a few seconds): the theme's attribute and its own colour edits
  const showOverrides = async () => applyOverrides(await call<Record<string, string>>("theme_overrides_get"));
  const pick = (name: string) =>
    act("Switching theme", async () => {
      await call("theme_set", { name });
      applyTheme(name);
      await showOverrides();
    });
  const edit = (what: string, fn: () => Promise<unknown>) =>
    act(what, async () => {
      await fn();
      await showOverrides();
    });
  const set = (value: string) =>
    current && HEX.test(value) && value.toLowerCase() !== current.value.toLowerCase() && edit("Changing colour", () => call("theme_color_set", { id, value }));

  return (
    <>
      <Section title="Theme" hint="Changes the whole desktop and its apps at once: bar, terminal, menus, notifications, windows.">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-2">
          {palettes.map((p) => (
            <ThemeCard key={p.name} palette={p} onPick={() => !p.active && pick(p.name)} />
          ))}
        </div>
      </Section>

      {colors && current && (
        <Section
          title={`Colours of ${active?.label ?? "this theme"}`}
          hint="Click a colour to change it. Edits are kept per theme and layered over it: the desktop, the apps and the settings update together."
          action={edited.length > 0 && <Button onClick={() => edit("Resetting colours", () => call("theme_color_reset", {}))}>Reset all</Button>}
        >
          <ColourGrid colors={colors} selected={id} onSelect={setId} />
          <SettingRow label={current.label} hint={current.edited ? `Edited. The theme has ${current.base}.` : "As the theme has it."}>
            <div className="flex items-center gap-2">
              <span className="size-5 shrink-0" style={{ backgroundColor: current.value, boxShadow: "inset 0 0 0 1px var(--color-border)" }} />
              <Input
                aria-label={`${current.label} hex`}
                className="w-28"
                value={hex}
                spellCheck={false}
                onChange={(e) => setHex(e.target.value)}
                onBlur={() => (HEX.test(hex) ? set(hex) : setHex(current.value))}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              <ColorPicker colors={PICK} value={PICK.find((p) => p.color === current.value)?.key} onChange={(k) => k && set(k)} columns={8} allowNone={false} label="Pick a colour" />
              {current.edited && (
                <Button variant="ghost" onClick={() => edit("Resetting colour", () => call("theme_color_reset", { id }))}>
                  Reset
                </Button>
              )}
            </div>
          </SettingRow>
        </Section>
      )}
    </>
  );
}
