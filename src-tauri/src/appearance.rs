//! Theme, font, text size (tokens), do-not-disturb (mako) and the Hyprland / input overrides.
use crate::exec::{home, run, run_quiet};
use serde_json::{json, Map, Value};
use std::path::PathBuf;

fn ui_theme() -> String {
    home().join(".local/bin/ui-theme").to_string_lossy().into()
}

fn tokens_file() -> PathBuf {
    let base = std::env::var("DESIGN_SYSTEM").map(PathBuf::from).unwrap_or_else(|_| home().join("src/design-system"));
    base.join("tokens.toml")
}

fn build_script() -> String {
    home().join(".config/ui/build.py").to_string_lossy().into()
}

/// The name of the system-wide theme (what the web apps follow).
pub fn current_theme() -> String {
    let t = run_quiet(&ui_theme(), &[]).trim().to_string();
    if t.is_empty() { "mono".into() } else { t }
}

/// The splash chosen as wallpaper ('' = none): `ui-theme wallpaper`.
pub fn wallpaper() -> String {
    let w = run_quiet(&ui_theme(), &["wallpaper"]).trim().to_string();
    if w == "none" { String::new() } else { w }
}

/// Choose the wallpaper (a splash id of @chris/ui/splash, or '' for none). ui-theme validates the id's shape; the page
/// only offers real splashes. ui-build then writes it where the wallpaper and the login screen read it.
pub fn set_wallpaper(id: &str) -> Result<(), String> {
    run(&ui_theme(), &["wallpaper", if id.is_empty() { "none" } else { id }]).map(|_| ())
}

pub fn set_theme(name: &str) -> Result<(), String> {
    let known = themes();
    if !known.iter().any(|t| t == name) {
        return Err(format!("no theme '{name}'"));
    }
    run(&ui_theme(), &[name]).map(|_| ())
}

/// The editable colours of the active theme (id, label, group, theme default, current value, edited?): from `ui-theme colors`.
pub fn theme_colors() -> Value {
    serde_json::from_str(&run_quiet(&ui_theme(), &["colors"])).unwrap_or(json!([]))
}

/// Every theme's colours, for the Theme page's palette cards: from `ui-theme palettes`.
pub fn theme_palettes() -> Value {
    serde_json::from_str(&run_quiet(&ui_theme(), &["palettes"])).unwrap_or(json!([]))
}

/// The person's edits to the active theme as css names ({"surface": "#112233"}), for the web apps to apply live.
pub fn theme_overrides() -> Value {
    serde_json::from_str(&run_quiet(&ui_theme(), &["overrides"])).unwrap_or(json!({}))
}

/// Edit one colour of the active theme (`color.surface`, `status.good`, ...). Rebuilds and reloads the desktop.
pub fn set_theme_color(id: &str, value: &str) -> Result<(), String> {
    run(&ui_theme(), &["set-color", id, value]).map(|_| ())
}

/// Undo one edit, or all of the active theme's edits.
pub fn reset_theme_color(id: Option<&str>) -> Result<(), String> {
    match id {
        Some(id) => run(&ui_theme(), &["reset-color", id]),
        None => run(&ui_theme(), &["reset-color"]),
    }
    .map(|_| ())
}

fn themes() -> Vec<String> {
    run_quiet(&ui_theme(), &["list"]).lines().map(|l| l.trim_start_matches(['*', ' ']).trim().to_string()).filter(|l| !l.is_empty()).collect()
}

// ---- tokens.toml: [font] ui, size_* -------------------------------------------------------------------

/// Value of `key = ...` inside the [font] section.
fn font_value(text: &str, key: &str) -> Option<String> {
    let mut in_font = false;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') {
            in_font = t == "[font]";
        } else if in_font {
            if let Some((k, v)) = t.split_once('=') {
                if k.trim() == key {
                    return Some(v.split('#').next().unwrap_or("").trim().trim_matches('"').to_string());
                }
            }
        }
    }
    None
}

/// Rewrite `key = ...` inside [font], keeping any trailing comment and the rest of the file as it was.
fn rewrite_font(text: &str, edits: &[(&str, String)]) -> String {
    let mut in_font = false;
    let mut out = String::new();
    for line in text.split_inclusive('\n') {
        let t = line.trim();
        if t.starts_with('[') {
            in_font = t == "[font]";
        }
        let mut done = false;
        if in_font {
            if let Some((k, rest)) = line.split_once('=') {
                if let Some((_, val)) = edits.iter().find(|(key, _)| *key == k.trim()) {
                    let comment = rest.find('#').map(|i| format!(" {}", rest[i..].trim_end())).unwrap_or_default();
                    out.push_str(&format!("{}= {}{}\n", k, val, comment));
                    done = true;
                }
            }
        }
        if !done {
            out.push_str(line);
        }
    }
    out
}

