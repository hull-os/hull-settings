// The Settings app's map: its views and the actions an agent can take, compiled by `ui-map-app` (from @chris/ui)
// into share/ui-map/settings.json and merged into the system map (~/system/docs/system-map.md → App maps).
// Plain literals only: the compiler reads this file, it never runs it. Tools name the Tauri command they call.
import { defineHelp, defineTool } from "@chris/ui/help";

// ---- views (one per page; App.tsx puts `data-help` on the page area)

export const homeHelp = defineHelp({
  id: "home",
  kind: "view",
  title: "Home",
  description: "Your system at a glance (theme, sound, Bluetooth, network) and a search over every setting.",
  howTo: ["Type in the search box to find a setting, then pick it to go to its page"],
});

export const devicesHelp = defineHelp({
  id: "devices",
  kind: "view",
  title: "Devices",
  description: "Sound, microphone and camera, keyboard and mouse, display and Bluetooth: each opens its own page.",
  actions: [],
});

export const appearanceHelp = defineHelp({
  id: "appearance",
  kind: "view",
  title: "Themes & Appearance",
  description: "The system-wide theme and wallpaper (each opens its own page), font, text size, notifications and window animations.",
  actions: ["setDoNotDisturb"],
});

export const accessHelp = defineHelp({
  id: "access",
  kind: "view",
  title: "Desktop access",
  description: "Which agents (the local agent, Claude Code, Codex, Gemini CLI, OpenCode, anything else) may read the open apps' live controls and press the declared ones, and which apps share their controls and field text. Saved in ~/.config/hull/desktop-access.json; every change is logged. Only the owner changes it: no tool here, on purpose.",
  howTo: ["Turn on Read for an agent to let it see the controls on screen; Act to let it press them (apply and pay still ask you)", "Turn on Controls for an app to share it; Field text shares what is typed in its fields (never passwords or keys)"],
  actions: [],
});

export const themeHelp = defineHelp({
  id: "theme",
  kind: "view",
  title: "Theme",
  description: "Themes & Appearance → Theme: every theme as a palette card (its surfaces, lines, text, accent, status and terminal colours; desktop and apps change together), then every colour of the active theme, labelled, to edit; edits are kept per theme.",
  howTo: ["Click a theme's card to switch to it", "Click a colour of the active theme, then type a hex or pick one; Reset goes back to the theme"],
  actions: ["setTheme"],
});

export const wallpaperHelp = defineHelp({
  id: "wallpaper",
  kind: "view",
  title: "Wallpaper",
  description: "Themes & Appearance → Wallpaper: every animated splash of the component library, live in the theme's colours; pick one for the desktop and the login screens, or none.",
  howTo: ["Click a splash to make it the wallpaper"],
  actions: ["setWallpaper"],
});

export const soundHelp = defineHelp({
  id: "sound",
  kind: "view",
  title: "Sound",
  description: "Speakers and headphones: which one plays, its volume and mute, and each app's volume.",
  actions: ["setVolume", "setMute", "setDefaultOutput"],
});

export const inputsHelp = defineHelp({
  id: "inputs",
  kind: "view",
  title: "Mic & Camera",
  description: "Microphones and cameras: which one is used, a live level meter per mic, a 10-second level graph that marks a dead link (pure silence), a 5-second test that shows what whisper heard, a camera preview, and which apps are using them now.",
  actions: ["readMicLevels", "readMicMeter", "testMic", "playMicTest", "readCameraFrame", "setDefaultCamera"],
});

export const keyboardHelp = defineHelp({
  id: "keyboard",
  kind: "view",
  title: "Keyboard & Mouse",
  description: "Keyboard layout, key repeat, pointer speed, scrolling direction and touchpad.",
});

export const displayHelp = defineHelp({
  id: "display",
  kind: "view",
  title: "Display",
  description: "Each monitor's resolution, refresh rate and scale (kept only when confirmed, else it goes back after 15 seconds) and night light.",
});

export const recordingHelp = defineHelp({
  id: "recording",
  kind: "view",
  title: "Recording & Streaming",
  description: "Start, pause and stop screen recording (the top bar's record button), switch scenes, show or hide sources, set the save folder, format, quality, video size and frame rate, and set up and start live streaming. Runs on OBS in the background.",
});

export const shortcutsHelp = defineHelp({
  id: "shortcuts",
  kind: "view",
  title: "Keyboard shortcuts",
  description: "Every key combination of the desktop and what it does, searchable. Read only.",
});

