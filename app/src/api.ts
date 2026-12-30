import { invoke } from "@tauri-apps/api/core";
import { refResolver, useToast, type DragRef, type RefLookup } from "@chris/ui";
import { useCallback, useEffect, useRef, useState } from "react";

/** Call a Rust command (src-tauri/src/lib.rs). Rejects with the tool's error text. */
export const call = <T = void>(cmd: string, args?: Record<string, unknown>) => invoke<T>(cmd, args);

/** RefProvider's two hands: look a `kind:id` up and open it (the `ref` command, through the Rust side). */
const refText = (r: DragRef) => `${r.kind}:${r.id}`;
export const resolveRef = refResolver((r) => call<RefLookup | null>("ref_show", { r: refText(r) }));
export const openRef = (r: DragRef) => void call("ref_open", { r: refText(r) }).catch(() => {});

/** Load a command's data now, on window focus, and every `ms`. `reload()` refreshes on demand. */
export function useData<T>(cmd: string, ms = 5000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const reload = useCallback(async () => {
    try {
      const d = await call<T>(cmd);
      if (alive.current) (setData(d), setError(null));
    } catch (e) {
      if (alive.current) setError(String(e));
    }
  }, [cmd]);
  useEffect(() => {
    alive.current = true;
    reload();
    const id = setInterval(() => !document.hidden && reload(), ms);
    window.addEventListener("focus", reload);
    return () => {
      alive.current = false;
      clearInterval(id);
      window.removeEventListener("focus", reload);
    };
  }, [reload, ms]);
  return { data, error, reload };
}

/** Run a change: failures show as a toast, and the page re-reads the real state afterwards either way. */
export function useAct(reload: () => void | Promise<void>) {
  const { push } = useToast();
  return useCallback(
    async (what: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        push({ title: `${what} failed`, body: String(e), tone: "bad" });
      } finally {
        await reload();
      }
    },
    [push, reload],
  );
}

export type Act = ReturnType<typeof useAct>;

// ---- data shapes (what the Rust side returns) ----
export type Appearance = {
  theme: string;
  wallpaper: string;
  themes: string[];
  font: string;
  fonts: string[];
  text_size: number | null;
  dnd: boolean;
  hypr: Record<string, number | boolean | string>;
  layouts: string[];
  has_touchpad: boolean;
};
export type AudioNode = { id: number; name: string; default: boolean; volume: number; muted: boolean };
export type Audio = { sinks: AudioNode[]; sources: AudioNode[]; streams: AudioNode[] };
export type Camera = { device: string; id: string; name: string; default: boolean };
export type Inputs = { mics: AudioNode[]; cameras: Camera[]; users: { app: string; kind: "mic" | "camera"; device: string }[] };
export type BtDevice = { mac: string; name: string; named: boolean; icon: string; paired: boolean; connected: boolean; trusted: boolean; battery: number | null };
export type Bluetooth = { alias: string; powered: boolean; scanning: boolean; devices: BtDevice[]; usb: { name: string; vendor: string }[] };
export type NetDevice = { device: string; type: string; state: string; connection: string; ip: string; gateway: string; dns: string[] };
export type WifiNetwork = { ssid: string; signal: number; active: boolean; secured: boolean };
export type Network = {
  wifi_enabled: boolean;
  wifi_device: string;
  devices: NetDevice[];
  networks: WifiNetwork[];
  known: { name: string; ssid: string; active: boolean }[];
  vpns: { name: string; active: boolean }[];
};
export type Summary = {
  theme: string;
  font: string;
  dnd: boolean;
  volume: number | null;
  muted: boolean | null;
  output: string | null;
  mic: { name: string; muted: boolean } | null;
  cameras: number;
  capturing: string[];
  keyboard: { layout: string; repeat: number };
  bt: { powered: boolean; connected: number } | null;
  net: { wifi_enabled: boolean; wifi: WifiNetwork | null; wired: NetDevice | null } | null;
};

/** One theme as a palette card shows it (from `ui-theme palettes`): its editable colours by id (color.surface, status.good, ...,
 *  with the person's edits to it) and its 16 terminal colours (none when the theme sets none). */
export type ThemePalette = {
  name: string; label: string; description: string; scheme: "dark" | "light"; active: boolean; edited: boolean;
  colors: Record<string, string>; terminal: string[];
};

/** One editable colour of the active theme (from `ui-theme colors`). */
export type ThemeColor = { id: string; label: string; group: string; base: string; value: string; edited: boolean };
