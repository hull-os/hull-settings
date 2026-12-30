//! Usage page: how much of each outside service's allowance is used (~/system/docs/settings-app.md → Usage).
//! Local files only, no network and no sign-in tokens:
//! - Supabase (only where configured): the transfer meters the planner and the job-search harness keep
//!   (`db-usage.json`: bytes and queries per month and per tool). Supabase's own count (its usage page) is the one that
//!   bills; the button opens it. It is opt-in: the usage page's address is one line in
//!   `~/.local/share/personal-calendar/supabase-usage-url`, a private file (never in a repo). No file, no Supabase
//!   panel, button or search entry: a machine on its own local database has nothing to show.
//! - Claude: the usage ledger (`usage now --json`, ~/system docs/orchestration.md → 1): every Claude surface (the CLI
//!   logins and both desktop apps; the page shows one panel per account), with its windows, resets, whether it can take work and how old the reading is. The weekly
//!   chart needs history, so each desktop app's plan-usage samples come too (the ledger has the latest only).
//! - Free cloud models (Groq, Gemini): what the local agent sent each model (requests and tokens by hour and day) and
//!   the provider's own limits and what's left, from its rate-limit headers (`~/.local/state/agent/cloud-usage.json`,
//!   written by the agent service: ~/system/docs/local-agent.md → Backends).
//! The page works out cycles, ages and reset times (the Rust side has no date library).
use crate::exec::{home, run, run_logged};
use serde_json::{json, Value};
use std::path::PathBuf;

/// Where the owner's Supabase usage page address lives (one line). Its presence turns the Supabase panel on.
const SUPABASE_URL_FILE: &str = ".local/share/personal-calendar/supabase-usage-url";
const SUPABASE_FREE_EGRESS: u64 = 5 * 1024 * 1024 * 1024;
/// The organisation's billing cycle starts on this day of the month (its usage page: "20 Nov 2026 - 20 Dec 2026").
const SUPABASE_CYCLE_DAY: u32 = 20;

fn read_json(path: &PathBuf) -> Value {
    std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
}

/// The Supabase usage page's address, if this machine is set up for Supabase (an https URL on one line).
fn supabase_url() -> Option<String> {
    let url = std::fs::read_to_string(home().join(SUPABASE_URL_FILE)).ok()?.trim().to_string();
    url.starts_with("https://").then_some(url)
}

fn state_home() -> PathBuf {
    std::env::var("XDG_STATE_HOME").map(PathBuf::from).unwrap_or_else(|_| home().join(".local/state"))
}

pub fn get() -> Value {
    let h = home();
    let meters = [
        ("Planner", ".local/share/personal-calendar/db-usage.json"),
        ("Job search", ".local/share/application-harness/db-usage.json"),
    ];
    let supabase = supabase_url().map(|dashboard| {
        let apps: Vec<Value> = meters
            .iter()
            .map(|(name, path)| json!({ "name": name, "months": read_json(&h.join(path)) }))
            .collect();
        json!({ "apps": apps, "limit": SUPABASE_FREE_EGRESS, "dashboard": dashboard, "cycle_day": SUPABASE_CYCLE_DAY })
    });

    // the ledger's readings: every surface (Claude accounts, free cloud models, local) with its windows and state
    let ledger = run(&h.join(".local/bin/usage").to_string_lossy(), &["now", "--json"])
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .map(|v| v["surfaces"].clone())
        .unwrap_or(Value::Null);

    // each desktop app's samples [{t: ms, org, u: {fh, sd}}], oldest first (~500 each, 40 KB), for the weekly charts
    let mut desktop: Vec<Value> = Vec::new();
    for dir in [".config/Claude", ".config/Claude-personal"] {
        if let Some(xs) = read_json(&h.join(dir).join("plan-usage-history.json"))["samples"].as_array() {
            desktop.extend(xs.iter().cloned());
        }
    }
    desktop.sort_by_key(|s| s["t"].as_i64().unwrap_or(0));

    // the agent's cloud models: { "groq:openai/gpt-oss-120b": {provider, model, hours, days, limits?, last} }
    let cloud = read_json(&state_home().join("agent/cloud-usage.json"))["models"].clone();

    json!({
        "cloud": cloud,
        "supabase": supabase,
        "claude": { "surfaces": ledger, "desktop": desktop },
    })
}

/// Open Supabase's own usage page (the billed numbers) in the browser. Only where it's configured (see the top).
pub fn open_supabase() -> Result<(), String> {
    let url = supabase_url().ok_or("Supabase usage isn't set up on this machine")?;
    run_logged("xdg-open", &[url.as_str()]).map(|_| ())
}