export const bluetoothHelp = defineHelp({
  id: "bluetooth",
  kind: "view",
  title: "Bluetooth & Devices",
  description: "Turn Bluetooth on or off, find and pair devices, connect or forget them, and see USB devices.",
  howTo: ["Put the device in pairing mode", "Press Scan", "Press Pair beside it when it appears"],
  actions: ["readBluetooth", "setBluetoothPower", "scanBluetooth", "pairBluetoothDevice", "connectBluetoothDevice", "disconnectBluetoothDevice", "forgetBluetoothDevice"],
});

export const networkHelp = defineHelp({
  id: "network",
  kind: "view",
  title: "Network & Connections",
  description: "Wired and Wi-Fi status with addresses, Wi-Fi networks to join, saved networks and VPN switches.",
  howTo: ["Press Scan", "Press Connect on a network", "Enter its password if it asks"],
  actions: ["readNetwork", "setWifiPower", "connectWifi", "forgetWifi", "setVpn"],
});

export const providersHelp = defineHelp({
  id: "providers",
  kind: "view",
  title: "Providers",
  description: "Every outside provider in one place: how much of each allowance is used (Claude plan limits, Supabase data transfer, the free cloud models' requests), with a card per provider that opens its own page. Keys are entered by hand only: no tool sets or reads one.",
  howTo: ["Open a provider's card for its page", "Drag a Claude account or a model into a chat, the terminal or another app: it goes as model:<surface> (claude:cli:ACCOUNT, groq:openai/gpt-oss-120b)"],
  actions: ["readUsage"],
});

export const claudeHelp = defineHelp({
  id: "claude",
  kind: "view",
  title: "Claude",
  parent: "providers",
  description: "Providers → Claude: each Claude account's 5-hour and weekly plan limits (the desktop app's history and the CLI's status line), and Add account (a desktop sign-in and a terminal sign-in for orchestration).",
  actions: ["readUsage"],
});

export const openaiHelp = defineHelp({
  id: "openai",
  kind: "view",
  title: "OpenAI",
  parent: "providers",
  description: "Providers → OpenAI: a placeholder until an OpenAI account is set up.",
});

export const supabaseHelp = defineHelp({
  id: "supabase",
  kind: "view",
  title: "Supabase",
  parent: "providers",
  description: "Providers → Supabase: database data transfer this month per app (from the apps' meters), where Supabase is set up; absent on a machine with its own local database.",
  actions: ["readUsage", "openSupabaseUsage"],
});

export const opencodeHelp = defineHelp({
  id: "opencode",
  kind: "view",
  title: "OpenCode",
  parent: "providers",
  description: "Providers → OpenCode: log in and out of OpenCode, and a card per provider under it (Groq, Gemini) with its key (entered by hand, tested with one call, never shown back) and its free-model requests today and over 24 hours.",
  howTo: ["Paste a provider's key and save: it is tested once and kept in the local agent's key file; OpenCode's terminal sessions read the same file"],
  actions: ["readUsage"],
});

// ---- tools (tier: system-map.md → Risk tiers)

export const setTheme = defineTool({
  name: "setTheme",
  description: "Switch the system-wide theme (desktop and every app).",
  tier: "do",
  api: "invoke theme_set { name }",
  surfaces: ["theme"],
});

export const setWallpaper = defineTool({
  name: "setWallpaper",
  description: "Choose the wallpaper: one of the animated splashes of the component library (themed), or none. It shows behind the desktop and on the login screen.",
  tier: "do",
  api: "invoke wallpaper_set { id }",
  surfaces: ["wallpaper"],
});

export const setDoNotDisturb = defineTool({
  name: "setDoNotDisturb",
  description: "Turn do-not-disturb on or off (notifications are held while on).",
  tier: "do",
  api: "invoke dnd_set { on }",
  surfaces: ["appearance"],
  control: true,
});

export const setVolume = defineTool({
  name: "setVolume",
  description: "Set a speaker's, microphone's or app's volume (0 to 100 %).",
  tier: "do",
  api: "invoke audio_volume { id, percent }",
  surfaces: ["sound"],
});

export const setMute = defineTool({
  name: "setMute",
  description: "Mute or unmute a speaker, microphone or app.",
  tier: "do",
  api: "invoke audio_mute { id, muted }",
  surfaces: ["sound"],
});

