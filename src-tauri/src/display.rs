//! Display page: each monitor's resolution, refresh rate and scale (Hyprland monitor rules, applied live and kept in
//! ~/.config/settings-app/display.lua, which hyprland.lua loads), and night light (hyprsunset).
//!
//! A change is not kept until it is confirmed: `display_apply` remembers the old values and starts a detached timer that
//! puts them back (`settings-core --invoke display_revert`), so a mode the screen cannot show never strands anyone.
use crate::exec::{home, path_env, run, run_quiet};
use serde_json::{json, Map, Value};
use std::path::PathBuf;
use std::process::{Command, Stdio};

const SCALES: [f64; 9] = [1.0, 1.1, 1.25, 1.5, 1.6, 1.75, 2.0, 2.5, 3.0];
pub const REVERT_SECS: u64 = 15;

fn dir() -> PathBuf {
    home().join(".config/settings-app")
}

fn monitors() -> Result<Vec<Value>, String> {
    serde_json::from_str(&run("hyprctl", &["monitors", "-j"])?).map_err(|e| e.to_string())
}

/// "1920x1080@165.00Hz" -> (1920, 1080, 165.0)
fn parse_mode(m: &str) -> Option<(u32, u32, f64)> {
    let (res, hz) = m.trim_end_matches("Hz").split_once('@')?;
    let (w, h) = res.split_once('x')?;
    Some((w.parse().ok()?, h.parse().ok()?, hz.parse().ok()?))
}

/// Scales at which the logical size is whole pixels (Hyprland rounds others, which blurs).
fn valid_scales(w: u32, h: u32) -> Vec<f64> {
    let whole = |n: u32, s: f64| {
        let q = n as f64 / s;
        (q - q.round()).abs() < 1e-3
    };
    SCALES.iter().copied().filter(|s| whole(w, *s) && whole(h, *s)).collect()
}

fn night_file() -> PathBuf {
    dir().join("nightlight.json")
}

fn night_state() -> (bool, i64) {
    let v: Value = std::fs::read_to_string(night_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(json!({}));
    (v["on"].as_bool().unwrap_or(false), v["temp"].as_i64().unwrap_or(4500))
}

fn night_running() -> bool {
    !run_quiet("pgrep", &["-x", "hyprsunset"]).trim().is_empty()
}

pub fn get() -> Result<Value, String> {
    let mut out = Vec::new();
    for m in monitors()? {
        let mut modes: Vec<(u32, u32, f64)> = m["availableModes"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().and_then(parse_mode)).collect()).unwrap_or_default();
        modes.sort_by(|a, b| (b.0 * b.1).cmp(&(a.0 * a.1)).then(b.2.partial_cmp(&a.2).unwrap()));
        let (w, h) = (m["width"].as_u64().unwrap_or(0) as u32, m["height"].as_u64().unwrap_or(0) as u32);
        out.push(json!({
            "name": m["name"], "description": m["description"], "width": w, "height": h,
            "refresh": m["refreshRate"], "scale": m["scale"], "x": m["x"], "y": m["y"],
            "modes": modes.iter().map(|(w, h, hz)| json!({ "value": format!("{w}x{h}@{hz:.2}"), "w": w, "h": h, "hz": hz })).collect::<Vec<_>>(),
            "scales": valid_scales(w, h),
        }));
    }
    let available = !run_quiet("sh", &["-c", "command -v hyprsunset"]).trim().is_empty();
    let (on, temp) = night_state();
    Ok(json!({ "monitors": out, "pending": pending_deadline(), "night": { "available": available, "on": on && night_running(), "wanted": on, "temp": temp } }))
}

fn rule(name: &str, mode: &str, x: i64, y: i64, scale: f64) -> String {
    format!("hl.monitor({{ output = \"{name}\", mode = \"{mode}\", position = \"{x}x{y}\", scale = {scale} }})")
}

fn apply_rule(name: &str, mode: &str, x: i64, y: i64, scale: f64) -> Result<(), String> {
    let out = run("hyprctl", &["eval", &rule(name, mode, x, y, scale)])?;
    if out.to_lowercase().contains("error") {
        return Err(out.trim().to_string());
    }
    Ok(())
}

fn pending_file() -> PathBuf {
    dir().join("display-pending.json")
}

