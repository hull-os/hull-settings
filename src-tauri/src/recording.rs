//! Recording & Streaming page: OBS through `obs-ctl` (nixos/pkgs/obs-mcp, docs/obs.md). The page never configures devices
//! (that is Mic & Camera); it shows what is produced and where it goes. The stream key is write-only: it is passed to OBS on
//! stdin-free argv for one call, never logged and never read back (`obs-ctl page` only says whether one is saved).
use crate::exec::{log_action, run};
use serde_json::Value;

fn ctl(args: &[&str]) -> Result<Value, String> {
    let text = run("obs-ctl", args).map_err(|e| {
        // obs-ctl prints {"error": "..."} on failure
        serde_json::from_str::<Value>(&e).ok().and_then(|v| v["error"].as_str().map(String::from)).unwrap_or(e)
    })?;
    serde_json::from_str(text.trim()).map_err(|e| format!("obs-ctl: {e}"))
}

pub fn get() -> Result<Value, String> {
    ctl(&["page"])
}

/// A change from the page: `name` and `args` as `obs-ctl act` takes them.
pub fn act(name: &str, args: &Value) -> Result<(), String> {
    let json = args.to_string();
    let r = ctl(&["act", name, &json]).map(|_| ());
    // the stream key must not reach the action log
    let shown = if name == "stream-settings" { "(stream settings)".to_string() } else { json };
    match &r {
        Ok(()) => log_action("obs-ctl", &["act", name, &shown], true, ""),
        Err(e) => log_action("obs-ctl", &["act", name, &shown], false, e),
    }
    r
}

/// Recording: start, stop, pause-toggle. Starting can take a while (OBS may have to launch).
pub fn record(what: &str) -> Result<Value, String> {
    if !["start", "stop", "toggle", "pause-toggle"].contains(&what) {
        return Err(format!("unknown record action {what}"));
    }
    let r = ctl(&["record", what]);
    log_action("obs-ctl", &["record", what], r.is_ok(), &r.as_ref().err().cloned().unwrap_or_default());
    r
}

/// Start OBS (hidden) so the page has something to show.
pub fn launch() -> Result<Value, String> {
    let r = ctl(&["launch"]);
    log_action("obs-ctl", &["launch"], r.is_ok(), "");
    r
}

/// OBS's own window (Advanced).
pub fn show() -> Result<Value, String> {
    ctl(&["show"])
}
