//! Settings: live OS settings for this desktop. Every command runs a system tool and returns JSON (or an error
//! string the UI shows as a toast); the React side never shells out. See ~/system/docs/settings-app.md.
mod access;
mod accounts;
/// Tests that change the process's environment (HOME and friends) hold this, so they never run at once.
#[cfg(test)]
pub static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
mod appearance;
mod audio;
mod bluetooth;
mod display;
mod exec;
mod inputs;
mod opencode;
mod network;
mod providers;
mod recording;
mod shortcuts;
mod system;
mod usage;

use serde_json::{json, Value};
use std::io::{Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::sync::OnceLock;
use tauri::{Emitter, Manager};

// ---- open on a page: `settings --page bluetooth` ----
// The first instance listens on $XDG_RUNTIME_DIR/settings.sock; a later `settings --page X` hands X to it
// (the open window switches page and comes forward) and exits. Used by the bar's Bluetooth / network icons.

/// The page asked for on the command line (read once by the front end).
static START_PAGE: OnceLock<String> = OnceLock::new();

fn socket_path() -> std::path::PathBuf {
    let dir = std::env::var("XDG_RUNTIME_DIR").unwrap_or_else(|_| "/tmp".into());
    std::path::Path::new(&dir).join("settings.sock")
}

#[tauri::command]
fn start_page() -> Option<String> {
    START_PAGE.get().cloned()
}

/// Old page ids that still work: `audio` became `sound` (2026-12-12; the bar's volume click uses it).
fn page_alias(page: &str) -> String {
    match page {
        "audio" => "sound".into(),
        p => p.into(),
    }
}

/// Accept page requests from later launches: switch the front end to the page and raise the window.
fn listen_for_pages(app: tauri::AppHandle) {
    let path = socket_path();
    let _ = std::fs::remove_file(&path); // a stale socket from a crashed run
    let Ok(listener) = UnixListener::bind(&path) else { return };
    std::thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            let mut page = String::new();
            let _ = (&conn).take(64).read_to_string(&mut page);
            let page = page_alias(page.trim());
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            if !page.is_empty() {
                let _ = app.emit("goto", page);
            }
        }
    });
}


type R<T> = Result<T, String>;

// `async` commands run off the main thread, so a slow tool (scan, connect, ui-build) never freezes the window.
#[tauri::command]
async fn system_theme() -> String {
    appearance::current_theme()
}
#[tauri::command]
async fn wallpaper_set(id: String) -> R<()> {
    appearance::set_wallpaper(&id)
}
#[tauri::command]
async fn appearance_get() -> Value {
    appearance::get()
}
#[tauri::command]
async fn theme_set(name: String) -> R<()> {
    appearance::set_theme(&name)
}
#[tauri::command]
async fn theme_colors_get() -> Value {
    appearance::theme_colors()
}
#[tauri::command]
async fn theme_palettes_get() -> Value {
    appearance::theme_palettes()
}
#[tauri::command]
async fn theme_overrides_get() -> Value {
    appearance::theme_overrides()
}
#[tauri::command]
async fn theme_color_set(id: String, value: String) -> R<()> {
    appearance::set_theme_color(&id, &value)
}
#[tauri::command]
async fn theme_color_reset(id: Option<String>) -> R<()> {
    appearance::reset_theme_color(id.as_deref())
}
#[tauri::command]
async fn font_set(name: String) -> R<()> {
    appearance::set_font(&name)
}
#[tauri::command]
async fn text_size_set(size: i64) -> R<()> {
    appearance::set_text_size(size)
}
#[tauri::command]
async fn access_get() -> Value {
    access::get()
}
#[tauri::command]
async fn access_set(group: String, id: String, key: String, on: bool) -> R<Value> {
    access::set(&group, &id, &key, on)
}
#[tauri::command]
async fn dnd_set(on: bool) -> R<()> {
    appearance::set_dnd(on)
}
#[tauri::command]
async fn hypr_set(key: String, value: Value) -> R<()> {
    appearance::set_hypr(&key, value)
}

