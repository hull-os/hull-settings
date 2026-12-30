//! Bluetooth through bluetoothctl, plus USB devices from sysfs.
use crate::exec::{is_mac, log_action, run, run_logged, run_quiet};
use std::process::Child;
use std::sync::Mutex;

/// The bluetoothctl that keeps a scan alive (see `scan`), so pairing can stop it.
static SCAN: Mutex<Option<Child>> = Mutex::new(None);
use serde_json::{json, Value};

fn field<'a>(info: &'a str, key: &str) -> Option<&'a str> {
    info.lines().find_map(|l| l.trim().strip_prefix(key)?.strip_prefix(':')).map(str::trim)
}

fn yes(info: &str, key: &str) -> bool {
    field(info, key) == Some("yes")
}

fn usb() -> Vec<Value> {
    let mut out = vec![];
    let Ok(dir) = std::fs::read_dir("/sys/bus/usb/devices") else { return out };
    for e in dir.flatten() {
        let p = e.path();
        let read = |f: &str| std::fs::read_to_string(p.join(f)).map(|s| s.trim().to_string()).unwrap_or_default();
        let (product, class) = (read("product"), read("bDeviceClass"));
        if product.is_empty() || class == "09" {
            continue; // hubs and root controllers are plumbing
        }
        out.push(json!({ "name": product, "vendor": read("manufacturer") }));
    }
    out.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    out
}

pub fn get() -> Result<Value, String> {
    let show = run("bluetoothctl", &["show"]).map_err(|_| "no Bluetooth adapter".to_string())?;
    let mut devices = vec![];
    for line in run_quiet("bluetoothctl", &["devices"]).lines() {
        let mut it = line.splitn(3, ' ');
        let (Some("Device"), Some(mac), Some(name)) = (it.next(), it.next(), it.next()) else { continue };
        if !is_mac(mac) {
            continue;
        }
        let info = run_quiet("bluetoothctl", &["info", mac]);
        // "Battery Percentage: 0x64 (100)"
        let battery = field(&info, "Battery Percentage")
            .and_then(|s| s.split('(').nth(1))
            .and_then(|s| s.trim_end_matches(')').parse::<u32>().ok());
        // a device that never sent a name is listed under its address ("4A-3B-…"): mostly BLE beacons
        let named = name.replace('-', ":").to_uppercase() != mac.to_uppercase();
        devices.push(json!({
            "mac": mac, "name": name, "named": named,
            "icon": field(&info, "Icon").unwrap_or(""),
            "paired": yes(&info, "Paired"), "connected": yes(&info, "Connected"), "trusted": yes(&info, "Trusted"),
            "battery": battery,
        }));
    }
    Ok(json!({
        "alias": field(&show, "Alias").unwrap_or(""),
        "powered": yes(&show, "Powered"),
        "scanning": yes(&show, "Discovering"),
        "devices": devices,
        "usb": usb(),
    }))
}

/// bluetoothctl exits 0 even when the operation failed: look for its failure text.
fn checked(args: &[&str]) -> Result<(), String> {
    let out = run_logged("bluetoothctl", args)?;
    let fail = |l: &&str| {
        (l.contains("Failed") && !l.contains("SIGNAL")) || l.contains("not available") || l.contains("No default controller")
    };
    match out.lines().find(fail) {
        Some(l) => Err(l.trim().trim_start_matches(|c: char| !c.is_alphanumeric()).to_string()),
        None => Ok(()),
    }
}

/// Stop a running scan: classic Bluetooth can't page (connect) reliably while it's searching.
fn stop_scan() {
    if let Some(mut c) = SCAN.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
    let _ = run("bluetoothctl", &["scan", "off"]);
    std::thread::sleep(std::time::Duration::from_millis(300));
}

pub fn power(on: bool) -> Result<(), String> {
    checked(&["power", if on { "on" } else { "off" }])
}

/// Start discovery for `seconds` in the background and return at once. BlueZ stops discovering when the
/// bluetoothctl that started it exits, so that process is left running for the whole scan; meanwhile the
/// page polls `get()` (its `scanning` = the adapter's Discovering) and found devices appear as they come.
pub fn scan(seconds: u32) -> Result<(), String> {
    if yes(&run_quiet("bluetoothctl", &["show"]), "Discovering") {
        return Ok(()); // already scanning
    }
    let s = seconds.clamp(5, 60).to_string();
    let child = std::process::Command::new("bluetoothctl")
        .args(["--timeout", &s, "scan", "on"])
        .env("PATH", format!("{}:/run/current-system/sw/bin", std::env::var("PATH").unwrap_or_default()))
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("bluetoothctl: {e}"))?;
    log_action("bluetoothctl", &["--timeout", &s, "scan", "on", "(background)"], true, "");
    if let Some(mut old) = SCAN.lock().unwrap().replace(child) {
        let _ = old.wait(); // finished already (we only start when not discovering)
    }
    Ok(())
}

fn mac_arg(mac: &str) -> Result<&str, String> {
    if is_mac(mac) { Ok(mac) } else { Err(format!("not a Bluetooth address: {mac}")) }
}

pub fn connect(mac: &str) -> Result<(), String> {
    stop_scan();
    checked(&["--timeout", "20", "connect", mac_arg(mac)?])
}

pub fn disconnect(mac: &str) -> Result<(), String> {
    checked(&["disconnect", mac_arg(mac)?])
}

/// Pair, trust, connect. The adapter is made pairable first, and bluetoothctl registers a NoInputNoOutput
/// agent so "just works" pairing (headphones, speakers, mice) isn't left waiting for a confirmation nobody
/// can answer. Devices that need a PIN typed in (some keyboards) aren't supported here.
pub fn pair(mac: &str) -> Result<(), String> {
    let m = mac_arg(mac)?;
    let _ = checked(&["pairable", "on"]);
    // BlueZ forgets an unpaired device soon after discovery stops ("Device … not available"): scan again
    // (kept running through the pairing) and wait for it to show up
    let known = |m: &str| run("bluetoothctl", &["info", m]).is_ok();
    if !known(m) {
        let _ = scan(20);
        for _ in 0..30 {
            if known(m) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    }
    stop_scan(); // pairing while discovering fails on classic devices (speakers, headphones)
    if !known(m) {
        log_action("pair", &[m], false, "device not found by a rescan");
        return Err("The device isn't answering. Make sure it's in pairing mode and not connected to another device (phone), then try again.".into());
    }
    checked(&["--agent", "NoInputNoOutput", "--timeout", "30", "pair", m])?;
    let _ = checked(&["trust", m]);
    checked(&["--timeout", "20", "connect", m])
}

/// Forget a device (unpairs it). The UI asks first.
pub fn forget(mac: &str) -> Result<(), String> {
    checked(&["remove", mac_arg(mac)?])
}
