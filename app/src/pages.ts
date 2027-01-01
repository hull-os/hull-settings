import type { IconName } from "@chris/ui";

export type PageId = "home" | "appearance" | "devices" | "sound" | "inputs" | "keyboard" | "bluetooth" | "network" | "providers" | "claude" | "openai" | "supabase" | "opencode" | "system" | "wallpaper" | "theme" | "display" | "shortcuts" | "recording" | "access";

/** Pages are organized by what you're doing (docs/settings-app.md): Sound = what you hear, Mic & Camera = what
 *  captures you. Old ids still accepted by `settings --page` are mapped in `PAGE_ALIASES`. */
export const PAGES: { id: Exclude<PageId, "wallpaper" | "theme">; title: string; hint: string; icon: IconName }[] = [
  { id: "home", title: "Home", hint: "Your system at a glance", icon: "house" },
  { id: "appearance", title: "Themes & Appearance", hint: "Theme, fonts, notifications and windows", icon: "palette" },
  { id: "devices", title: "Devices", hint: "Sound, microphone and camera, keyboard and mouse, display and Bluetooth", icon: "laptop" },
  { id: "shortcuts", title: "Keyboard shortcuts", hint: "Every key combination and what it does", icon: "list" },
  { id: "recording", title: "Recording & Streaming", hint: "Screen recording, scenes, save folder and live streaming (OBS)", icon: "video" },
  { id: "network", title: "Network & Connections", hint: "Wired, Wi-Fi and VPN", icon: "wifi" },
  { id: "providers", title: "Providers", hint: "Usage of every provider, and the API keys for OpenCode, Groq and Gemini", icon: "cloud" },
  { id: "access", title: "Desktop access", hint: "Which agents may read the screen's controls and press them", icon: "shield-check" },
  { id: "system", title: "System", hint: "Updates, builds, health and system versions", icon: "hard-drive" },
];

/** Pages under a parent in the sidebar (they slide open when the parent is selected) and reached from its page's cards:
 *  Themes & Appearance → Theme, Wallpaper; Devices → Sound, Mic & Camera, Keyboard & Mouse, Display, Bluetooth. */
export const SUBPAGES: Partial<Record<PageId, { title: string; icon: IconName; parent: PageId }>> = {
  theme: { title: "Theme", icon: "palette", parent: "appearance" },
  wallpaper: { title: "Wallpaper", icon: "image", parent: "appearance" },
  sound: { title: "Sound", icon: "volume-2", parent: "devices" },
  inputs: { title: "Mic & Camera", icon: "mic", parent: "devices" },
  keyboard: { title: "Keyboard & Mouse", icon: "keyboard", parent: "devices" },
  display: { title: "Display", icon: "monitor", parent: "devices" },
  bluetooth: { title: "Bluetooth", icon: "bluetooth", parent: "devices" },
  claude: { title: "Claude", icon: "bot", parent: "providers" },
  openai: { title: "OpenAI", icon: "sparkles", parent: "providers" },
  supabase: { title: "Supabase", icon: "database", parent: "providers" },
  opencode: { title: "OpenCode", icon: "terminal", parent: "providers" },
};

/** Page ids from before the 2026-12-12 split (the bar's volume click opens `audio`). */
export const PAGE_ALIASES: Record<string, PageId> = { audio: "sound", usage: "providers" };

/** What the Home search looks through: every setting, with the words people might type. */
export const SETTINGS_INDEX: { label: string; page: PageId; words: string }[] = [
  { label: "Theme", page: "theme", words: "colour color palette dark light mono nord dracula claude" },
  { label: "Theme colours", page: "theme", words: "edit colour color palette background text accent border custom" },
  { label: "Wallpaper", page: "wallpaper", words: "background splash animated image desktop login" },
  { label: "Font", page: "appearance", words: "typeface inter" },
  { label: "Text size", page: "appearance", words: "scale zoom bigger smaller" },
  { label: "Desktop access", page: "access", words: "agents permissions privacy claude codex gemini opencode read act controls screen" },
  { label: "Do not disturb", page: "appearance", words: "notifications mako quiet mute" },
  { label: "Window animations", page: "appearance", words: "motion hyprland effects" },
  { label: "Output volume", page: "sound", words: "audio sound speakers loudness mute" },
  { label: "Output device", page: "sound", words: "audio speakers headphones hdmi sink" },
  { label: "App volume", page: "sound", words: "audio streams per application" },
  { label: "Microphone", page: "inputs", words: "mic input source audio record voice" },
  { label: "Microphone level", page: "inputs", words: "mic meter test hear loud quiet" },
  { label: "Mute microphone", page: "inputs", words: "mic silence privacy" },
  { label: "Camera", page: "inputs", words: "webcam video v4l2 preview default obs" },
  { label: "Apps using the mic or camera", page: "inputs", words: "privacy recording in use who" },
  { label: "Keyboard layout", page: "keyboard", words: "language us qwerty" },
  { label: "Key repeat", page: "keyboard", words: "keyboard rate delay" },
  { label: "Pointer speed", page: "keyboard", words: "mouse sensitivity" },
  { label: "Natural scrolling", page: "keyboard", words: "mouse touchpad scroll direction" },
  { label: "Resolution", page: "display", words: "monitor screen size 1080p 4k refresh rate hz 144 165 fps" },
  { label: "Scale", page: "display", words: "display zoom bigger smaller dpi monitor" },
  { label: "Night light", page: "display", words: "warm blue light evening eyes colour temperature hyprsunset" },
  { label: "Keyboard shortcuts", page: "shortcuts", words: "keys binds hotkeys super keybindings combination" },
  { label: "Record the screen", page: "recording", words: "screen recording obs capture video pause stop" },
  { label: "Recording save folder", page: "recording", words: "videos mp4 mkv format quality fps resolution" },
  { label: "Live streaming", page: "recording", words: "stream twitch youtube rtmp key go live obs scene" },
  { label: "Bluetooth", page: "bluetooth", words: "wireless power adapter" },
  { label: "Scan for Bluetooth devices", page: "bluetooth", words: "pair connect headphones speaker" },
  { label: "USB devices", page: "bluetooth", words: "plugged peripherals" },
  { label: "Wi-Fi", page: "network", words: "wireless internet connect" },
  { label: "Wired connection", page: "network", words: "ethernet ip address dns gateway" },
  { label: "Known networks", page: "network", words: "saved forget wifi" },
  { label: "VPN", page: "network", words: "tunnel wireguard" },
  { label: "Database transfer", page: "supabase", words: "supabase egress data transfer quota free plan limit" },
  { label: "Claude usage", page: "claude", words: "anthropic plan limit 5-hour weekly quota account cli desktop" },
  { label: "OpenAI account", page: "openai", words: "openai chatgpt account api key" },
  { label: "OpenCode", page: "opencode", words: "coding terminal harness providers keys" },
  { label: "Groq key", page: "opencode", words: "groq api key provider free model" },
  { label: "Gemini key", page: "opencode", words: "gemini google api key provider free model" },
  { label: "API keys", page: "opencode", words: "provider key groq gemini opencode api token add replace remove test" },
  { label: "Updates", page: "system", words: "upgrade nixos version new update available" },
  { label: "Build status", page: "system", words: "build sysbuild rebuild progress queue" },
  { label: "Roll back", page: "system", words: "rollback generation previous version undo" },
  { label: "Downloads at once", page: "system", words: "parallel downloads connections slow wifi" },
  { label: "Upgrade notifications", page: "system", words: "notify notification upgrade" },
];
