//! Mic & Camera page: what captures you. Microphones come from `audio.rs` (wpctl sources); their live level is
//! read by a `pw-cat --record` per mic while the page polls. Cameras are the v4l2 capture nodes in sysfs; the
//! preview is an `ffmpeg` turning the camera into a stream of small JPEGs. Who is capturing right now comes from
//! PipeWire (`pw-dump`: capture streams and what they are linked to) and, for cameras opened directly (OBS),
//! from the open files in /proc.
//!
//! Meters and the preview only run while the page asks for them: if nobody polls for 3 s, they are stopped.
//! The default camera has no system-wide setting in v4l2: it is kept in ~/.config/settings-app/camera.json
//! (for OBS and other pages to read) and, if PipeWire has a node for it, also made PipeWire's default.
use crate::audio;
use crate::exec::{home, log_action, path_env, run, run_quiet};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

/// Our own capture stream's node name, so the meters don't list Settings as "using the mic".
const METER_NODE: &str = "settings-level-meter";

// ---------------------------------------------------------------- cameras

fn read(p: &str) -> String {
    std::fs::read_to_string(p).unwrap_or_default().trim().to_string()
}

/// v4l2 capture devices: `[{device: "/dev/video0", id: "/dev/v4l/by-id/…", name}]`. A webcam usually has
/// two nodes (video + metadata); only interface index 0 is the picture.
fn cameras() -> Vec<Value> {
    let by_id: HashMap<String, String> = std::fs::read_dir("/dev/v4l/by-id")
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let dev = std::fs::canonicalize(e.path()).ok()?.to_string_lossy().to_string();
            Some((dev, e.path().to_string_lossy().to_string()))
        })
        .collect();
    let mut nodes: Vec<String> = std::fs::read_dir("/sys/class/video4linux")
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.starts_with("video"))
        .collect();
    nodes.sort_by_key(|n| n[5..].parse::<u32>().unwrap_or(u32::MAX));
    nodes
        .into_iter()
        .filter(|n| matches!(read(&format!("/sys/class/video4linux/{n}/index")).as_str(), "" | "0"))
        .map(|n| {
            let device = format!("/dev/{n}");
            let name = read(&format!("/sys/class/video4linux/{n}/name"));
            let id = by_id.get(&device).cloned().unwrap_or_else(|| device.clone());
            json!({ "device": device, "id": id, "name": if name.is_empty() { n.clone() } else { name } })
        })
        .collect()
}

fn camera_file() -> std::path::PathBuf {
    home().join(".config/settings-app/camera.json")
}

/// The chosen camera's stable id (`/dev/v4l/by-id/…`, or `/dev/videoN` if it has none).
fn default_camera() -> Option<String> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(camera_file()).ok()?).ok()?;
    v["default"].as_str().map(String::from)
}

pub fn set_default_camera(id: &str) -> Result<(), String> {
    let cams = cameras();
    let cam = cams.iter().find(|c| c["id"] == id || c["device"] == id).ok_or(format!("no camera {id}"))?;
    let file = camera_file();
    let _ = std::fs::create_dir_all(file.parent().unwrap());
    let body = json!({ "default": cam["id"], "device": cam["device"], "name": cam["name"] });
    std::fs::write(&file, serde_json::to_string_pretty(&body).unwrap()).map_err(|e| e.to_string())?;
    log_action("set-default-camera", &[cam["id"].as_str().unwrap_or("")], true, "");
    // PipeWire's default video source too, when it has a node for this camera (best effort)
    let dev = cam["device"].as_str().unwrap_or("");
    if let Some(node) = pw_nodes().iter().find(|n| n.class == "Video/Source" && n.props["api.v4l2.path"] == dev) {
        let id = node.id.to_string();
        let r = run("wpctl", &["set-default", &id]);
        log_action("wpctl", &["set-default", &id], r.is_ok(), &r.clone().unwrap_or_else(|e| e));
    }
    Ok(())
}

// ---------------------------------------------------------------- who is capturing

struct PwNode {
    id: u64,
    class: String,
    props: Value,
}

fn pw_dump() -> Vec<Value> {
    serde_json::from_str(&run_quiet("pw-dump", &[])).unwrap_or_default()
}

fn pw_nodes() -> Vec<PwNode> {
    nodes_of(&pw_dump())
}

