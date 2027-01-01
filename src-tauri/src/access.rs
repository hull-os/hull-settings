//! Desktop access: which agents may read the open apps' live controls and press the declared ones, and which apps
//! share their controls (and field values) at all. One file, ~/.config/hull/desktop-access.json, read by agentd (per
//! agent) and by each app window's control socket (per app: glasshost's controls.py). No file = nobody reads.
//! Every change is appended to ~/.local/state/hull/desktop-access.log. An agent can never change this: the page's
//! switches run no declared tool, and `settings --invoke access_set` is refused (lib.rs).
use crate::exec::home;
use serde_json::{json, Map, Value};
use std::io::Write;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

/// The agents, as agentd names its callers (agentd.py agent_key).
const AGENTS: &[(&str, &str, &str)] = &[
    ("agent", "Local agent", "The Assistant's own agent (agentd)"),
    ("claude", "Claude Code", "Claude Code sessions, through the agentd MCP server"),
    ("codex", "Codex", "OpenAI Codex CLI sessions"),
    ("gemini", "Gemini CLI", "Google Gemini CLI sessions"),
    ("opencode", "OpenCode", "OpenCode sessions (Groq, Gemini and other providers)"),
    ("other", "Anything else", "The agentd command in a terminal, and MCP clients it doesn't know"),
];

/// The apps whose windows can share their controls (glasshost --controls NAME).
const APPS: &[(&str, &str)] = &[("settings", "Settings"), ("personal-calendar", "Planner"), ("browse", "Browse"), ("assistant", "Assistant")];

fn file() -> PathBuf {
    let config = std::env::var("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|_| home().join(".config"));
    config.join("hull/desktop-access.json")
}

fn log_file() -> PathBuf {
    let state = std::env::var("XDG_STATE_HOME").map(PathBuf::from).unwrap_or_else(|_| home().join(".local/state"));
    state.join("hull/desktop-access.log")
}

fn read() -> Map<String, Value> {
    std::fs::read_to_string(file()).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

fn flag(data: &Map<String, Value>, group: &str, id: &str, key: &str) -> bool {
    data.get(group).and_then(|g| g.get(id)).and_then(|e| e.get(key)).and_then(Value::as_bool).unwrap_or(false)
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The page's data: each agent with its read/act switches, each app with share/values, and the latest changes.
pub fn get() -> Value {
    let data = read();
    let agents: Vec<Value> = AGENTS
        .iter()
        .map(|(id, label, hint)| json!({ "id": id, "label": label, "hint": hint, "read": flag(&data, "agents", id, "read"), "act": flag(&data, "agents", id, "act") }))
        .collect();
    let apps: Vec<Value> = APPS
        .iter()
        .map(|(id, label)| json!({ "id": id, "label": label, "share": flag(&data, "apps", id, "share"), "values": flag(&data, "apps", id, "values") }))
        .collect();
    let log: Vec<Value> = std::fs::read_to_string(log_file())
        .unwrap_or_default()
        .lines()
        .rev()
        .take(8)
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect();
    json!({ "agents": agents, "apps": apps, "log": log, "file": file().to_string_lossy() })
}

/// One switch: group "agents" (key read | act) or "apps" (key share | values). Written at once (owner-only file),
/// then logged. Turning read off turns act off too (acting needs a snapshot); act on turns read on.
pub fn set(group: &str, id: &str, key: &str, on: bool) -> Result<Value, String> {
    let known = match group {
        "agents" => AGENTS.iter().any(|a| a.0 == id) && (key == "read" || key == "act"),
        "apps" => APPS.iter().any(|a| a.0 == id) && (key == "share" || key == "values"),
        _ => false,
    };
    if !known {
        return Err(format!("no switch {group}.{id}.{key}"));
    }
    let mut data = read();
    let g = data.entry(group.to_string()).or_insert_with(|| json!({}));
    let g = g.as_object_mut().ok_or("the access file's groups must be objects")?;
    let e = g.entry(id.to_string()).or_insert_with(|| json!({}));
    let e = e.as_object_mut().ok_or("the access file's entries must be objects")?;
    e.insert(key.into(), Value::Bool(on));
    let pair = match (group, key, on) {
        ("agents", "read", false) => Some(("act", false)),
        ("agents", "act", true) => Some(("read", true)),
        ("apps", "share", false) => Some(("values", false)),
        ("apps", "values", true) => Some(("share", true)),
        _ => None,
    };
    if let Some((k, v)) = pair {
        e.insert(k.into(), Value::Bool(v));
    }
    let path = file();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    let tmp = path.with_extension("json.new");
    {
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&tmp).map_err(|e| format!("{}: {e}", tmp.display()))?;
        f.write_all(serde_json::to_string_pretty(&Value::Object(data)).map_err(|e| e.to_string())?.as_bytes()).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&tmp, &path).map_err(|e| format!("{}: {e}", path.display()))?;
    let lf = log_file();
    if let Some(dir) = lf.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().append(true).create(true).open(&lf) {
        let _ = writeln!(f, "{}", json!({ "t": now(), "group": group, "id": id, "key": key, "on": on }));
    }
    Ok(get())
}
