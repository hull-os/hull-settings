//! Providers page: the API keys for the cloud models the agent uses (Groq, Gemini). Each provider's key is one line,
//! `VAR=key`, in its own file under `~/.local/share/local-agent/` (mode 600). The agent reads those files for its jobs;
//! this page writes them, and reads one only to test it. A key is never sent back to the page: the list says whether
//! a key is set, nothing more. The one exception to "only the agent opens key files" is this native window
//! (~/system docs/settings-app.md → Providers); the agent's own never-read rule still applies to every agent.
use crate::exec::home;
use serde_json::{json, Value};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};

type R<T> = Result<T, String>;

struct Provider {
    id: &'static str,
    name: &'static str,
    file: &'static str,
    var: &'static str,
    models_url: &'static str,
    /// The header prefix that carries the key on the models request.
    auth_prefix: &'static str,
    /// Where the owner gets a key (opened in the browser from the page).
    key_page: &'static str,
}

const PROVIDERS: &[Provider] = &[
    Provider {
        id: "groq",
        name: "Groq",
        file: "groq.env",
        var: "GROQ_API_KEY",
        models_url: "https://api.groq.com/openai/v1/models",
        auth_prefix: "Authorization: Bearer ",
        key_page: "https://console.groq.com/keys",
    },
    Provider {
        id: "gemini",
        name: "Gemini",
        file: "gemini.env",
        var: "GEMINI_API_KEY",
        models_url: "https://generativelanguage.googleapis.com/v1beta/models",
        auth_prefix: "x-goog-api-key: ",
        key_page: "https://aistudio.google.com/apikey",
    },
];

fn key_dir() -> PathBuf {
    home().join(".local/share/local-agent")
}

fn find(id: &str) -> R<&'static Provider> {
    PROVIDERS.iter().find(|p| p.id == id).ok_or_else(|| format!("no provider {id:?}"))
}

/// The key in a provider's file, if one is set. Never returned to the page.
fn read_key(p: &Provider) -> Option<String> {
    let text = std::fs::read_to_string(key_dir().join(p.file)).ok()?;
    text.lines().find_map(|line| {
        let (k, v) = line.split_once('=')?;
        let v = v.trim().trim_matches(|c| c == '\'' || c == '"');
        (k.trim() == p.var && !v.is_empty()).then(|| v.to_string())
    })
}

/// Rewrite a provider's file: its own line replaced (or removed when `key` is None), other lines kept, mode 600,
/// written to a temp file and renamed so a crash never leaves a half-written key.
fn write_key(p: &Provider, key: Option<&str>) -> R<()> {
    let dir = key_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(p.file);
    let mut lines: Vec<String> = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .lines()
        .filter(|l| l.split_once('=').map(|(k, _)| k.trim() != p.var).unwrap_or(true))
        .map(str::to_string)
        .collect();
    if let Some(k) = key {
        lines.push(format!("{}={}", p.var, k));
    }
    let body = lines.join("\n") + "\n";
    let tmp = dir.join(format!(".{}.tmp", p.file));
    {
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        f.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

/// Every provider: its name, whether a key is set, and where to get one. No key material.
pub fn get() -> Value {
    let list: Vec<Value> = PROVIDERS
        .iter()
        .map(|p| json!({"id": p.id, "name": p.name, "set": read_key(p).is_some(), "key_page": p.key_page}))
        .collect();
    json!({ "providers": list })
}

/// Save a key. It must be one token (no spaces or line breaks); the key itself is never echoed in an error.
pub fn set(id: &str, key: &str) -> R<()> {
    let p = find(id)?;
    let key = key.trim();
    if key.is_empty() || key.contains(char::is_whitespace) {
        return Err("a key is one line with no spaces".into());
    }
    write_key(p, Some(key))?;
    sync_opencode_config()
}

/// OpenCode's name for a provider in our table (its Gemini provider is `google`).
fn opencode_name(p: &Provider) -> &'static str {
    match p.id {
        "gemini" => "google",
        other => other,
    }
}

fn opencode_config_path() -> PathBuf {
    match std::env::var("XDG_CONFIG_HOME") {
        Ok(d) if !d.is_empty() => PathBuf::from(d).join("opencode/opencode.json"),
        _ => home().join(".config/opencode/opencode.json"),
    }
}

/// OpenCode's own config, for every terminal session: each provider's built-in entry gets `options.apiKey` pointing
/// at its key file (`{file:/abs/path}`, tested in OpenCode 2.3.0). Other settings and providers are kept. A config that
/// is not valid JSON is left as it is.
pub fn sync_opencode_config() -> R<()> {
    let path = opencode_config_path();
    let mut cfg: Value = match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).map_err(|_| {
            format!("{} is not valid JSON, so it was left as it is. Fix it, then save the key again.", path.display())
        })?,
        Err(_) => json!({ "$schema": "https://opencode.ai/config.json" }),
    };
    let root = cfg.as_object_mut().ok_or("the OpenCode config is not a JSON object")?;
    let providers = root
        .entry("provider")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or("the OpenCode config's provider entry is not an object")?;
    for p in PROVIDERS {
        let entry = providers
            .entry(opencode_name(p))
            .or_insert_with(|| json!({}))
            .as_object_mut()
            .ok_or("an OpenCode provider entry is not an object")?;
        let options = entry
            .entry("options")
            .or_insert_with(|| json!({}))
            .as_object_mut()
            .ok_or("an OpenCode provider's options are not an object")?;
        if read_key(p).is_some() {
            options.insert("apiKey".into(), json!(format!("{{file:{}}}", key_dir().join(p.file).display())));
        } else {
            options.remove("apiKey");
        }
    }
    let body = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())? + "\n";
    std::fs::create_dir_all(path.parent().ok_or("no config folder")?).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, body).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