fn nodes_of(dump: &[Value]) -> Vec<PwNode> {
    dump.iter()
        .filter(|o| o["type"] == "PipeWire:Interface:Node")
        .map(|o| PwNode {
            id: o["id"].as_u64().unwrap_or(0),
            class: o["info"]["props"]["media.class"].as_str().unwrap_or("").to_string(),
            props: o["info"]["props"].clone(),
        })
        .collect()
}

/// A readable app name: "OBS", or a process name without Nix's `.x-wrapped`.
fn app_name(props: &Value, fallback: &str) -> String {
    let raw = props["application.name"]
        .as_str()
        .or(props["application.process.binary"].as_str())
        .or(props["node.name"].as_str())
        .unwrap_or(fallback);
    clean_name(raw)
}

fn clean_name(raw: &str) -> String {
    let s = raw.trim_start_matches('.');
    s.strip_suffix("-wrapped").unwrap_or(s).to_string()
}

/// Apps capturing a mic or a camera now: `[{app, kind: "mic"|"camera", device}]`. A capture stream linked to a
/// sink's monitor (recording what you hear) is not a mic; a screen-cast source is not a camera.
fn users(cams: &[Value], preview_pid: Option<u32>) -> Vec<Value> {
    let dump = pw_dump();
    let nodes = nodes_of(&dump);
    let by_id: HashMap<u64, &PwNode> = nodes.iter().map(|n| (n.id, n)).collect();
    let mut out: Vec<Value> = vec![];
    let mut add = |app: String, kind: &str, device: String| {
        let v = json!({ "app": app, "kind": kind, "device": device });
        if !out.contains(&v) {
            out.push(v);
        }
    };
    for link in dump.iter().filter(|o| o["type"] == "PipeWire:Interface:Link") {
        let (Some(src), Some(dst)) = (link["info"]["output-node-id"].as_u64(), link["info"]["input-node-id"].as_u64()) else { continue };
        let (Some(src), Some(dst)) = (by_id.get(&src), by_id.get(&dst)) else { continue };
        if dst.props["node.name"] == METER_NODE {
            continue;
        }
        let device = src.props["node.description"].as_str().or(src.props["node.nick"].as_str()).unwrap_or("").to_string();
        if dst.class == "Stream/Input/Audio" && src.class == "Audio/Source" {
            add(app_name(&dst.props, "an app"), "mic", device);
        } else if dst.class == "Stream/Input/Video" && src.class == "Video/Source" && src.props["api.v4l2.path"].is_string() {
            add(app_name(&dst.props, "an app"), "camera", device);
        }
    }
    // Cameras opened directly (OBS's v4l2 source, ffmpeg …): any process holding /dev/videoN open.
    let devs: HashMap<String, String> = cams.iter().map(|c| (c["device"].as_str().unwrap_or("").to_string(), c["name"].as_str().unwrap_or("").to_string())).collect();
    if !devs.is_empty() {
        for p in std::fs::read_dir("/proc").into_iter().flatten().flatten() {
            let Ok(pid) = p.file_name().to_string_lossy().parse::<u32>() else { continue };
            if Some(pid) == preview_pid || pid == std::process::id() {
                continue;
            }
            for fd in std::fs::read_dir(p.path().join("fd")).into_iter().flatten().flatten() {
                let Ok(target) = std::fs::read_link(fd.path()) else { continue };
                if let Some(name) = devs.get(target.to_string_lossy().as_ref()) {
                    add(clean_name(&read(&format!("/proc/{pid}/comm"))), "camera", name.clone());
                    break;
                }
            }
        }
    }
    out
}

// ---------------------------------------------------------------- page data

pub fn get() -> Result<Value, String> {
    let a = audio::get()?;
    let cams = cameras();
    let def = default_camera();
    let cams: Vec<Value> = cams
        .into_iter()
        .map(|mut c| {
            c["default"] = json!(def.as_deref().is_some_and(|d| c["id"] == d || c["device"] == d));
            c
        })
        .collect();
    let preview = preview_lock().as_ref().map(|p| p.child.id());
    let users = users(&cams, preview);
    Ok(json!({ "mics": a["sources"], "cameras": cams, "users": users }))
}

// ---------------------------------------------------------------- level meters