#[tauri::command]
async fn recording_get() -> R<Value> {
    recording::get()
}
#[tauri::command]
async fn recording_act(name: String, args: Value) -> R<()> {
    recording::act(&name, &args)
}
#[tauri::command]
async fn recording_record(what: String) -> R<Value> {
    recording::record(&what)
}
#[tauri::command]
async fn recording_launch() -> R<Value> {
    recording::launch()
}
#[tauri::command]
async fn recording_show() -> R<Value> {
    recording::show()
}
#[tauri::command]
async fn shortcuts_get() -> R<Value> {
    shortcuts::get()
}
#[tauri::command]
async fn display_get() -> R<Value> {
    display::get()
}
#[tauri::command]
async fn display_apply(output: String, mode: String, scale: f64) -> R<()> {
    display::apply(&output, &mode, scale)
}
#[tauri::command]
async fn display_keep() -> R<()> {
    display::keep()
}
#[tauri::command]
async fn display_revert() -> R<Value> {
    display::revert()
}
#[tauri::command]
async fn display_revert_now() -> R<()> {
    display::revert_now()
}
#[tauri::command]
async fn night_set(on: bool, temp: i64) -> R<()> {
    display::night_set(on, temp)
}
#[tauri::command]
async fn nightlight_restore() -> R<()> {
    display::night_restore()
}

#[tauri::command]
async fn audio_get() -> R<Value> {
    audio::get()
}
#[tauri::command]
async fn audio_volume(id: u32, percent: u32) -> R<()> {
    audio::set_volume(id, percent)
}
#[tauri::command]
async fn audio_mute(id: u32, muted: bool) -> R<()> {
    audio::set_mute(id, muted)
}
#[tauri::command]
async fn audio_default(id: u32) -> R<()> {
    audio::set_default(id)
}

#[tauri::command]
async fn inputs_get() -> R<Value> {
    inputs::get()
}
#[tauri::command]
async fn mic_levels(ids: Vec<u32>) -> Value {
    inputs::levels(&ids)
}
#[tauri::command]
async fn mic_meter(ids: Vec<u32>) -> Value {
    inputs::meter(&ids)
}
#[tauri::command]
async fn mic_test(id: u32, seconds: u32) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || inputs::test(id, seconds)).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn mic_test_play() -> R<()> {
    inputs::play_test()
}
#[tauri::command]
async fn camera_frame(device: String) -> R<Value> {
    inputs::frame(&device)
}
#[tauri::command]
async fn camera_default(id: String) -> R<()> {
    inputs::set_default_camera(&id)
}
#[tauri::command]
async fn capture_stop() {
    inputs::stop()
}

#[tauri::command]
async fn bt_get() -> R<Value> {
    bluetooth::get()
}
#[tauri::command]
async fn bt_power(on: bool) -> R<()> {
    bluetooth::power(on)
}
#[tauri::command]
async fn bt_scan() -> R<()> {
    bluetooth::scan(30)
}
#[tauri::command]
async fn bt_connect(mac: String) -> R<()> {
    bluetooth::connect(&mac)
}
#[tauri::command]
async fn bt_disconnect(mac: String) -> R<()> {
    bluetooth::disconnect(&mac)
}
#[tauri::command]
async fn bt_pair(mac: String) -> R<()> {
    bluetooth::pair(&mac)
}
#[tauri::command]
async fn bt_forget(mac: String) -> R<()> {
    bluetooth::forget(&mac)
}

#[tauri::command]
async fn net_get() -> R<Value> {
    network::get()
}
#[tauri::command]
async fn wifi_power(on: bool) -> R<()> {
    network::wifi_power(on)
}
#[tauri::command]
async fn wifi_scan() -> R<()> {
    network::wifi_scan()
}
#[tauri::command]
async fn wifi_connect(ssid: String, password: Option<String>) -> R<()> {
    network::wifi_connect(&ssid, password.as_deref())
}
#[tauri::command]
async fn wifi_forget(name: String) -> R<()> {
    network::wifi_forget(&name)
}
#[tauri::command]
async fn connection_set(name: String, up: bool) -> R<()> {
    network::connection_set(&name, up)
}

/// One cheap read of every page's headline state, for the Home cards.
/// System page: the build service's state, the version check, recent jobs, generations (system.rs).
#[tauri::command]
async fn system_get() -> Result<Value, String> {
    system::get()
}

/// System page actions (upgrade, rollback, bump, build, restart apps, check, settings), only through `sysbuild`.
#[tauri::command]
async fn system_do(action: String, arg: Option<String>) -> Result<String, String> {
    system::act(&action, arg)
}

/// Usage page: Supabase transfer and Claude plan limits, from local files (usage.rs).
#[tauri::command]
async fn usage_get() -> Value {
    usage::get()
}

/// Open Supabase's own usage page (the numbers it bills) in the browser.
#[tauri::command]
async fn usage_open_supabase() -> Result<(), String> {
    usage::open_supabase()
}

