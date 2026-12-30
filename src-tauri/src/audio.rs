//! Audio through wpctl (PipeWire). Parses `wpctl status`; volume/mute/default are set by node id.
use crate::exec::{run, run_quiet};
use serde_json::{json, Value};

fn parse_vol(text: &str) -> Option<(u32, bool)> {
    // "Volume: 0.60" or "Volume: 0.60 [MUTED]"
    let v: f64 = text.split_whitespace().nth(1)?.parse().ok()?;
    Some(((v * 100.0).round() as u32, text.contains("MUTED")))
}

fn node(id: u32, name: &str, default: bool) -> Value {
    let (volume, muted) = parse_vol(&run_quiet("wpctl", &["get-volume", &id.to_string()])).unwrap_or((0, false));
    json!({ "id": id, "name": name, "default": default, "volume": volume, "muted": muted })
}

/// `  │  *   54. Built-in Audio Digital Stereo (IEC958) [vol: 0.60]` -> (default, id, name)
fn parse_line(line: &str) -> Option<(bool, u32, String)> {
    let t = line.trim_start_matches(|c: char| " │├└─".contains(c));
    let (default, t) = match t.strip_prefix('*') {
        Some(r) => (true, r.trim_start()),
        None => (false, t),
    };
    let (id, rest) = t.split_once(". ")?;
    let id: u32 = id.trim().parse().ok()?;
    let name = match rest.rfind(" [vol:") {
        Some(i) => &rest[..i],
        None => rest,
    };
    Some((default, id, name.trim().to_string()))
}

/// `pw-dump`'s node classes by id ("Stream/Output/Audio", "Audio/Source/Internal" …) and props.
fn dump() -> Vec<Value> {
    serde_json::from_str(&run_quiet("pw-dump", &[])).unwrap_or_default()
}

fn props(dump: &[Value], id: u64) -> Value {
    dump.iter().find(|o| o["id"] == id).map(|o| o["info"]["props"].clone()).unwrap_or(Value::Null)
}

pub fn get() -> Result<Value, String> {
    let status = run("wpctl", &["status"])?;
    let dump = dump();
    let (mut sinks, mut sources, mut streams) = (vec![], vec![], vec![]);
    let mut filters: Vec<(bool, u32)> = vec![];
    let (mut section, mut block) = ("", "");
    for line in status.lines() {
        // top-level blocks: "Audio", "Video", "Settings"; only Audio is ours (Video's sources are cameras and
        // screen casts, which the Mic & Camera page reads from v4l2)
        if !line.is_empty() && !line.starts_with(' ') {
            block = if line.trim() == "Audio" { "audio" } else { "" };
            section = "";
            continue;
        }
        if block.is_empty() {
            continue;
        }
        let t = line.trim_start_matches(|c: char| " │├└─".contains(c));
        match t.trim_end() {
            "Sinks:" => section = "sinks",
            "Sources:" => section = "sources",
            "Streams:" => section = "streams",
            "Filters:" => section = "filters",
            "Devices:" | "Clients:" | "Default Configured Devices:" => section = "",
            _ => {
                if section.is_empty() || line.contains(" > ") || line.contains(" < ") || line.contains("[active]") {
                    continue;
                }
                if let Some((default, id, name)) = parse_line(line) {
                    if section == "filters" {
                        // `*   79. bluez_input.FC:58:…   [Audio/Source]`: a filter that stands in for a device
                        if name.ends_with("[Audio/Source]") || name.ends_with("[Audio/Sink]") {
                            filters.push((default, id));
                        }
                        continue;
                    }
                    let n = node(id, &name, default);
                    match section {
                        "sinks" => sinks.push(n),
                        "sources" => sources.push(n),
                        // only apps playing sound: capture streams (an app recording a mic) are on the Mic & Camera page
                        "streams" if props(&dump, id as u64)["media.class"] == "Stream/Output/Audio" => streams.push(n),
                        _ => {}
                    }
                }
            }
        }
    }
    if !filters.is_empty() {
        merge_filters(&dump, &filters, &mut sinks, &mut sources);
    }
    Ok(json!({ "sinks": sinks, "sources": sources, "streams": streams }))
}

/// A Bluetooth headset's mic is a filter node (`bluez_input.<MAC>`, class Audio/Source) in front of the device's
/// own `…/Internal` node; apps (and the default) use the filter. Show one row per device: the filter's id and
/// default flag, under the device's name. A filter with no matching device row is added as it is.
fn merge_filters(dump: &[Value], filters: &[(bool, u32)], sinks: &mut Vec<Value>, sources: &mut Vec<Value>) {
    let props = |id: u64| props(dump, id);
    for &(default, id) in filters {
        let p = props(id as u64);
        let class = p["media.class"].as_str().unwrap_or("");
        let list = match class {
            "Audio/Source" => &mut *sources,
            "Audio/Sink" => &mut *sinks,
            _ => continue,
        };
        let same = list.iter_mut().find(|n| {
            let q = props(n["id"].as_u64().unwrap_or(0));
            q["device.id"] == p["device.id"] && !p["device.id"].is_null() && q["media.class"].as_str().is_some_and(|c| c.ends_with("/Internal"))
        });
        let name = p["node.description"].as_str().unwrap_or("").to_string();
        match same {
            Some(n) => *n = node(id, n["name"].as_str().unwrap_or(&name), default),
            None => list.push(node(id, &name, default)),
        }
    }
}

pub fn set_volume(id: u32, percent: u32) -> Result<(), String> {
    let v = format!("{:.2}", (percent.min(100) as f64) / 100.0);
    run("wpctl", &["set-volume", &id.to_string(), &v]).map(|_| ())
}

pub fn set_mute(id: u32, muted: bool) -> Result<(), String> {
    run("wpctl", &["set-mute", &id.to_string(), if muted { "1" } else { "0" }]).map(|_| ())
}

pub fn set_default(id: u32) -> Result<(), String> {
    run("wpctl", &["set-default", &id.to_string()]).map(|_| ())
}