fn rebuild() -> Result<(), String> {
    run("python3", &[&build_script()]).map(|_| ())
}

fn edit_tokens(edits: &[(&str, String)]) -> Result<(), String> {
    let path = tokens_file();
    let text = std::fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    std::fs::write(&path, rewrite_font(&text, edits)).map_err(|e| format!("{}: {e}", path.display()))?;
    rebuild()
}

const FONTS: &[&str] = &["Inter", "DejaVu Sans", "Liberation Sans", "FreeSans"];

pub fn set_font(name: &str) -> Result<(), String> {
    if !FONTS.contains(&name) {
        return Err(format!("font '{name}' is not offered"));
    }
    edit_tokens(&[("ui", format!("\"{name}\""))])
}

/// Text size for the desktop chrome: bar text; tab, menu and terminal text keep their offsets.
pub fn set_text_size(size: i64) -> Result<(), String> {
    if !(10..=18).contains(&size) {
        return Err("text size must be 10-18".into());
    }
    let text = std::fs::read_to_string(tokens_file()).map_err(|e| e.to_string())?;
    let get = |k: &str| font_value(&text, k).and_then(|v| v.parse::<i64>().ok());
    let bar = get("size_bar").ok_or("size_bar not found in tokens.toml")?;
    let d = size - bar;
    let mut edits = vec![("size_bar", size.to_string())];
    for k in ["size_tab", "size_menu", "size_mono"] {
        if let Some(v) = get(k) {
            edits.push((k, (v + d).max(8).to_string()));
        }
    }
    edit_tokens(&edits)
}

// ---- do not disturb (mako mode) -----------------------------------------------------------------------

fn dnd() -> bool {
    run_quiet("makoctl", &["mode"]).lines().any(|l| l.trim() == "do-not-disturb")
}

pub fn set_dnd(on: bool) -> Result<(), String> {
    run("makoctl", &["mode", if on { "-a" } else { "-r" }, "do-not-disturb"]).map(|_| ())
}

// ---- Hyprland / input overrides ------------------------------------------------------------------------
// Hyprland 0.57 reads a Lua config, so `hyprctl keyword` is gone: changes go through `hyprctl eval hl.config{…}`.
// To survive a reload or restart they are also saved in ~/.config/settings-app/hypr.json and written as
// ~/.config/settings-app/hypr.lua, which hyprland.lua loads last.

#[derive(Clone, Copy)]
pub enum Kind {
    Int(i64, i64),
    Float(f64, f64),
    Bool,
    Str,
}

pub const KEYS: &[(&str, Kind)] = &[
    ("input.repeat_rate", Kind::Int(1, 100)),
    ("input.repeat_delay", Kind::Int(100, 1000)),
    ("input.sensitivity", Kind::Float(-1.0, 1.0)),
    ("input.natural_scroll", Kind::Bool),
    ("input.touchpad.natural_scroll", Kind::Bool),
    ("input.touchpad.tap_to_click", Kind::Bool),
    ("input.kb_layout", Kind::Str),
    ("animations.enabled", Kind::Bool),
];

pub const LAYOUTS: &[&str] = &["us", "gb", "de", "fr", "es", "it", "pt", "se", "no", "dk", "fi", "pl", "cz", "ru", "ua", "tr", "br", "ca", "us(dvorak)", "us(colemak)"];

fn dir() -> PathBuf {
    home().join(".config/settings-app")
}

fn lua_value(v: &Value) -> String {
    match v {
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"")),
        Value::Object(m) => format!("{{ {} }}", m.iter().map(|(k, v)| format!("{k} = {}", lua_value(v))).collect::<Vec<_>>().join(", ")),
        _ => "nil".into(),
    }
}

fn unflatten(flat: &Map<String, Value>) -> Value {
    let mut root = Map::new();
    for (path, v) in flat {
        let parts: Vec<&str> = path.split('.').collect();
        let mut cur = &mut root;
        for p in &parts[..parts.len() - 1] {
            cur = cur.entry(p.to_string()).or_insert_with(|| Value::Object(Map::new())).as_object_mut().unwrap();
        }
        cur.insert(parts[parts.len() - 1].to_string(), v.clone());
    }
    Value::Object(root)
}