/// The Providers page: which providers have a key (never the key itself).
#[tauri::command]
async fn providers_get() -> Value {
    providers::get()
}

/// Save a provider's key, or remove it (`key` empty).
#[tauri::command]
async fn provider_set(id: String, key: String) -> Result<(), String> {
    if key.trim().is_empty() {
        providers::remove(&id)
    } else {
        providers::set(&id, &key)
    }
}

/// OpenCode: installed or not, and its saved logins.
#[tauri::command]
async fn opencode_status() -> Value {
    opencode::status()
}

/// Log out of one saved OpenCode login.
#[tauri::command]
async fn opencode_logout(target: String, credential: String) -> Result<(), String> {
    opencode::logout(&target, &credential)
}

/// Open OpenCode's sign-in in a terminal.
#[tauri::command]
async fn opencode_login() -> Result<(), String> {
    opencode::login()
}

/// Add a Claude sign-in: its folders and accounts.toml entry, then the desktop app and a terminal sign-in to it.
#[tauri::command]
async fn claude_account_add(name: String) -> Result<Value, String> {
    accounts::add(&name)
}

/// Test a provider's saved key with one call to its model list.
#[tauri::command]
async fn provider_test(id: String) -> Result<Value, String> {
    providers::test(&id)
}

#[tauri::command]
async fn summary() -> Value {
    let a = appearance::get();
    let audio = audio::get().ok();
    let sink = audio.as_ref().and_then(|v| v["sinks"].as_array()?.iter().find(|s| s["default"] == true).cloned());
    let bt = bluetooth::get().ok();
    let net = network::get().ok();
    let inputs = inputs::get().ok();
    let mic = inputs.as_ref().and_then(|v| v["mics"].as_array()?.iter().find(|s| s["default"] == true).cloned());
    let mut capturing: Vec<String> = vec![];
    for u in inputs.as_ref().and_then(|v| v["users"].as_array().cloned()).unwrap_or_default() {
        let app = u["app"].as_str().unwrap_or("").to_string();
        if !capturing.contains(&app) {
            capturing.push(app);
        }
    }
    json!({
        "theme": a["theme"], "font": a["font"], "dnd": a["dnd"],
        "volume": sink.as_ref().map(|s| s["volume"].clone()), "muted": sink.as_ref().map(|s| s["muted"].clone()),
        "output": sink.as_ref().map(|s| s["name"].clone()),
        "mic": mic.as_ref().map(|m| json!({ "name": m["name"], "muted": m["muted"] })),
        "cameras": inputs.as_ref().and_then(|v| v["cameras"].as_array().map(|c| c.len())).unwrap_or(0),
        "capturing": capturing,
        "keyboard": json!({ "layout": a["hypr"]["input.kb_layout"].as_str().unwrap_or("us"), "repeat": a["hypr"]["input.repeat_rate"].as_f64().unwrap_or(25.0) }),
        "bt": bt.as_ref().map(|b| json!({
            "powered": b["powered"],
            "connected": b["devices"].as_array().map(|d| d.iter().filter(|x| x["connected"] == true).count()).unwrap_or(0),
        })),
        "net": net.as_ref().map(|n| json!({
            "wifi_enabled": n["wifi_enabled"],
            "wifi": n["networks"].as_array().and_then(|l| l.iter().find(|x| x["active"] == true).cloned()),
            "wired": n["devices"].as_array().and_then(|l| l.iter().find(|x| x["type"] == "ethernet" && x["state"] == "connected").cloned()),
        })),
    })
}

// ---- refs: look a `kind:id` up and open it (the `ref` command, ~/system/bin/ref) ----

fn ref_ok(r: &str) -> R<()> {
    let ok = r.split_once(':').is_some_and(|(k, id)| !k.is_empty() && !id.is_empty() && k.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'));
    if ok { Ok(()) } else { Err(format!("not a ref: {r}")) }
}

fn ref_bin() -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".local/bin/ref")
}

/// `ref show kind:id`: the record as JSON (null when there is none), for the page's RefProvider.
#[tauri::command]
async fn ref_show(r: String) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        ref_ok(&r)?;
        let out = std::process::Command::new(ref_bin()).args(["show", "--json", &r]).output().map_err(|e| format!("ref: {e}"))?;
        Ok(serde_json::from_slice(&out.stdout).unwrap_or(Value::Null))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// `ref open kind:id`: bring it up in the app it lives in.