struct Meter {
    child: Child,
    peak: Arc<AtomicU32>,    // highest level (0–100) since the last read
    // ms since `started` (+1, so 0 = never) when audio last arrived / when a sample other than exact zero last did
    last_chunk: Arc<AtomicU64>,
    last_sound: Arc<AtomicU64>,
    started: Instant,
    seen: AtomicU64,      // last_chunk at the page's previous read, and the level it got then: a read that falls
    seen_level: AtomicU32, // between two chunks repeats that level instead of dropping to 0
}

impl Drop for Meter {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn meters() -> &'static Mutex<HashMap<u32, Meter>> {
    static M: OnceLock<Mutex<HashMap<u32, Meter>>> = OnceLock::new();
    M.get_or_init(Default::default)
}

/// When the page last asked for levels or a frame; the watchdog stops everything after 3 s of silence.
fn last_poll() -> &'static Mutex<Instant> {
    static L: OnceLock<Mutex<Instant>> = OnceLock::new();
    L.get_or_init(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(1));
            if last_poll().lock().unwrap().elapsed() > Duration::from_secs(3) {
                meters().lock().unwrap().clear();
                *preview_lock() = None;
            }
        });
        Mutex::new(Instant::now())
    })
}

fn touch() {
    *last_poll().lock().unwrap() = Instant::now();
}

/// A wpctl id's PipeWire node name (what pw-cat / pw-record take as --target).
fn node_name(id: u32) -> Result<String, String> {
    let info = run("wpctl", &["inspect", &id.to_string()])?;
    info.lines()
        .find_map(|l| l.trim_start_matches([' ', '*']).strip_prefix("node.name = "))
        .map(|s| s.trim_matches('"').to_string())
        .ok_or(format!("node {id} has no name"))
}

fn start_meter(id: u32) -> Result<Meter, String> {
    let name = node_name(id)?;
    let props = format!("{{ node.name = \"{METER_NODE}\" application.name = \"Settings\" node.dont-reconnect = true }}");
    let mut child = Command::new("pw-cat")
        .args(["--record", "--raw", "--target", &name, "--format", "s16", "--rate", "16000", "--channels", "1", "--latency", "40ms", "-P", &props, "-"])
        .env("PATH", path_env())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("pw-cat: {e}"))?;
    let peak = Arc::new(AtomicU32::new(0));
    let (last_chunk, last_sound) = (Arc::new(AtomicU64::new(0)), Arc::new(AtomicU64::new(0)));
    let (mut out, p, c, h) = (child.stdout.take().unwrap(), peak.clone(), last_chunk.clone(), last_sound.clone());
    let started = Instant::now();
    std::thread::spawn(move || {
        let mut buf = [0u8; 1280]; // 40 ms of 16 kHz mono s16
        while let Ok(n) = out.read(&mut buf) {
            if n == 0 {
                break;
            }
            let max = buf[..n & !1].chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]]).unsigned_abs()).max().unwrap_or(0);
            // dBFS over the last -60 dB, as 0–100
            let db = 20.0 * ((max.max(1) as f64) / 32768.0).log10();
            let level = (((db + 60.0) / 60.0).clamp(0.0, 1.0) * 100.0).round() as u32;
            p.fetch_max(level, Ordering::Relaxed);
            let now = started.elapsed().as_millis() as u64 + 1;
            c.store(now, Ordering::Relaxed);
            if max > 0 {
                h.store(now, Ordering::Relaxed);
            }
        }
    });
    Ok(Meter { child, peak, last_chunk, last_sound, started, seen: AtomicU64::new(0), seen_level: AtomicU32::new(0) })
}

/// Read each of these mics' meters (starting one for an id not yet metered, stopping the others): `f` turns a
/// meter into its JSON.
fn read_meters(ids: &[u32], f: impl Fn(&Meter) -> Value) -> Value {
    touch();
    let mut m = meters().lock().unwrap();
    m.retain(|id, meter| ids.contains(id) && matches!(meter.child.try_wait(), Ok(None)));
    let mut out = serde_json::Map::new();
    for &id in ids {
        if !m.contains_key(&id) {
            match start_meter(id) {
                Ok(meter) => drop(m.insert(id, meter)),
                Err(_) => continue,
            }
        }
        out.insert(id.to_string(), f(&m[&id]));
    }
    Value::Object(out)
}