fn current(path: &str) -> Option<Value> {
    let out = run_quiet("hyprctl", &["getoption", &path.replace('.', ":"), "-j"]);
    let v: Value = serde_json::from_str(&out).ok()?;
    ["int", "float", "bool", "str"].iter().find_map(|k| v.get(*k).cloned())
}

pub fn set_hypr(path: &str, value: Value) -> Result<(), String> {
    let kind = KEYS.iter().find(|(k, _)| *k == path).map(|(_, k)| *k).ok_or_else(|| format!("'{path}' is not a setting this app changes"))?;
    let value = match (kind, &value) {
        (Kind::Int(lo, hi), v) => {
            let n = v.as_f64().ok_or("expected a number")?.round() as i64;
            json!(n.clamp(lo, hi))
        }
        (Kind::Float(lo, hi), v) => json!((v.as_f64().ok_or("expected a number")?.clamp(lo, hi) * 100.0).round() / 100.0),
        (Kind::Bool, Value::Bool(b)) => json!(b),
        (Kind::Str, Value::String(s)) if LAYOUTS.contains(&s.as_str()) => json!(s),
        _ => return Err("invalid value".into()),
    };
    let d = dir();
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let state = d.join("hypr.json");
    let mut flat: Map<String, Value> = std::fs::read_to_string(&state).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    flat.insert(path.to_string(), value);
    let lua = format!(
        "-- GENERATED by the settings app (~/src/settings); hyprland.lua loads this last.\nhl.config({})\n",
        lua_value(&unflatten(&flat))
    );
    std::fs::write(&state, serde_json::to_string_pretty(&flat).unwrap()).map_err(|e| e.to_string())?;
    let lua_path = d.join("hypr.lua");
    std::fs::write(&lua_path, &lua).map_err(|e| e.to_string())?;
    let out = run("hyprctl", &["eval", &format!("dofile(\"{}\")", lua_path.display())])?;
    if out.to_lowercase().contains("error") {
        return Err(out.trim().to_string());
    }
    Ok(())
}

pub fn get() -> Value {
    let toks = std::fs::read_to_string(tokens_file()).unwrap_or_default();
    let mut hypr = Map::new();
    for (k, _) in KEYS {
        if let Some(v) = current(k) {
            hypr.insert(k.to_string(), v);
        }
    }
    let has_touchpad = run_quiet("hyprctl", &["devices", "-j"]).to_lowercase().contains("touchpad");
    let fc = run_quiet("fc-list", &[":", "family"]);
    let fonts: Vec<&&str> = FONTS.iter().filter(|f| fc.is_empty() || fc.contains(**f)).collect();
    json!({
        "theme": current_theme(),
        "wallpaper": wallpaper(),
        "themes": themes(),
        "font": font_value(&toks, "ui").unwrap_or_default(),
        "fonts": fonts,
        "text_size": font_value(&toks, "size_bar").and_then(|v| v.parse::<i64>().ok()),
        "dnd": dnd(),
        "hypr": hypr,
        "layouts": LAYOUTS,
        "has_touchpad": has_touchpad,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "[color]\nui = \"x\"\n\n[font]\nui         = \"Inter\"\nsize_bar   = 13\nsize_tab   = 12 # tabs\n\n[layout]\nsize_bar = 99\n";

    #[test]
    fn reads_font_values() {
        assert_eq!(font_value(SAMPLE, "ui").as_deref(), Some("Inter"));
        assert_eq!(font_value(SAMPLE, "size_tab").as_deref(), Some("12"));
    }

    #[test]
    fn rewrites_only_the_font_section() {
        let out = rewrite_font(SAMPLE, &[("ui", "\"DejaVu Sans\"".into()), ("size_bar", "14".into()), ("size_tab", "13".into())]);
        assert!(out.contains("[color]\nui = \"x\""));
        assert!(out.contains("ui= \"DejaVu Sans\"") || out.contains("ui         = \"DejaVu Sans\"") || out.contains("= \"DejaVu Sans\""));
        assert!(out.contains("size_tab   = 13 # tabs") || out.contains("= 13 # tabs"));
        assert!(out.contains("[layout]\nsize_bar = 99"));
        assert_eq!(font_value(&out, "size_bar").as_deref(), Some("14"));
    }
}