export const setDefaultOutput = defineTool({
  name: "setDefaultOutput",
  description: "Choose which speaker or headphones play sound (or which microphone records).",
  tier: "do",
  api: "invoke audio_default { id }",
  surfaces: ["sound"],
});

export const readMicLevels = defineTool({
  name: "readMicLevels",
  description: "Read the microphones' current input levels (the meter), to check one is working.",
  tier: "read",
  touches: ["mic"],
  api: "invoke mic_levels",
  surfaces: ["inputs"],
});

export const readMicMeter = defineTool({
  name: "readMicMeter",
  description: "Read each microphone's level and whether its link carries sound: \"zeros\" means audio arrives but is pure silence (a Bluetooth mic link that never opened), \"none\" means nothing arrives.",
  tier: "read",
  touches: ["mic"],
  api: "invoke mic_meter { ids }",
  surfaces: ["inputs"],
});

export const testMic = defineTool({
  name: "testMic",
  description: "Record a few seconds (default 5) from a microphone (default: the default mic) and return what whisper heard, the loudest level and how much was exact silence.",
  tier: "read",
  touches: ["mic"],
  api: "invoke mic_test { id?, seconds? }",
  surfaces: ["inputs"],
});

export const playMicTest = defineTool({
  name: "playMicTest",
  description: "Play the last mic test recording back through the speakers.",
  tier: "show",
  api: "invoke mic_test_play",
  surfaces: ["inputs"],
});

export const readCameraFrame = defineTool({
  name: "readCameraFrame",
  description: "Take one still frame from a camera (the live preview), to check it works and what it sees.",
  tier: "read",
  touches: ["camera"],
  api: "invoke camera_frame { device }",
  surfaces: ["inputs"],
});

export const setDefaultCamera = defineTool({
  name: "setDefaultCamera",
  description: "Choose which camera apps use by default.",
  tier: "do",
  api: "invoke camera_default { id }",
  surfaces: ["inputs"],
});

export const readBluetooth = defineTool({
  name: "readBluetooth",
  description: "Bluetooth state: adapter on/off, scanning, known devices (paired, connected, battery) and USB devices.",
  tier: "read",
  api: "invoke bt_get",
  surfaces: ["bluetooth"],
});

export const setBluetoothPower = defineTool({
  name: "setBluetoothPower",
  description: "Turn the Bluetooth adapter on or off.",
  tier: "do",
  api: "invoke bt_power { on }",
  surfaces: ["bluetooth"],
  control: true,
});

export const scanBluetooth = defineTool({
  name: "scanBluetooth",
  description: "Look for nearby Bluetooth devices for 30 seconds; found devices appear in readBluetooth.",
  tier: "do",
  api: "invoke bt_scan",
  surfaces: ["bluetooth"],
});

export const pairBluetoothDevice = defineTool({
  name: "pairBluetoothDevice",
  description: "Pair, trust and connect a device that is in pairing mode (by its address).",
  tier: "do",
  api: "invoke bt_pair { mac }",
  surfaces: ["bluetooth"],
});

export const connectBluetoothDevice = defineTool({
  name: "connectBluetoothDevice",
  description: "Connect a paired device.",
  tier: "do",
  api: "invoke bt_connect { mac }",
  surfaces: ["bluetooth"],
});

export const disconnectBluetoothDevice = defineTool({
  name: "disconnectBluetoothDevice",
  description: "Disconnect a device (it stays paired).",
  tier: "do",
  api: "invoke bt_disconnect { mac }",
  surfaces: ["bluetooth"],
});

export const forgetBluetoothDevice = defineTool({
  name: "forgetBluetoothDevice",
  description: "Forget (unpair) a device; it has to be paired again to use it.",
  tier: "do",
  api: "invoke bt_forget { mac }",
  surfaces: ["bluetooth"],
});

export const readNetwork = defineTool({
  name: "readNetwork",
  description: "Network state: wired and Wi-Fi adapters with addresses, Wi-Fi networks in range, saved networks and VPNs.",
  tier: "read",
  api: "invoke net_get",
  surfaces: ["network"],
});

export const setWifiPower = defineTool({
  name: "setWifiPower",
  description: "Turn Wi-Fi on or off (the wired connection is never touched).",
  tier: "do",
  api: "invoke wifi_power { on }",
  surfaces: ["network"],
  control: true,
});

