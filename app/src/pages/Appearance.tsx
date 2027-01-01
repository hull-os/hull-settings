import { SelectField, SettingRow, Slider, Switch } from "@chris/ui";
import { SPLASHES, Splash } from "@chris/ui/splash";
import type { PageId } from "../pages";
import { useState } from "react";
import { call, useAct, useData, type Appearance, type ThemePalette } from "../api";
import { PaletteFill } from "./Theme";
import { Loading, PageCard, Section } from "../ui";

export function AppearancePage({ go }: { go: (p: PageId) => void }) {
  const { data, error, reload } = useData<Appearance>("appearance_get", 8000);
  const act = useAct(reload);
  const { data: palettes } = useData<ThemePalette[]>("theme_palettes_get", 8000);
  const [size, setSize] = useState<number | null>(null);
  if (!data) return <Loading error={error} />;
  const theme = palettes?.find((p) => p.active);
  const hypr = data.hypr;

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <PageCard title="Theme" value={theme?.label ?? data.theme} onOpen={() => go("theme")}>
          {theme && <PaletteFill palette={theme} />}
        </PageCard>
        <PageCard title="Wallpaper" value={data.wallpaper ? (SPLASHES.find((s) => s.id === data.wallpaper)?.label ?? data.wallpaper) : "None"} onOpen={() => go("wallpaper")}>
          {data.wallpaper && <Splash key={data.wallpaper} name={data.wallpaper} />}
        </PageCard>
      </div>

      <Section title="Text" hint="Written to the design tokens; the desktop is rebuilt when you change it.">
        <SettingRow label="Interface font" fill>
          <SelectField aria-label="Interface font" value={data.font} options={data.fonts.map((f) => ({ value: f }))} onValueChange={(name) => act("Changing font", () => call("font_set", { name }))} />
        </SettingRow>
        {data.text_size != null && (
          <SettingRow label="Text size" hint={`${size ?? data.text_size} px: bar, tabs, menus, terminal`} fill>
            <Slider
              label="Text size"
              min={10}
              max={18}
              value={size ?? data.text_size}
              onChange={setSize}
              onCommit={(v) => act("Changing text size", () => call("text_size_set", { size: v })).finally(() => setSize(null))}
            />
          </SettingRow>
        )}
      </Section>

      <Section title="Notifications">
        <SettingRow label="Do not disturb" hint="Hide notifications until turned off">
          <Switch label="Do not disturb" tool="setDoNotDisturb" checked={data.dnd} onChange={(on) => act("Do not disturb", () => call("dnd_set", { on }))} />
        </SettingRow>
      </Section>

      <Section title="Windows">
        <SettingRow label="Animations" hint="Window and workspace motion">
          <Switch
            label="Animations"
            checked={hypr["animations.enabled"] === true}
            onChange={(value) => act("Animations", () => call("hypr_set", { key: "animations.enabled", value }))}
          />
        </SettingRow>
      </Section>
    </>
  );
}
