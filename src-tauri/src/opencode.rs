//! OpenCode on this machine: whether it is installed, which saved logins it has, and log in / log out. Log in opens
//! OpenCode's own sign-in in a terminal (it asks for a choice and a key there). Log out runs `opencode auth logout` for
//! one saved login. The provider keys on the Providers page are separate: they live in the key files (providers.rs),
//! which OpenCode reads through its config.
use serde_json::{json, Value};
use std::process::{Command, Stdio};

type R<T> = Result<T, String>;

/// Whether OpenCode is installed, and each saved login: its integration, its credential id and label.
pub fn status() -> Value {
    let out = Command::new("opencode")
        .args(["auth", "list", "--standalone", "--format", "json"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output();
    let Ok(out) = out else {
        return json!({ "installed": false, "connections": [] });
    };
    let list: Value = serde_json::from_slice(&out.stdout).unwrap_or(json!([]));
    let mut connections = Vec::new();
    for integration in list.as_array().into_iter().flatten() {
        for c in integration["connections"].as_array().into_iter().flatten() {
            connections.push(json!({
                "target": integration["id"],
                "name": integration["name"],
                "credential": c["id"],
                "label": c["label"],
            }));
        }
    }
    json!({ "installed": true, "connections": connections })
}

/// A word from the page that goes on a command line: no flags, no spaces.
fn word(s: &str) -> R<&str> {
    if s.is_empty() || s.starts_with('-') || s.contains(char::is_whitespace) {
        return Err("not a valid OpenCode login".into());
    }
    Ok(s)
}

/// Log out of one saved login.
pub fn logout(target: &str, credential: &str) -> R<()> {
    let out = Command::new("opencode")
        .args(["auth", "logout", "--standalone", word(target)?, word(credential)?])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("opencode: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
}

/// Open a terminal running OpenCode's sign-in. It runs on its own; the owner chooses and signs in there.
pub fn login() -> R<()> {
    Command::new("kitty")
        .args(["--title", "Sign in to OpenCode", "opencode", "auth", "login"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("kitty: {e}"))
}
