//! System page: the build service's state and actions (~/system/docs/system-service.md). Reads its status file and
//! the version check; acts only through the `sysbuild` and `system-updates` commands, never through Nix itself.
use crate::exec::{home, run, run_logged};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;

fn tool(name: &str) -> String {
    home().join(".local/bin").join(name).to_string_lossy().into_owned()
}

fn read_json(path: &str) -> Value {
    std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
}

/// Everything the page shows: the service's status (running job, queue, pending restarts, watch, settings, offer),
/// the last version check, the recent jobs and the system generations.
pub fn get() -> Result<Value, String> {
    let status = read_json("/run/sysbuild/status.json");
    let updates = read_json(&home().join(".cache/system-updates.json").to_string_lossy());
    let log: Value = run(&tool("sysbuild"), &["log", "40", "--json"])
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(json!([]));
    let generations: Value = run(&tool("sysbuild"), &["generations", "--json"])
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(json!([]));
    let commits = commit_details(&generations, &updates);
    Ok(json!({ "status": status, "updates": updates, "log": log, "generations": generations, "commits": commits }))
}

/// A part of the system (as a version records it) → its checkout and the name the page shows.
fn repo_of(part: &str) -> Option<(std::path::PathBuf, &'static str)> {
    let h = home();
    Some(match part {
        "system" => (h.join("system"), "~/system"),
        "calendar" => (h.join("src/personal-calendar"), "personal-calendar"),
        "harness" => (h.join("GitHub/application-harness"), "application-harness"),
        "settings" => (h.join("src/settings"), "settings"),
        "browse" => (h.join("src/browse"), "browse"),
        "ui" => (h.join("src/ui"), "ui"),
        "tokens" => (h.join("src/design-system"), "design-system"),
        _ => return None,
    })
}

// commits never change: what's been looked up stays (short id → details), and each repo's web address
static COMMITS: Mutex<Option<HashMap<String, Value>>> = Mutex::new(None);
static REMOTES: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// "git@github.com:o/r.git" or "https://github.com/o/r.git" → "https://github.com/o/r".
fn web_url(remote: &str) -> Option<String> {
    let r = remote.trim().trim_end_matches(".git");
    if let Some(rest) = r.strip_prefix("git@github.com:") {
        return Some(format!("https://github.com/{rest}"));
    }
    r.starts_with("https://github.com/").then(|| r.to_string())
}

fn remote_of(part: &str) -> Option<String> {
    let mut guard = REMOTES.lock().unwrap_or_else(|e| e.into_inner());
    let map = guard.get_or_insert_with(HashMap::new);
    if let Some(u) = map.get(part) {
        return (!u.is_empty()).then(|| u.clone());
    }
    let (dir, _) = repo_of(part)?;
    let url = run("git", &["-C", &dir.to_string_lossy(), "remote", "get-url", "origin"]).ok().and_then(|r| web_url(&r)).unwrap_or_default();
    map.insert(part.to_string(), url.clone());
    (!url.is_empty()).then_some(url)
}