/// Live levels of these mics (wpctl ids) since the last call: `{ "56": 42, … }` (the outside door's readMicLevels).
pub fn levels(ids: &[u32]) -> Value {
    read_meters(ids, |m| json!(m.peak.swap(0, Ordering::Relaxed)))
}

/// The page's meters: each mic's level since the last call and whether its link carries sound:
/// `{ "56": { "level": 42, "link": "ok" | "zeros" | "none" } }`. "zeros": audio arrives but every sample is exactly
/// zero (a Bluetooth headset's mic link that never opened: 2026-12-23, an Intel adapter with USB autosuspend on);
/// "none": nothing arrives at all. Both judged over the last second, not since the last read: audio comes in chunks,
/// and a page polling faster than they arrive would otherwise see gaps that aren't there. A quiet room is "ok":
/// real mics hiss.
pub fn meter(ids: &[u32]) -> Value {
    const WINDOW: u64 = 1000;
    read_meters(ids, |m| {
        let chunk_now = m.last_chunk.load(Ordering::Relaxed);
        let level = if m.seen.swap(chunk_now, Ordering::Relaxed) == chunk_now {
            m.seen_level.load(Ordering::Relaxed)
        } else {
            let l = m.peak.swap(0, Ordering::Relaxed);
            m.seen_level.store(l, Ordering::Relaxed);
            l
        };
        let now = m.started.elapsed().as_millis() as u64 + 1;
        let stale = |t: u64| now.saturating_sub(t) > WINDOW; // 0 (never) counts as stale once past the window
        let (chunk, sound) = (m.last_chunk.load(Ordering::Relaxed), m.last_sound.load(Ordering::Relaxed));
        let link = if now <= WINDOW || !stale(sound) {
            "ok" // still starting, or sound within the last second
        } else if stale(chunk) {
            "none"
        } else {
            "zeros"
        };
        json!({ "level": level, "link": link })
    })
}

// ---------------------------------------------------------------- mic test

/// Where the last test recording is kept (one at a time; played back by `play_test`).
fn test_path() -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("XDG_RUNTIME_DIR").unwrap_or_else(|_| "/tmp".into())).join("settings-mic-test.wav")
}

/// Record `seconds` (1–15) from this mic, then say what it heard: `{ text, seconds, peak (0–100), silent (share of
/// samples that are exact zeros, 0–1) }`. The words come from `ui-listen --file` (whisper on this machine, with the
/// system's word list: ~/system docs/ui-library.md → Voice), so the test hears what the Assistant would.
pub fn test(id: u32, seconds: u32) -> Result<Value, String> {
    let seconds = seconds.clamp(1, 15);
    let name = node_name(id)?;
    let path = test_path();
    let _ = std::fs::remove_file(&path);
    let file = path.to_string_lossy().to_string();
    let secs = seconds.to_string();
    let status = Command::new("timeout")
        .args(["-s", "INT", &secs, "pw-record", "--target", &name, "--rate", "16000", "--channels", "1", "--format", "s16", &file])
        .env("PATH", path_env())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("pw-record: {e}"))?;
    // timeout's own exit (124) is the normal end; anything else with no file is a failure
    let bytes = std::fs::read(&path).map_err(|_| format!("the recording failed (pw-record exited {status})"))?;
    let samples: Vec<i16> = bytes.get(44..).unwrap_or(&[]).chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]])).collect();
    if samples.is_empty() {
        return Ok(json!({ "text": "", "seconds": 0, "peak": 0, "silent": 1.0 }));
    }
    let max = samples.iter().map(|s| s.unsigned_abs()).max().unwrap_or(0);
    let db = 20.0 * ((max.max(1) as f64) / 32768.0).log10();
    let peak = (((db + 60.0) / 60.0).clamp(0.0, 1.0) * 100.0).round() as u32;
    let silent = samples.iter().filter(|&&s| s == 0).count() as f64 / samples.len() as f64;
    let listen = home().join(".config/ui/components/ui-listen");
    let text = Command::new(&listen)
        .args(["--file", &file])
        .env("PATH", path_env())
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .map_err(|e| format!("ui-listen: {e}"))?;
    // what was said stays out of the log: only that a test ran, and how loud
    log_action("mic-test", &[&name, &secs], !text.is_empty(), &format!("peak {peak}, silent {:.0}%, {} words", silent * 100.0, text.split_whitespace().count()));
    Ok(json!({ "text": text, "seconds": samples.len() as f64 / 16000.0, "peak": peak, "silent": silent }))
}

