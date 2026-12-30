// Lucide icons this app needs that @chris/ui doesn't bundle yet (its list: ~/src/ui/scripts/icons.txt). They are
// added to the same "lucide" set, so <Icon name={CAMERA} /> works like any other. Move them into @chris/ui
// (and delete this file) the next time that library is bumped.
import { addCollection } from "@iconify/react";
import type { IconName } from "@chris/ui";

const g = (d: string) => `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2">${d}</g>`;

addCollection({
  prefix: "lucide",
  width: 24,
  height: 24,
  icons: {
    camera: {
      body: g('<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>'),
    },
    "camera-off": {
      body: g('<path d="M14.564 14.558a3 3 0 1 1-4.122-4.121M2 2l20 20"/><path d="M20 20H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 .819-.175m2.879-2.801A2 2 0 0 1 10.004 4h3.993a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v7.344"/>'),
    },
  },
});

export const CAMERA = "camera" as IconName;
export const CAMERA_OFF = "camera-off" as IconName;