#[tauri::command]
async fn ref_open(r: String) -> R<()> {
    ref_ok(&r)?;
    std::process::Command::new(ref_bin()).args(["open", &r]).spawn().map(|_| ()).map_err(|e| format!("ref: {e}"))
}

// ---- the outside door: `settings --invoke COMMAND [JSON]` ----
// Runs one of the window's commands without the window (the same functions `invoke` reaches), prints
// {"ok": result} or {"error": "..."} as JSON. This is how agentd runs the map's Settings tools (help.ts `api`),
// after its gate: docs/local-agent.md → Outside doors. Arguments are the command's own, by name, as JSON.
macro_rules! arg {
    ($a:expr, $k:literal) => {
        serde_json::from_value($a.get($k).cloned().unwrap_or(Value::Null)).map_err(|e| format!("argument {}: {e}", $k))?
    };
}

fn to<T: serde::Serialize>(x: T) -> R<Value> {
    serde_json::to_value(x).map_err(|e| e.to_string())
}

fn invoke_cli(cmd: &str, a: &Value) -> R<Value> {
    use tauri::async_runtime::block_on;
    match cmd {
        "system_theme" => to(block_on(system_theme())),
        "ref_show" => to(block_on(ref_show(arg!(a, "r")))?),
        "ref_open" => to(block_on(ref_open(arg!(a, "r")))?),
        "appearance_get" => to(block_on(appearance_get())),
        "theme_set" => to(block_on(theme_set(arg!(a, "name")))?),
        "wallpaper_set" => to(block_on(wallpaper_set(arg!(a, "id")))?),
        "theme_colors_get" => to(block_on(theme_colors_get())),
        "theme_palettes_get" => to(block_on(theme_palettes_get())),
        "theme_overrides_get" => to(block_on(theme_overrides_get())),
        "theme_color_set" => to(block_on(theme_color_set(arg!(a, "id"), arg!(a, "value")))?),
        "theme_color_reset" => to(block_on(theme_color_reset(arg!(a, "id")))?),
        "font_set" => to(block_on(font_set(arg!(a, "name")))?),
        "text_size_set" => to(block_on(text_size_set(arg!(a, "size")))?),
        "dnd_set" => to(block_on(dnd_set(arg!(a, "on")))?),
        "access_get" => to(block_on(access_get())),
        "access_set" => to(block_on(access_set(arg!(a, "group"), arg!(a, "id"), arg!(a, "key"), arg!(a, "on")))?),
        "hypr_set" => to(block_on(hypr_set(arg!(a, "key"), arg!(a, "value")))?),
        "recording_get" => to(block_on(recording_get())?),
        "recording_act" => to(block_on(recording_act(arg!(a, "name"), arg!(a, "args")))?),
        "recording_record" => to(block_on(recording_record(arg!(a, "what")))?),
        "recording_launch" => to(block_on(recording_launch())?),
        "recording_show" => to(block_on(recording_show())?),
        "shortcuts_get" => to(block_on(shortcuts_get())?),
        "display_get" => to(block_on(display_get())?),
        "display_apply" => to(block_on(display_apply(arg!(a, "output"), arg!(a, "mode"), arg!(a, "scale")))?),
        "display_keep" => to(block_on(display_keep())?),
        "display_revert" => to(block_on(display_revert())?),
        "display_revert_now" => to(block_on(display_revert_now())?),
        "night_set" => to(block_on(night_set(arg!(a, "on"), arg!(a, "temp")))?),
        "nightlight_restore" => to(block_on(nightlight_restore())?),
        "audio_get" => to(block_on(audio_get())?),
        "audio_volume" => to(block_on(audio_volume(arg!(a, "id"), arg!(a, "percent")))?),
        "audio_mute" => to(block_on(audio_mute(arg!(a, "id"), arg!(a, "muted")))?),
        "audio_default" => to(block_on(audio_default(arg!(a, "id")))?),
        "inputs_get" => to(block_on(inputs_get())?),
        "mic_levels" => {
            // the window passes the mics it shows; from outside, default to every mic
            let ids: Option<Vec<u32>> = arg!(a, "ids");
            let ids = match ids {
                Some(i) => i,
                None => inputs::get()?["mics"].as_array().map(|m| m.iter().filter_map(|x| x["id"].as_u64().map(|n| n as u32)).collect()).unwrap_or_default(),
            };
            to(block_on(mic_levels(ids)))
        }
        "mic_meter" => to(block_on(mic_meter(arg!(a, "ids")))),
        "mic_test" => {
            // from outside: the default mic, 5 s, unless named
            let id: Option<u32> = arg!(a, "id");
            let id = match id {
                Some(i) => i,
                None => inputs::get()?["mics"].as_array().and_then(|m| m.iter().find(|x| x["default"] == true)).and_then(|x| x["id"].as_u64()).map(|n| n as u32).ok_or("no default microphone")?,
            };
            let seconds: Option<u32> = arg!(a, "seconds");
            to(block_on(mic_test(id, seconds.unwrap_or(5)))?)
        }
        "mic_test_play" => to(block_on(mic_test_play())?),
        "camera_frame" => to(block_on(camera_frame(arg!(a, "device")))?),
        "camera_default" => to(block_on(camera_default(arg!(a, "id")))?),
        "capture_stop" => to(block_on(capture_stop())),
        "bt_get" => to(block_on(bt_get())?),
        "bt_power" => to(block_on(bt_power(arg!(a, "on")))?),
        "bt_scan" => to(block_on(bt_scan())?),
        "bt_connect" => to(block_on(bt_connect(arg!(a, "mac")))?),
        "bt_disconnect" => to(block_on(bt_disconnect(arg!(a, "mac")))?),
        "bt_pair" => to(block_on(bt_pair(arg!(a, "mac")))?),
        "bt_forget" => to(block_on(bt_forget(arg!(a, "mac")))?),
        "net_get" => to(block_on(net_get())?),
        "wifi_power" => to(block_on(wifi_power(arg!(a, "on")))?),
        "wifi_scan" => to(block_on(wifi_scan())?),
        "wifi_connect" => to(block_on(wifi_connect(arg!(a, "ssid"), arg!(a, "password")))?),
        "wifi_forget" => to(block_on(wifi_forget(arg!(a, "name")))?),
        "connection_set" => to(block_on(connection_set(arg!(a, "name"), arg!(a, "up")))?),
        "summary" => to(block_on(summary())),
        "system_get" => to(block_on(system_get())?),
        "system_do" => to(block_on(system_do(arg!(a, "action"), arg!(a, "arg")))?),
        "usage_get" => to(block_on(usage_get())),
        "usage_open_supabase" => to(block_on(usage_open_supabase())?),
        "providers_get" => to(block_on(providers_get())),
        "provider_set" => to(block_on(provider_set(arg!(a, "id"), arg!(a, "key")))?),
        "provider_test" => to(block_on(provider_test(arg!(a, "id")))?),
        "claude_account_add" => to(block_on(claude_account_add(arg!(a, "name")))?),
        "opencode_status" => to(block_on(opencode_status())),
        "opencode_logout" => to(block_on(opencode_logout(arg!(a, "target"), arg!(a, "credential")))?),
        "opencode_login" => to(block_on(opencode_login())?),
        _ => Err(format!("no command {cmd:?} (the window's commands: lib.rs invoke_handler)")),
    }
}