export const connectWifi = defineTool({
  name: "connectWifi",
  description: "Join a Wi-Fi network: a saved one by name, or a new one with its password (stored by NetworkManager).",
  tier: "do",
  touches: ["secrets"],
  api: "invoke wifi_connect { ssid, password? }",
  surfaces: ["network"],
});

export const forgetWifi = defineTool({
  name: "forgetWifi",
  description: "Forget a saved Wi-Fi network and its password.",
  tier: "do",
  api: "invoke wifi_forget { name }",
  surfaces: ["network"],
});

export const setVpn = defineTool({
  name: "setVpn",
  description: "Turn a saved VPN connection on or off.",
  tier: "do",
  touches: ["network"],
  api: "invoke connection_set { name, up }",
  surfaces: ["network"],
  control: true,
});

// ---- the System page (the build service: ~/system/docs/system-service.md)

export const systemHelp = defineHelp({
  id: "system",
  kind: "view",
  title: "System",
  description: "What's newer than this machine runs, the build in progress and recent builds, the system's health, the system versions to go back to, and the build service's settings.",
  howTo: ["Press Upgrade beside a NixOS update", "Press Roll back beside a system version", "Move Downloads at once down on a weak connection"],
  actions: ["upgradeSystem", "rollbackSystem", "bumpAppLibrary", "buildSystem", "checkUpdates", "setDownloads", "setUpgradeNotifications"],
});

export const upgradeSystem = defineTool({
  name: "upgradeSystem",
  description: "Upgrade NixOS to the release the version check found: builds first, switches only if every check passes, rolls back on failure.",
  tier: "apply",
  touches: ["network"],
  api: "invoke system_do { action: upgrade } → sysbuild upgrade",
  surfaces: ["system"],
});

export const rollbackSystem = defineTool({
  name: "rollbackSystem",
  description: "Switch the whole system back to an earlier version (generation); updates then follow that version.",
  tier: "apply",
  api: "invoke system_do { action: rollback, arg: N } → sysbuild rollback N",
  surfaces: ["system"],
});

export const bumpAppLibrary = defineTool({
  name: "bumpAppLibrary",
  description: "Move one app, or every app, to the latest shared library (@chris/ui or @chris/tokens) and build it.",
  tier: "apply",
  touches: ["network"],
  api: "invoke system_do { action: bump, arg: ui|tokens:app|all } → sysbuild bump",
  surfaces: ["system"],
});

export const buildSystem = defineTool({
  name: "buildSystem",
  description: "Build and switch what is committed (an app's commits not built yet), with checks and rollback.",
  tier: "apply",
  api: "invoke system_do { action: build } → sysbuild request",
  surfaces: ["system"],
});

export const checkHealth = defineTool({
  name: "checkHealth",
  description: "Run the health checks now (disk space, the NTFS drive, failed services, drive health, the system map).",
  tier: "read",
  api: "invoke system_do { action: health } → sysbuild check",
  surfaces: ["system"],
});

export const checkUpdates = defineTool({
  name: "checkUpdates",
  description: "Check what's newer: the NixOS release, Hyprland, our apps' commits, the apps' library versions.",
  tier: "read",
  touches: ["network"],
  api: "invoke system_do { action: check } → system-updates",
  surfaces: ["system"],
});

export const setDownloads = defineTool({
  name: "setDownloads",
  description: "Set how many downloads a build runs at once (1–32).",
  tier: "do",
  api: "invoke system_do { action: downloads, arg: N } → sysbuild settings downloads N",
  surfaces: ["system"],
});

export const setUpgradeNotifications = defineTool({
  name: "setUpgradeNotifications",
  description: "Turn the weekly upgrade-available notification on or off.",
  tier: "do",
  api: "invoke system_do { action: notify-upgrades, arg: on|off } → sysbuild settings notify-upgrades",
  surfaces: ["system"],
  control: true,
});

export const readUsage = defineTool({
  name: "readUsage",
  description: "Read Supabase data transfer this month per app, each Claude account's plan limits, and each free cloud model's requests and limits (Groq, Gemini; local files only).",
  tier: "read",
  api: "invoke usage_get",
  surfaces: ["providers", "claude", "supabase", "opencode"],
});

export const openSupabaseUsage = defineTool({
  name: "openSupabaseUsage",
  description: "Open Supabase's own usage page (the numbers it bills) in the browser. Only where Supabase usage is set up on this machine; otherwise it says so.",
  tier: "show",
  api: "invoke usage_open_supabase",
  surfaces: ["supabase"],
});
