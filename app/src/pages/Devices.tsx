import { Icon, type IconName } from "@chris/ui";
import type { PageId } from "../pages";
import { PageCard } from "../ui";

// The Devices menu's cards, like Themes & Appearance: each card opens its sub-page (also listed in the sidebar).
const CARDS: { id: PageId; title: string; value: string; icon: IconName }[] = [
  { id: "sound", title: "Sound", value: "Speakers, headphones and app volume", icon: "volume-2" },
  { id: "inputs", title: "Mic & Camera", value: "Microphones, cameras and who is using them", icon: "mic" },
  { id: "keyboard", title: "Keyboard & Mouse", value: "Layout, key repeat, pointer and touchpad", icon: "keyboard" },
  { id: "display", title: "Display", value: "Resolution, refresh rate, scale and night light", icon: "monitor" },
  { id: "bluetooth", title: "Bluetooth", value: "Adapters, paired devices and USB", icon: "bluetooth" },
];

export function DevicesPage({ go }: { go: (p: PageId) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {CARDS.map((c) => (
        <PageCard key={c.id} title={c.title} value={c.value} onOpen={() => go(c.id)}>
          <Icon name={c.icon} className="absolute inset-0 m-auto size-16 text-muted-foreground/40" />
        </PageCard>
      ))}
    </div>
  );
}
