//! Running the system tools. The React side never shells out: it calls the commands in lib.rs, which come here.
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

pub fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/root".into()))
}

/// The tools live in the system profile; an app started from Hyprland may not have it on PATH.
pub fn path_env() -> String {
    format!(
        "{}:/run/current-system/sw/bin:/run/wrappers/bin",
        std::env::var("PATH").unwrap_or_default()
    )
}

/// Remove terminal colour codes (ESC [ … letter) from tool output.
fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c == '\u{1b}' && it.peek() == Some(&'[') {
            it.next();
            while let Some(n) = it.next() {
                if n.is_ascii_alphabetic() {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Action log: every command a page runs (not the read-only status polls), with its exit status and output,
/// in ~/.local/state/settings-app/actions.log (rotated at 1 MB). stdin (Wi-Fi passwords) is never logged.
pub fn log_action(cmd: &str, args: &[&str], ok: bool, output: &str) {
    let dir = home().join(".local/state/settings-app");
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("actions.log");
    if std::fs::metadata(&path).map(|m| m.len() > 1_000_000).unwrap_or(false) {
        let _ = std::fs::rename(&path, dir.join("actions.log.1"));
    }
    let clean: String = strip_ansi(output).chars().take(4000).collect();
    let when = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let stamp = run_quiet("date", &["-d", &format!("@{when}"), "+%F %T"]);
    let line = format!("{} {} {} {}\n{}\n\n", stamp.trim(), if ok { "ok  " } else { "FAIL" }, cmd, args.join(" "), clean.trim_end());
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = f.write_all(line.as_bytes());
    }
}

/// Run `cmd args`, optionally feeding `stdin`. Ok(stdout) on exit 0, Err(message) otherwise.
pub fn run_in(cmd: &str, args: &[&str], stdin: Option<&str>) -> Result<String, String> {
    let mut c = Command::new(cmd);
    c.args(args)
        .env("PATH", path_env())
        .env("LC_ALL", "C")
        .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| format!("{cmd}: {e}"))?;
    if let (Some(text), Some(mut pipe)) = (stdin, child.stdin.take()) {
        let _ = pipe.write_all(text.as_bytes());
    }
    let out = child.wait_with_output().map_err(|e| format!("{cmd}: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if out.status.success() {
        Ok(stdout)
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() { stdout.trim().to_string() } else { err })
    }
}

pub fn run(cmd: &str, args: &[&str]) -> Result<String, String> {
    run_in(cmd, args, None)
}

/// `run`, and record it in the action log (for anything that changes state).
pub fn run_logged(cmd: &str, args: &[&str]) -> Result<String, String> {
    let r = run(cmd, args);
    match &r {
        Ok(out) => log_action(cmd, args, true, out),
        Err(e) => log_action(cmd, args, false, e),
    }
    r
}

/// Like `run`, but a missing tool or failure gives an empty string (for read-only status queries).
pub fn run_quiet(cmd: &str, args: &[&str]) -> String {
    run(cmd, args).unwrap_or_default()
}

/// Split an `nmcli -t` line on unescaped colons (`\:` is a literal colon, `\\` a backslash).
pub fn split_terse(line: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => {
                if let Some(n) = chars.next() {
                    out.last_mut().unwrap().push(n);
                }
            }
            ':' => out.push(String::new()),
            _ => out.last_mut().unwrap().push(c),
        }
    }
    out
}

/// A Bluetooth MAC address: six hex pairs.
pub fn is_mac(s: &str) -> bool {
    let p: Vec<&str> = s.split(':').collect();
    p.len() == 6 && p.iter().all(|x| x.len() == 2 && x.chars().all(|c| c.is_ascii_hexdigit()))
}
