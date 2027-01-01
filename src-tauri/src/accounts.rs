//! Claude sign-ins: add an account for both places it is used. It makes two folders (its Claude Code login folder,
//! and its desktop app's data folder), adds it to `accounts.toml` (the owner's file: `hull-accounts` and the usage
//! ledger read it, so the account's graph appears once its window has reported), then opens two windows where the
//! owner signs in: the Claude desktop app on its own data folder, and a terminal running `claude auth login` with
//! the account's `CLAUDE_CONFIG_DIR` (the same environment `claude-session` gives a non-default account).
//! Nothing here signs in, or reads or stores a token. See ~/system docs/claude.md → Accounts.
use crate::exec::home;
use serde_json::{json, Value};
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

type R<T> = Result<T, String>;

/// The accounts file: `HULL_ACCOUNTS` when set (tests), else the owner's `~/.config/hull/accounts.toml`.
fn accounts_file() -> PathBuf {
    std::env::var("HULL_ACCOUNTS").map(PathBuf::from).unwrap_or_else(|_| home().join(".config/hull/accounts.toml"))
}

/// The account key from a display name: lowercase letters and digits, other runs become one hyphen.
pub fn key_for(name: &str) -> R<String> {
    let mut key = String::new();
    for c in name.trim().to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            key.push(c);
        } else if !key.ends_with('-') {
            key.push('-');
        }
    }
    let key = key.trim_matches('-').to_string();
    if key.is_empty() || key.len() > 32 {
        return Err("an account name needs letters or digits (up to 32 characters)".into());
    }
    Ok(key)
}

/// A TOML basic string for a display name (quotes and backslashes escaped).
fn toml_string(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

/// `~/…` for a path under home, so the file reads the same on any machine.
fn tilde(p: &PathBuf) -> String {
    match p.strip_prefix(home()) {
        Ok(rest) => format!("~/{}", rest.display()),
        Err(_) => p.display().to_string(),
    }
}

/// Make the account's folders and its entry in the accounts file. Refuses a key that already exists. Returns the
/// key, the login folder and the desktop folder. Nothing is opened here.
pub fn add_entry(name: &str) -> R<(String, PathBuf, PathBuf)> {
    let name = name.trim();
    let key = key_for(name)?;
    let file = accounts_file();
    let existing = std::fs::read_to_string(&file).unwrap_or_default();
    if existing.contains(&format!("[accounts.{key}]")) {
        return Err(format!("an account named {key} already exists"));
    }
    let conf = home().join(format!(".claude-{key}"));
    let desk = home().join(format!(".config/Claude-{key}"));
    std::fs::create_dir_all(&conf).map_err(|e| format!("could not make {}: {e}", tilde(&conf)))?;
    std::fs::create_dir_all(&desk).map_err(|e| format!("could not make {}: {e}", tilde(&desk)))?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let block = format!(
        "\n[accounts.{key}]\nname    = {}\nconfig  = \"{}\"\ntmux    = \"claude-{key}\"\ndesktop = \"{}\"\n",
        toml_string(name),
        tilde(&conf),
        tilde(&desk),
    );
    let mut f = std::fs::OpenOptions::new()
        .append(true)
        .create(true)
        .open(&file)
        .map_err(|e| format!("could not open {}: {e}", tilde(&file)))?;
    f.write_all(block.as_bytes()).map_err(|e| e.to_string())?;
    Ok((key, conf, desk))
}

/// Open a window and forget it: the process runs on its own after the settings window has moved on.
fn open(program: &str, args: &[String]) -> R<()> {
    Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("{program}: {e}"))
}

/// Add a Claude sign-in: the entry and folders, then the desktop app and a terminal sign-in. A window that does not open
/// is reported; the account is still added, so it can be opened by hand.
pub fn add(name: &str) -> R<Value> {
    let (key, conf, desk) = add_entry(name)?;
    let desktop = open("claude-desktop", &[format!("--user-data-dir={}", desk.display())]);
    let terminal = open(
        "kitty",
        &[
            "--title".into(),
            format!("Sign in to Claude ({key})"),
            "env".into(),
            format!("CLAUDE_CONFIG_DIR={}", conf.display()),
            "claude".into(),
            "auth".into(),
            "login".into(),
        ],
    );
    let errors: Vec<String> = [desktop.as_ref().err(), terminal.as_ref().err()].into_iter().flatten().cloned().collect();
    Ok(json!({
        "key": key,
        "desktop_opened": desktop.is_ok(),
        "terminal_opened": terminal.is_ok(),
        "error": errors.join("; "),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_from_names() {
        assert_eq!(key_for("Work Account").unwrap(), "work-account");
        assert_eq!(key_for("  Dr. Who!! ").unwrap(), "dr-who");
        assert!(key_for("***").is_err());
    }

    /// One test, so the HOME and accounts file it sets are never raced by another test.
    #[test]
    fn adds_an_entry_and_refuses_a_duplicate() {
        let _env = crate::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let dir = std::env::temp_dir().join(format!("accounts-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("HOME", &dir);
        let file = dir.join("accounts.toml");
        std::env::set_var("HULL_ACCOUNTS", &file);
        std::fs::write(&file, "default = \"alex\"\n\n[accounts.alex]\nname = \"Alex\"\nconfig = \"~/.claude\"\n").unwrap();

        let (key, conf, desk) = add_entry("Team Two").unwrap();
        assert_eq!(key, "team-two");
        assert!(conf.is_dir() && desk.is_dir());
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("[accounts.alex]"), "the existing account is kept");
        assert!(text.contains("[accounts.team-two]"));
        assert!(text.contains("name    = \"Team Two\""));
        assert!(text.contains("config  = \"~/.claude-team-two\""));
        assert!(text.contains("desktop = \"~/.config/Claude-team-two\""));
        // the file still parses as TOML with both accounts
        let parsed: toml_check::Doc = toml_check::parse(&text);
        assert!(parsed.has("team-two") && parsed.has("alex"));

        assert!(add_entry("team two").is_err(), "the same key is refused");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// Tiny check that the written file still has each account's header line, without a TOML crate.
#[cfg(test)]
mod toml_check {
    pub struct Doc(Vec<String>);
    pub fn parse(text: &str) -> Doc {
        Doc(text.lines().filter_map(|l| l.strip_prefix("[accounts.").and_then(|r| r.strip_suffix(']')).map(str::to_string)).collect())
    }
    impl Doc {
        pub fn has(&self, key: &str) -> bool {
            self.0.iter().any(|k| k == key)
        }
    }
}