/// Remove a provider's key.
pub fn remove(id: &str) -> R<()> {
    write_key(find(id)?, None)?;
    sync_opencode_config()
}

/// Test a saved key with one call to the provider's model list. The key goes to curl on stdin (never on its command
/// line, where `ps` would show it). Returns the HTTP status: 200 means the key works.
pub fn test(id: &str) -> R<Value> {
    let p = find(id)?;
    let key = read_key(p).ok_or("no key is saved for this provider")?;
    let mut child = Command::new("curl")
        .args(["-sS", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "15", "-H", "@-", p.models_url])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("curl: {e}"))?;
    {
        let mut stdin = child.stdin.take().ok_or("curl: no stdin")?;
        stdin
            .write_all(format!("{}{}\n", p.auth_prefix, key).as_bytes())
            .map_err(|e| e.to_string())?;
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        // curl's message names the address and the failure, never the header it was given
        return Err(format!("could not reach {}: {}", p.name, String::from_utf8_lossy(&out.stderr).trim()));
    }
    let code = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Ok(json!({ "status": code, "ok": code == "200" }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One test, so the HOME it sets is never raced by another test.
    #[test]
    fn keys_file_round_trip() {
        let _env = crate::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let dir = std::env::temp_dir().join(format!("providers-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("HOME", &dir);
        std::env::set_var("XDG_CONFIG_HOME", dir.join("config"));
        let cfg_path = dir.join("config/opencode/opencode.json");
        std::fs::create_dir_all(cfg_path.parent().unwrap()).unwrap();
        std::fs::write(&cfg_path, r#"{"theme":"keep","provider":{"other":{"options":{"baseURL":"x"}}}}"#).unwrap();

        // a key file with another provider's line, which must survive
        std::fs::create_dir_all(key_dir()).unwrap();
        std::fs::write(key_dir().join("groq.env"), "OTHER=keep\n").unwrap();

        assert!(!get()["providers"][0]["set"].as_bool().unwrap());
        assert!(set("groq", "gsk_test_value").is_ok());
        assert!(get()["providers"][0]["set"].as_bool().unwrap());
        assert_eq!(read_key(find("groq").unwrap()).as_deref(), Some("gsk_test_value"));
        let text = std::fs::read_to_string(key_dir().join("groq.env")).unwrap();
        assert!(text.contains("OTHER=keep"));
        assert!(text.contains("GROQ_API_KEY=gsk_test_value"));
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(key_dir().join("groq.env")).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);

        // a key with a space is refused, and the list still shows the old state
        assert!(set("gemini", "has space").is_err());
        assert!(!get()["providers"][1]["set"].as_bool().unwrap());

        // remove: the key goes, the other line stays
        assert!(remove("groq").is_ok());
        assert!(!get()["providers"][0]["set"].as_bool().unwrap());
        let text = std::fs::read_to_string(key_dir().join("groq.env")).unwrap();
        assert!(text.contains("OTHER=keep") && !text.contains("gsk_test_value"));

        assert!(set("nope", "x").is_err());

        // OpenCode's config: the groq key file is referenced, other settings and providers kept
        assert!(set("groq", "gsk_again").is_ok());
        let cfg: Value = serde_json::from_str(&std::fs::read_to_string(&cfg_path).unwrap()).unwrap();
        let want = format!("{{file:{}}}", key_dir().join("groq.env").display());
        assert_eq!(cfg["provider"]["groq"]["options"]["apiKey"], json!(want));
        assert_eq!(cfg["theme"], json!("keep"));
        assert_eq!(cfg["provider"]["other"]["options"]["baseURL"], json!("x"));
        assert!(cfg["provider"]["google"]["options"].get("apiKey").is_none());
        assert!(remove("groq").is_ok());
        let cfg: Value = serde_json::from_str(&std::fs::read_to_string(&cfg_path).unwrap()).unwrap();
        assert!(cfg["provider"]["groq"]["options"].get("apiKey").is_none());
        assert_eq!(cfg["provider"]["other"]["options"]["baseURL"], json!("x"));

        // a config that is not JSON is never overwritten
        std::fs::write(&cfg_path, "{ not json").unwrap();
        assert!(set("groq", "gsk_third").is_err());
        assert_eq!(std::fs::read_to_string(&cfg_path).unwrap(), "{ not json");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