/// `settings --serve`: the long-running outside door for a window host (glasshost). One JSON request per stdin line,
/// `{"id", "cmd", "args"}`; one JSON reply per stdout line, `{"id", "ok"}` or `{"id", "error"}`. Requests run on their own
/// threads (a slow Wi-Fi scan must not hold up the 100 ms camera poll); state such as the camera and mic meters lives in
/// this one process, which is why the window cannot start a new `--invoke` per call.
fn serve() {
    use std::io::BufRead;
    use std::sync::{Arc, Mutex};
    let out = Arc::new(Mutex::new(std::io::stdout()));
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let out = Arc::clone(&out);
        std::thread::spawn(move || {
            let req: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
            let id = req["id"].clone();
            let cmd = req["cmd"].as_str().unwrap_or("").to_string();
            let args = req.get("args").cloned().unwrap_or_else(|| json!({}));
            let reply = match invoke_cli(&cmd, &args) {
                Ok(v) => json!({ "id": id, "ok": v }),
                Err(e) => json!({ "id": id, "error": e }),
            };
            if let Ok(mut o) = out.lock() {
                let _ = writeln!(o, "{reply}");
                let _ = o.flush();
            }
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {

    // `settings --dump appearance|sound|inputs|bluetooth|network|usage` prints a page's data and exits (debugging aid).
    let args: Vec<String> = std::env::args().collect();
    if let [_, flag] = args.as_slice() {
        if flag == "--serve" {
            serve();
            return;
        }
    }
    if let [_, flag, cmd, rest @ ..] = args.as_slice() {
        if flag == "--invoke" {
            // who may read and act on the desktop is the owner's, in the window only: never through the outside door
            if cmd == "access_set" {
                println!("{}", json!({ "error": "Desktop access changes only in the Settings window (Settings → Desktop access)" }));
                std::process::exit(1);
            }
            let a: Value = match rest {
                [] => json!({}),
                [j] => serde_json::from_str(j).unwrap_or_else(|e| { println!("{}", json!({ "error": format!("arguments are one JSON object: {e}") })); std::process::exit(2) }),
                _ => { println!("{}", json!({ "error": "usage: settings --invoke COMMAND [JSON]" })); std::process::exit(2) }
            };
            match invoke_cli(cmd, &a) {
                Ok(v) => println!("{}", json!({ "ok": v })),
                Err(e) => { println!("{}", json!({ "error": e })); std::process::exit(1) }
            }
            return;
        }
    }
    if let [_, flag, what, val] = args.as_slice() {
        if flag == "--do" {
            // `settings --do wifi_power true`: run one action (debugging aid)
            let on = val == "true";
            let n: u32 = val.parse().unwrap_or(0);
            let r = match what.as_str() {
                "wifi_power" => network::wifi_power(on),
                "bt_power" => bluetooth::power(on),
                "bt_scan" => bluetooth::scan(n.max(5)), // `settings --do bt_scan 30`
                "audio_volume_default" => audio::get().and_then(|a| {
                    let id = a["sinks"].as_array().and_then(|s| s.iter().find(|x| x["default"] == true)).and_then(|x| x["id"].as_u64()).ok_or("no default sink")?;
                    audio::set_volume(id as u32, n)
                }),
                "dnd" => appearance::set_dnd(on),
                _ => Err(format!("unknown action {what}")),
            };
            println!("{r:?}");
            return;
        }
    }
    if let [_, flag, key, val] = args.as_slice() {
        if flag == "--hypr" {
            // `settings --hypr input.repeat_rate 25`: set one Hyprland override (debugging aid)
            let v: Value = serde_json::from_str(val).unwrap_or(Value::String(val.clone()));
            println!("{:?}", appearance::set_hypr(key, v));
            return;
        }
    }
    if let [_, flag, what] = args.as_slice() {
        if flag == "--dump" {
            let v = match what.as_str() {
                "appearance" => Ok(appearance::get()),
                "audio" | "sound" => audio::get(),
                "inputs" => inputs::get(),
                "bluetooth" => bluetooth::get(),
                "network" => network::get(),
                "display" => display::get(),
                "recording" => recording::get(),
                "shortcuts" => shortcuts::get(),
                "usage" => Ok(usage::get()),
                _ => Err(format!("unknown page {what}")),
            };
            println!("{}", serde_json::to_string_pretty(&v.unwrap_or_else(|e| json!({ "error": e }))).unwrap());
            return;
        }
    }
    // One Settings window: any launch (`settings`, or `settings --page <id>`) first hands over to a running
    // instance (it raises its window and switches page) and exits; only if none answers does it start.
    {
        let args: Vec<String> = std::env::args().collect();
        let page = match args.as_slice() {
            [_, flag, page] if flag == "--page" => page.clone(),
            _ => String::new(),
        };
        if let Ok(mut s) = UnixStream::connect(socket_path()) {
            let _ = s.write_all(page.as_bytes());
            return;
        }
        if !page.is_empty() {
            let _ = START_PAGE.set(page_alias(&page));
        }
    }
    tauri::Builder::default()
        .setup(|app| {
            listen_for_pages(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_page,
            system_theme, appearance_get, wallpaper_set, theme_set, theme_colors_get, theme_palettes_get, theme_overrides_get, theme_color_set, theme_color_reset, font_set, text_size_set, dnd_set, access_get, access_set, hypr_set,
            recording_get, recording_act, recording_record, recording_launch, recording_show,
            shortcuts_get, display_get, display_apply, display_keep, display_revert, display_revert_now, night_set, nightlight_restore,
            audio_get, audio_volume, audio_mute, audio_default,
            inputs_get, mic_levels, mic_meter, mic_test, mic_test_play, camera_frame, camera_default, capture_stop,
            bt_get, bt_power, bt_scan, bt_connect, bt_disconnect, bt_pair, bt_forget,
            net_get, wifi_power, wifi_scan, wifi_connect, wifi_forget, connection_set,
            summary, system_get, system_do,
            usage_get, usage_open_supabase,
            providers_get, provider_set, provider_test, claude_account_add,
            opencode_status, opencode_logout, opencode_login,
            ref_show, ref_open,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the settings app");
}