/// Play the last test recording back (through the default output).
pub fn play_test() -> Result<(), String> {
    let path = test_path();
    if !path.exists() {
        return Err("nothing recorded yet".into());
    }
    Command::new("pw-play")
        .arg(&path)
        .env("PATH", path_env())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("pw-play: {e}"))
}

// ---------------------------------------------------------------- camera preview

struct Preview {
    child: Child,
    device: String,
    frame: Arc<Mutex<Option<Vec<u8>>>>,
    error: Arc<Mutex<String>>,
    ended: Option<Instant>,
}

impl Drop for Preview {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn preview_lock() -> std::sync::MutexGuard<'static, Option<Preview>> {
    static P: OnceLock<Mutex<Option<Preview>>> = OnceLock::new();
    P.get_or_init(Default::default).lock().unwrap()
}

fn start_preview(device: &str) -> Result<Preview, String> {
    let mut child = Command::new("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-f", "v4l2", "-i", device, "-vf", "scale=480:-2", "-r", "12", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "6", "-"])
        .env("PATH", path_env())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("ffmpeg: {e}"))?;
    let frame = Arc::new(Mutex::new(None));
    let error = Arc::new(Mutex::new(String::new()));
    let (mut out, f) = (child.stdout.take().unwrap(), frame.clone());
    std::thread::spawn(move || {
        // split the stream at JPEG end markers (FF D9); ffmpeg's frames carry no embedded thumbnails
        let (mut acc, mut buf) = (Vec::<u8>::new(), [0u8; 65536]);
        while let Ok(n) = out.read(&mut buf) {
            if n == 0 {
                break;
            }
            acc.extend_from_slice(&buf[..n]);
            while let Some(end) = acc.windows(2).position(|w| w == [0xFF, 0xD9]) {
                let jpeg: Vec<u8> = acc.drain(..end + 2).collect();
                if jpeg.starts_with(&[0xFF, 0xD8]) {
                    *f.lock().unwrap() = Some(jpeg);
                }
            }
        }
    });
    let (err, e) = (BufReader::new(child.stderr.take().unwrap()), error.clone());
    std::thread::spawn(move || {
        for line in err.lines().map_while(Result::ok) {
            *e.lock().unwrap() = line;
        }
    });
    Ok(Preview { child, device: device.to_string(), frame, error, ended: None })
}

/// The latest preview frame of a camera (`/dev/videoN`) as a data URL, starting its preview if needed:
/// `{ frame: "data:image/jpeg;base64,…" | null, error: "…" | null }`. Asking for another camera switches.
pub fn frame(device: &str) -> Result<Value, String> {
    if !cameras().iter().any(|c| c["device"] == device) {
        return Err(format!("no camera {device}"));
    }
    touch();
    let mut p = preview_lock();
    // a preview that failed (camera busy, unplugged) is retried after 5 s, not on every poll
    let restart = match p.as_mut() {
        Some(pv) if pv.device == device => {
            if pv.ended.is_none() && !matches!(pv.child.try_wait(), Ok(None)) {
                pv.ended = Some(Instant::now());
            }
            pv.ended.is_some_and(|t| t.elapsed() > Duration::from_secs(5))
        }
        _ => true,
    };
    if restart {
        *p = None;
        *p = Some(start_preview(device)?);
    }
    let pv = p.as_ref().unwrap();
    let frame = pv.frame.lock().unwrap().as_ref().map(|j| format!("data:image/jpeg;base64,{}", base64(j)));
    let error = pv.ended.map(|_| {
        let e = pv.error.lock().unwrap().clone();
        if e.is_empty() { "The camera stopped.".to_string() } else { e }
    });
    Ok(json!({ "frame": if error.is_some() { None } else { frame }, "error": error }))
}

/// Stop meters and preview now (page left).
pub fn stop() {
    meters().lock().unwrap().clear();
    *preview_lock() = None;
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            s.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    s
}