/// Details of every commit the page shows (the parts each version was built from, the apps' library pins, the
/// libraries' recent commits): {short id: {sha, subject, date, repo, href}}. Each looked up once.
fn commit_details(generations: &Value, updates: &Value) -> Value {
    let mut wanted: Vec<(String, String)> = vec![]; // (part, sha)
    for g in generations.as_array().into_iter().flatten() {
        let m = &g["manifest"];
        if let Some(s) = m["system"].as_str() {
            wanted.push(("system".into(), s.into()));
        }
        for (app, sha) in m["apps"].as_object().into_iter().flatten() {
            if let Some(s) = sha.as_str() {
                wanted.push((app.clone(), s.into()));
            }
        }
        for (_, pins) in m["pins"].as_object().into_iter().flatten() {
            for lib in ["ui", "tokens"] {
                if let Some(s) = pins[lib].as_str() {
                    wanted.push((lib.into(), s.into()));
                }
            }
        }
    }
    for l in updates["libraries"].as_array().into_iter().flatten() {
        let lib = l["key"].as_str().unwrap_or("").to_string();
        for c in l["commits"].as_array().into_iter().flatten() {
            if let Some(s) = c["short"].as_str() {
                wanted.push((lib.clone(), s.into()));
            }
        }
    }
    let mut out = serde_json::Map::new();
    for (part, sha) in wanted {
        let key: String = sha.chars().take(7).collect();
        if key.len() < 7 || out.contains_key(&key) {
            continue;
        }
        let cached = COMMITS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).get(&key).cloned();
        let v = match cached {
            Some(v) => v,
            None => {
                let Some((dir, name)) = repo_of(&part) else { continue };
                let line = run("git", &["-C", &dir.to_string_lossy(), "show", "-s", "--format=%H%x1f%s%x1f%cI", &sha]).unwrap_or_default();
                let f: Vec<&str> = line.trim().split('\u{1f}').collect();
                let full = f.first().filter(|x| x.len() == 40).map(|x| x.to_string());
                let href = full.as_ref().and_then(|h| remote_of(&part).map(|u| format!("{u}/commit/{h}")));
                let v = json!({ "sha": full.clone().unwrap_or(sha.clone()), "subject": f.get(1), "date": f.get(2), "repo": name, "href": href });
                if full.is_some() {
                    COMMITS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(key.clone(), v.clone());
                }
                v
            }
        };
        out.insert(key, v);
    }
    Value::Object(out)
}

const APPS: [&str; 4] = ["calendar", "harness", "settings", "browse"];

/// One action from the page. Only these, with checked arguments; each is logged (exec::log_action).
pub fn act(action: &str, arg: Option<String>) -> Result<String, String> {
    let sb = tool("sysbuild");
    let a = arg.unwrap_or_default();
    let why = "--why";
    match action {
        "upgrade" => run_logged(&sb, &["upgrade", why, "from Settings → System"]),
        "rollback" => {
            if a.is_empty() || !a.chars().all(|c| c.is_ascii_digit()) || a.len() > 6 {
                return Err("rollback needs a generation number".into());
            }
            run_logged(&sb, &["rollback", &a, why, "from Settings → System"])
        }
        "bump" => {
            // "ui:settings" or "tokens:browse"; "ui:all" moves every app (one build)
            let (lib, app) = a.split_once(':').ok_or("bump needs library:app")?;
            if !["ui", "tokens"].contains(&lib) || !(app == "all" || APPS.contains(&app)) {
                return Err("bump: unknown library or app".into());
            }
            if app == "all" {
                run_logged(&sb, &["bump", lib, why, "from Settings → System"])
            } else {
                run_logged(&sb, &["bump", lib, "--only", app, why, "from Settings → System"])
            }
        }
        "build" => run_logged(&sb, &["request", why, "from Settings → System"]),
        "restart-apps" => run_logged(&sb, &["restart-apps"]),
        "cleanup" => run_logged(&sb, &["cleanup", why, "from Settings → System"]),
        "check" => run_logged(&tool("system-updates"), &[]),
        // exits 1 when a check finds a problem: still a finished check, so it isn't an error here
        "health" => run_logged(&sb, &["check"]).or_else(|e| if e.contains("PROBLEM") { Ok(e) } else { Err(e) }),
        "downloads" => match a.parse::<u32>() {
            Ok(n) if (1..=32).contains(&n) => run_logged(&sb, &["settings", "downloads", &a]),
            _ => Err("downloads is 1 to 32".into()),
        },
        "notify-upgrades" => match a.as_str() {
            "on" | "off" => run_logged(&sb, &["settings", "notify-upgrades", &a]),
            _ => Err("notify-upgrades is on or off".into()),
        },
        _ => Err(format!("unknown action {action}")),
    }
}
