import { useEffect, useRef, useState } from "react";
import { Icon } from "@chris/ui";
import { SPLASHES, Splash } from "@chris/ui/splash";
import { call, useAct, useData, type Appearance } from "../api";
import { Loading } from "../ui";

/** A card that runs its splash only while it is on screen (21 live canvases at once would be heavy). */
function Card({ id, label, current, onPick }: { id: string; label: string; current: boolean; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "100px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onPick}
      aria-pressed={current}
      className="group relative block aspect-video w-full overflow-hidden text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ backgroundColor: "var(--color-desktop)", boxShadow: current ? "inset 0 0 0 2px var(--color-foreground)" : "inset 0 0 0 1px var(--color-border)" }}
    >
      {visible && <Splash name={id} />}
      <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-background/70 px-3 py-1.5 text-sm">
        {label}
        {current && <Icon name="check" className="size-4" />}
      </span>
    </button>
  );
}

/** Themes & Appearance → Wallpaper: every splash of the component library, live and in the theme's colours; click one. */
export function WallpaperPage() {
  const { data, error, reload } = useData<Appearance>("appearance_get", 8000);
  const act = useAct(reload);
  if (!data) return <Loading error={error} />;
  const pick = (id: string) => act("Changing wallpaper", () => call("wallpaper_set", { id }));
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] gap-3">
      <button
        type="button"
        onClick={() => pick("")}
        aria-pressed={!data.wallpaper}
        className="relative flex aspect-video w-full items-center justify-center text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{ backgroundColor: "var(--color-desktop)", boxShadow: !data.wallpaper ? "inset 0 0 0 2px var(--color-foreground)" : "inset 0 0 0 1px var(--color-border)" }}
      >
        None: the plain desktop colour
        {!data.wallpaper && <Icon name="check" className="absolute bottom-2 right-3 size-4 text-foreground" />}
      </button>
      {SPLASHES.map((s) => (
        <Card key={s.id} id={s.id} label={s.label} current={data.wallpaper === s.id} onPick={() => pick(s.id)} />
      ))}
    </div>
  );
}