fn pending_deadline() -> Value {
    std::fs::read_to_string(pending_file())
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .map(|v| v["deadline"].clone())
        .unwrap_or(Value::Null)
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Apply a mode and scale now; they are kept only when `display_keep` follows within REVERT_SECS.
pub fn apply(output: &str, mode: &str, scale: f64) -> Result<(), String> {
    let mons = monitors()?;
    let m = mons.iter().find(|m| m["name"] == output).ok_or_else(|| format!("no monitor {output}"))?;
    let known = m["availableModes"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().and_then(parse_mode)).any(|(w, h, hz)| format!("{w}x{h}@{hz:.2}") == mode)).unwrap_or(false);
    if !known {
        return Err(format!("{output} cannot show {mode}"));
    }
    let (w, h, _) = parse_mode(mode).ok_or("bad mode")?;
    if !valid_scales(w, h).iter().any(|s| (s - scale).abs() < 1e-6) {
        return Err(format!("{scale}x is not a clean scale at {w}x{h}"));
    }
    let (x, y) = (m["x"].as_i64().unwrap_or(0), m["y"].as_i64().unwrap_or(0));
    // what to put back: the monitor as it is now (only the first of several quick changes counts)
    if !pending_file().exists() {
        let old = json!({
            "output": output, "x": x, "y": y, "scale": m["scale"],
            "mode": format!("{}x{}@{:.2}", m["width"], m["height"], m["refreshRate"].as_f64().unwrap_or(60.0)),
            "deadline": now() + REVERT_SECS,
        });
        std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
        std::fs::write(pending_file(), old.to_string()).map_err(|e| e.to_string())?;
    } else if let Ok(t) = std::fs::read_to_string(pending_file()) {
        if let Ok(mut v) = serde_json::from_str::<Value>(&t) {
            v["deadline"] = json!(now() + REVERT_SECS);
            let _ = std::fs::write(pending_file(), v.to_string());
        }
    }
    apply_rule(output, mode, x, y, scale)?;
    // the timer outlives this process (the window may close, the screen may be unreadable): it asks the core to revert
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let _ = Command::new("setsid")
        .args(["sh", "-c", &format!("sleep {}; \"{}\" --invoke display_revert '{{}}' >/dev/null 2>&1", REVERT_SECS + 1, exe.display())])
        .env("PATH", path_env())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    Ok(())
}

/// Put the monitor back, if a change is still waiting for its confirmation and its time is up.
pub fn revert() -> Result<Value, String> {
    let Ok(t) = std::fs::read_to_string(pending_file()) else { return Ok(json!(false)) };
    let v: Value = serde_json::from_str(&t).map_err(|e| e.to_string())?;
    if v["deadline"].as_u64().unwrap_or(0) > now() {
        return Ok(json!(false)); // confirmed-then-changed-again: a later timer is on its way
    }
    apply_rule(v["output"].as_str().unwrap_or(""), v["mode"].as_str().unwrap_or("preferred"), v["x"].as_i64().unwrap_or(0), v["y"].as_i64().unwrap_or(0), v["scale"].as_f64().unwrap_or(1.0))?;
    let _ = std::fs::remove_file(pending_file());
    Ok(json!(true))
}

/// Revert now (the "Revert" button).
pub fn revert_now() -> Result<(), String> {
    if let Ok(t) = std::fs::read_to_string(pending_file()) {
        if let Ok(mut v) = serde_json::from_str::<Value>(&t) {
            v["deadline"] = json!(0);
            let _ = std::fs::write(pending_file(), v.to_string());
        }
    }
    revert().map(|_| ())
}

/// Keep what is on screen: remember it for every login (display.lua, loaded by hyprland.lua).
pub fn keep() -> Result<(), String> {
    let _ = std::fs::remove_file(pending_file());
    let mut lines = vec!["-- GENERATED by the settings app (Display page); hyprland.lua loads this after hypr.lua.".to_string()];
    for m in monitors()? {
        let mode = format!("{}x{}@{:.2}", m["width"], m["height"], m["refreshRate"].as_f64().unwrap_or(60.0));
        lines.push(rule(m["name"].as_str().unwrap_or(""), &mode, m["x"].as_i64().unwrap_or(0), m["y"].as_i64().unwrap_or(0), m["scale"].as_f64().unwrap_or(1.0)));
    }
    std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    std::fs::write(dir().join("display.lua"), lines.join("\n") + "\n").map_err(|e| e.to_string())
}

fn start_night(temp: i64) {
    let _ = Command::new("setsid")
        .args(["hyprsunset", "-t", &temp.to_string()])
        .env("PATH", path_env())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

/// Night light on/off and its colour temperature (2500–6500 K; lower is warmer).
pub fn night_set(on: bool, temp: i64) -> Result<(), String> {
    let temp = temp.clamp(2500, 6500);
    std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    let mut s = Map::new();
    s.insert("on".into(), json!(on));
    s.insert("temp".into(), json!(temp));
    std::fs::write(night_file(), Value::Object(s).to_string()).map_err(|e| e.to_string())?;
    if on {
        if night_running() {
            run("hyprctl", &["hyprsunset", "temperature", &temp.to_string()])?;
        } else {
            start_night(temp);
        }
    } else {
        let _ = run_quiet("pkill", &["-x", "hyprsunset"]);
    }
    Ok(())
}

/// At login: bring night light back if it was on.
pub fn night_restore() -> Result<(), String> {
    let (on, temp) = night_state();
    if on && !night_running() {
        start_night(temp);
    }
    Ok(())
}
