//! Network through nmcli (NetworkManager).
use crate::exec::{run, run_in, run_logged, run_quiet, split_terse};
use serde_json::{json, Value};

pub fn get() -> Result<Value, String> {
    let wifi_on = run("nmcli", &["radio", "wifi"])?.trim() == "enabled";

    let mut devices = vec![];
    let mut wifi_dev = String::new();
    for line in run_quiet("nmcli", &["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "dev"]).lines() {
        let f = split_terse(line);
        if f.len() < 4 || f[1] == "loopback" || f[1] == "wifi-p2p" {
            continue;
        }
        if f[1] == "wifi" && wifi_dev.is_empty() {
            wifi_dev = f[0].clone();
        }
        let mut ip = String::new();
        let mut gateway = String::new();
        let mut dns = vec![];
        if f[2] == "connected" {
            for l in run_quiet("nmcli", &["-t", "-f", "IP4.ADDRESS,IP4.GATEWAY,IP4.DNS", "dev", "show", &f[0]]).lines() {
                if let Some((k, v)) = l.split_once(':') {
                    if k.starts_with("IP4.ADDRESS") && ip.is_empty() { ip = v.into() }
                    else if k.starts_with("IP4.GATEWAY") { gateway = v.into() }
                    else if k.starts_with("IP4.DNS") { dns.push(v.to_string()) }
                }
            }
        }
        devices.push(json!({ "device": f[0], "type": f[1], "state": f[2], "connection": f[3], "ip": ip, "gateway": gateway, "dns": dns }));
    }

    // Wi-Fi networks: strongest entry per SSID; the one in use first.
    let mut networks: Vec<Value> = vec![];
    if wifi_on {
        for line in run_quiet("nmcli", &["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list", "--rescan", "no"]).lines() {
            let f = split_terse(line);
            if f.len() < 4 || f[1].trim().is_empty() {
                continue;
            }
            let signal: u32 = f[2].parse().unwrap_or(0);
            let in_use = f[0] == "*";
            let sec = f[3].trim();
            match networks.iter_mut().find(|n| n["ssid"] == f[1]) {
                Some(n) => {
                    if signal > n["signal"].as_u64().unwrap_or(0) as u32 { n["signal"] = json!(signal) }
                    if in_use { n["active"] = json!(true) }
                }
                None => networks.push(json!({ "ssid": f[1], "signal": signal, "active": in_use, "secured": !sec.is_empty() && sec != "--" })),
            }
        }
        networks.sort_by(|a, b| {
            (b["active"].as_bool(), b["signal"].as_u64()).cmp(&(a["active"].as_bool(), a["signal"].as_u64()))
        });
    }

    // Saved connections: known Wi-Fi networks and VPNs.
    let (mut known, mut vpns) = (vec![], vec![]);
    for line in run_quiet("nmcli", &["-t", "-f", "NAME,TYPE,DEVICE,ACTIVE", "con", "show"]).lines() {
        let f = split_terse(line);
        if f.len() < 4 {
            continue;
        }
        let item = json!({ "name": f[0], "active": f[3] == "yes" });
        match f[1].as_str() {
            "802-11-wireless" => {
                let ssid = run_quiet("nmcli", &["-g", "802-11-wireless.ssid", "con", "show", "id", &f[0]]).trim().to_string();
                known.push(json!({ "name": f[0], "ssid": if ssid.is_empty() { f[0].clone() } else { ssid }, "active": f[3] == "yes" }));
            }
            "vpn" | "wireguard" => vpns.push(item),
            _ => {}
        }
    }
    Ok(json!({ "wifi_enabled": wifi_on, "wifi_device": wifi_dev, "devices": devices, "networks": networks, "known": known, "vpns": vpns }))
}

pub fn wifi_power(on: bool) -> Result<(), String> {
    run_logged("nmcli", &["radio", "wifi", if on { "on" } else { "off" }]).map(|_| ())
}

pub fn wifi_scan() -> Result<(), String> {
    match run_logged("nmcli", &["dev", "wifi", "rescan"]) {
        // NetworkManager refuses a rescan right after one (it scans on its own too): not an error
        Err(e) if e.contains("not allowed") => Ok(()),
        r => r.map(|_| ()),
    }
}

/// The saved Wi-Fi profile for this network name (profile names can differ from the SSID: "Home 1").
fn profile_for(ssid: &str) -> Option<String> {
    run_quiet("nmcli", &["-t", "-f", "NAME,TYPE", "con", "show"]).lines().find_map(|l| {
        let f = split_terse(l);
        if f.len() < 2 || f[1] != "802-11-wireless" {
            return None;
        }
        let s = run_quiet("nmcli", &["-g", "802-11-wireless.ssid", "con", "show", "id", &f[0]]);
        (s.trim() == ssid || f[0] == ssid).then(|| f[0].clone())
    })
}

/// The security the network advertises (from the last scan), e.g. "WPA2", "WPA2 WPA3", "WPA3", "WPA1 WPA2 802.1X".
fn security_of(ssid: &str) -> String {
    run_quiet("nmcli", &["-t", "-f", "SSID,SECURITY", "dev", "wifi", "list", "--rescan", "no"])
        .lines()
        .map(split_terse)
        .find(|f| f.len() >= 2 && f[0] == ssid)
        .map(|f| f[1].clone())
        .unwrap_or_default()
}

fn wifi_device() -> Option<String> {
    run_quiet("nmcli", &["-t", "-f", "DEVICE,TYPE", "dev"]).lines().find_map(|l| {
        let f = split_terse(l);
        (f.len() >= 2 && f[1] == "wifi").then(|| f[0].clone())
    })
}

/// Bring a profile up, handing NetworkManager the password through nmcli's passwd-file read from stdin
/// (never in argv, never logged). NetworkManager stores it in the profile (system-owned secret), so the
/// network reconnects by itself later.
fn up_with_password(profile: &str, password: &str) -> Result<String, String> {
    let args = ["--wait", "30", "con", "up", "id", profile, "passwd-file", "/dev/stdin"];
    let r = run_in("nmcli", &args, Some(&format!("802-11-wireless-security.psk:{password}\n")));
    crate::exec::log_action("nmcli", &[&args[..], &["(password on stdin, not logged)"]].concat(), r.is_ok(), r.as_ref().map_or_else(|e| e.as_str(), |o| o.as_str()));
    r
}

/// The message the page shows; "needs-password" makes it open the password box.
fn explain(e: &str) -> String {
    let l = e.to_lowercase();
    if l.contains("secrets were required") || l.contains("no secrets") || l.contains("802-1x") && l.contains("supplicant") || l.contains("psk") {
        "needs-password: The password was wrong or is missing.".into()
    } else if l.contains("timeout") || l.contains("timed out") {
        format!("The network didn't answer in time. Move closer or try again. ({})", e.trim())
    } else {
        e.trim().to_string()
    }
}

/// Connect to a Wi-Fi network.
/// - saved network, no password given: bring its profile up (a wrong stored password → "needs-password").
/// - password given: use / create the profile and connect with it; a profile created here is removed again if
///   the connection fails, so a typo doesn't leave a broken saved network behind.
/// - open network: `nmcli dev wifi connect`.
pub fn wifi_connect(ssid: &str, password: Option<&str>) -> Result<(), String> {
    let saved = profile_for(ssid);
    let pw = password.filter(|p| !p.is_empty());
    let sec = security_of(ssid);
    if sec.contains("802.1X") {
        return Err("This is an enterprise (802.1X) network: it needs a username and certificate, which Settings doesn't support yet.".into());
    }
    match (saved, pw) {
        (Some(profile), None) => run_logged("nmcli", &["--wait", "30", "con", "up", "id", &profile]).map(|_| ()).map_err(|e| explain(&e)),
        (Some(profile), Some(pw)) => up_with_password(&profile, pw).map(|_| ()).map_err(|e| explain(&e)),
        (None, None) if sec.trim().is_empty() || sec.trim() == "--" => {
            run_logged("nmcli", &["--wait", "30", "dev", "wifi", "connect", ssid]).map(|_| ()).map_err(|e| explain(&e))
        }
        (None, None) => Err("needs-password: This network needs a password.".into()),
        (None, Some(pw)) => {
            let dev = wifi_device().ok_or("No Wi-Fi adapter found.")?;
            // WPA3-only networks use SAE; everything else (WPA2, WPA2/WPA3 mixed) WPA-PSK
            let key_mgmt = if sec.contains("WPA3") && !sec.contains("WPA2") && !sec.contains("WPA1") { "sae" } else { "wpa-psk" };
            run_logged("nmcli", &["con", "add", "type", "wifi", "ifname", &dev, "con-name", ssid, "ssid", ssid, "wifi-sec.key-mgmt", key_mgmt])
                .map_err(|e| explain(&e))?;
            up_with_password(ssid, pw).map(|_| ()).map_err(|e| {
                let _ = run_logged("nmcli", &["con", "delete", "id", ssid]);
                explain(&e)
            })
        }
    }
}

/// Only saved connections of these kinds may be touched from here (never the wired link).
fn require_type(name: &str, allowed: &[&str]) -> Result<(), String> {
    let ok = run_quiet("nmcli", &["-t", "-f", "NAME,TYPE", "con", "show"]).lines().any(|l| {
        let f = split_terse(l);
        f.len() >= 2 && f[0] == name && allowed.contains(&f[1].as_str())
    });
    if ok { Ok(()) } else { Err(format!("'{name}' is not a saved {} connection", allowed.join("/"))) }
}

pub fn connection_set(name: &str, up: bool) -> Result<(), String> {
    require_type(name, &["vpn", "wireguard"])?;
    run_logged("nmcli", &["--wait", "20", "con", if up { "up" } else { "down" }, "id", name]).map(|_| ())
}

/// Forget a saved Wi-Fi network (the UI asks first).
pub fn wifi_forget(name: &str) -> Result<(), String> {
    require_type(name, &["802-11-wireless"])?;
    run_logged("nmcli", &["con", "delete", "id", name]).map(|_| ())
}
