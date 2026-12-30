//! Keyboard shortcuts: the binds of the running Hyprland (`hyprctl binds -j`), described in hyprland.lua
//! ("Group: what it does"), so a new described bind shows up here by itself.
use crate::exec::run;
use serde_json::{json, Value};

const MODS: [(u64, &str); 4] = [(64, "Super"), (4, "Ctrl"), (8, "Alt"), (1, "Shift")];

fn key_name(k: &str) -> String {
    match k {
        "RETURN" => "Enter".into(),
        "SPACE" => "Space".into(),
        "TAB" => "Tab".into(),
        "left" => "←".into(),
        "right" => "→".into(),
        "up" => "↑".into(),
        "down" => "↓".into(),
        "mouse:272" => "Left click".into(),
        "mouse:273" => "Right click".into(),
        "mouse_down" => "Scroll down".into(),
        "mouse_up" => "Scroll up".into(),
        "XF86AudioRaiseVolume" => "Volume up".into(),
        "XF86AudioLowerVolume" => "Volume down".into(),
        "XF86AudioMute" => "Mute".into(),
        other if other.len() == 1 => other.to_uppercase(),
        other => other.to_string(),
    }
}

/// "Go to workspace 7" -> ("Go to workspace", 7)
fn split_number(label: &str) -> Option<(String, u32)> {
    let (head, tail) = label.rsplit_once(' ')?;
    Some((head.to_string(), tail.parse().ok()?))
}

pub fn get() -> Result<Value, String> {
    let binds: Vec<Value> = serde_json::from_str(&run("hyprctl", &["binds", "-j"])?).map_err(|e| e.to_string())?;
    // (group, label, mods, key) in the order Hyprland lists them
    let mut rows: Vec<(String, String, Vec<&str>, String)> = Vec::new();
    for b in &binds {
        let mask = b["modmask"].as_u64().unwrap_or(0);
        let mods: Vec<&str> = MODS.iter().filter(|(bit, _)| mask & bit != 0).map(|(_, n)| *n).collect();
        let desc = b["description"].as_str().unwrap_or("").trim();
        let (group, label) = match desc.split_once(':') {
            Some((g, l)) if !g.contains(' ') => (g.trim().to_string(), l.trim().to_string()),
            _ if !desc.is_empty() => ("Other".to_string(), desc.to_string()),
            _ => ("Other".to_string(), "(no description)".to_string()),
        };
        rows.push((group, label, mods, key_name(b["key"].as_str().unwrap_or(""))));
    }
    let mut groups: Vec<(String, Vec<Value>)> = Vec::new();
    let mut i = 0;
    while i < rows.len() {
        let (group, label, mods, key) = &rows[i];
        // a run of numbered binds (workspaces 1-10) is one line
        let mut j = i;
        if let Some((head, n)) = split_number(label) {
            let mut last = (n, key.clone());
            while j + 1 < rows.len() {
                let (g2, l2, m2, k2) = &rows[j + 1];
                match split_number(l2) {
                    Some((h2, n2)) if g2 == group && m2 == mods && h2 == head && n2 == last.0 + 1 => {
                        last = (n2, k2.clone());
                        j += 1;
                    }
                    _ => break,
                }
            }
            if j > i {
                let combo: Vec<String> = mods.iter().map(|m| m.to_string()).chain(std::iter::once(format!("{key}–{}", last.1))).collect();
                let item = json!({ "label": format!("{head} {n}–{}", last.0), "combos": [combo] });
                push(&mut groups, group, item);
                i = j + 1;
                continue;
            }
        }
        let combo: Vec<String> = mods.iter().map(|m| m.to_string()).chain(std::iter::once(key.clone())).collect();
        // the same action on two keys (terminal on Enter and Q) is one line
        if let Some(entry) = groups.iter_mut().find(|e| &e.0 == group) {
            if let Some(it) = entry.1.iter_mut().find(|it| it["label"] == *label) {
                it["combos"].as_array_mut().unwrap().push(json!(combo));
                i += 1;
                continue;
            }
        }
        push(&mut groups, group, json!({ "label": label, "combos": [combo] }));
        i += 1;
    }
    Ok(json!({ "groups": groups.into_iter().map(|(name, items)| json!({ "name": name, "items": items })).collect::<Vec<_>>() }))
}

fn push(groups: &mut Vec<(String, Vec<Value>)>, group: &str, item: Value) {
    match groups.iter_mut().find(|e| e.0 == group) {
        Some(entry) => entry.1.push(item),
        None => groups.push((group.to_string(), vec![item])),
    }
}
