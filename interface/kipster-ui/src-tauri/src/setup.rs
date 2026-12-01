//! First-run setup on this Mac: fetches a verified Node and the Kipster installer, then runs
//! `kipster setup check|fix <step>` and returns its JSON result to the interface.
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const NODE_VERSION: &str = "v26.10.0";
const NODE_SHA256: &str = "751fdf7439f115d87ee2a8f3f18c065b6151852068e3e666ac60ac2996f75ac9";
const NODE_SIZE: u64 = 58_175_384;
/// Progress of the running step, as `{ step, stage, percent, done, total, left, state }`.
const PROGRESS: &str = "setup-progress";
const CATALOG: &str = match option_env!("KIPSTER_SETUP_CATALOG") {
    Some(url) => url,
    None => "https://updates.kipster.app/v1/",
};
const STEPS: [&str; 5] = ["ai", "brew", "database", "backend", "restart"];

fn base(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("setup");
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}

fn channel(app: &AppHandle) -> &'static str {
    let version = app.package_info().version.to_string();
    if option_env!("KIPSTER_SETUP_CATALOG").is_some() || version.contains("-next.") {
        "next"
    } else {
        "stable"
    }
}

fn run(program: &str, args: &[&str], cwd: Option<&Path>) -> Result<String, String> {
    let mut command = Command::new(program);
    command.args(args);
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    let output = command
        .output()
        .map_err(|error| format!("{program} could not start: {error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        return Err(format!("{program} failed: {}", detail.trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn sha256(path: &Path) -> Result<String, String> {
    let out = run("/usr/bin/shasum", &["-a", "256", &path.to_string_lossy()], None)?;
    Ok(out.split_whitespace().next().unwrap_or_default().to_string())
}

fn host(url: &str) -> String {
    tauri::Url::parse(url)
        .ok()
        .and_then(|url| {
            let host = url.host_str()?.to_string();
            Some(url.port().map_or(host.clone(), |port| format!("{host}:{port}")))
        })
        .unwrap_or_else(|| url.to_string())
}

/// Says why curl could not fetch `url`: the Mac is offline, or that server has a problem.
fn unreachable(url: &str, what: &str, detail: &str) -> String {
    let server = host(url);
    if let Some(status) = detail.split("returned error: ").nth(1).and_then(|rest| rest.split_whitespace().next()) {
        return format!("{server} answered, but could not send {what} (HTTP {status}). Try again in a few minutes.");
    }
    let online = ["https://www.apple.com", "https://github.com"]
        .iter()
        .any(|site| run("/usr/bin/curl", &["-sS", "-I", "-o", "/dev/null", "--max-time", "8", site], None).is_ok());
    if online {
        format!("{server} is not answering, so Kipster could not get {what}. Your internet works. Try again in a few minutes.")
    } else {
        format!("This Mac is offline, so Kipster could not get {what} from {server}. Connect to the internet, then check again.")
    }
}

/// Downloads `url` to `file`, reports the bytes as they arrive and checks its SHA-256 before anything uses it.
fn download(app: &AppHandle, step: &str, url: &str, file: &Path, size: u64, expected: &str, what: &str) -> Result<(), String> {
    let _ = fs::remove_file(file);
    let mut curl = Command::new("/usr/bin/curl")
        .args(["-fsSL", "--connect-timeout", "20", "--speed-limit", "1", "--speed-time", "60", "--retry", "2", "-o"])
        .arg(file)
        .arg(url)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("curl could not start: {error}"))?;
    let (mut last, mut seen) = (0, Instant::now());
    let status = loop {
        if let Some(status) = curl.try_wait().map_err(|error| error.to_string())? {
            break status;
        }
        std::thread::sleep(Duration::from_millis(250));
        let done = fs::metadata(file).map_or(0, |info| info.len()).min(size);
        if done != last {
            (last, seen) = (done, Instant::now());
        }
        let mut event = serde_json::json!({ "step": step, "stage": step, "percent": done * 90 / size, "done": done, "total": size, "left": size - done });
        if seen.elapsed() > Duration::from_secs(30) {
            event["state"] = "slow".into();
        }
        let _ = app.emit(PROGRESS, event);
    };
    if !status.success() {
        let mut detail = String::new();
        if let Some(mut stderr) = curl.stderr.take() {
            let _ = stderr.read_to_string(&mut detail);
        }
        return Err(unreachable(url, what, &detail));
    }
    if sha256(file)? != expected {
        let _ = fs::remove_file(file);
        return Err(format!("{what} from {} did not match its checksum. Check again to download it once more.", host(url)));
    }
    Ok(())
}

fn extract(archive: &Path, into: &Path) -> Result<(), String> {
    if into.exists() {
        fs::remove_dir_all(into).map_err(|error| error.to_string())?;
    }
    fs::create_dir_all(into).map_err(|error| error.to_string())?;
    run(
        "/usr/bin/tar",
        &["-xzf", &archive.to_string_lossy(), "-C", &into.to_string_lossy(), "--strip-components", "1"],
        None,
    )?;
    Ok(())
}

fn node(app: &AppHandle, dir: &Path) -> Result<PathBuf, String> {
    let home = dir.join("node");
    let binary = home.join("bin/node");
    if binary.exists() && run(&binary.to_string_lossy(), &["--version"], None).ok().as_deref() == Some(NODE_VERSION) {
        return Ok(binary);
    }
    let archive = dir.join("node.tar.gz");
    let url = format!("https://nodejs.org/dist/{NODE_VERSION}/node-{NODE_VERSION}-darwin-arm64.tar.gz");
    download(app, "node", &url, &archive, NODE_SIZE, NODE_SHA256, "Node")?;
    extract(&archive, &home)?;
    let _ = fs::remove_file(archive);
    Ok(binary)
}

fn installer(app: &AppHandle, dir: &Path) -> Result<PathBuf, String> {
    let catalog_url = format!("{CATALOG}{}.json", channel(app));
    let text = run("/usr/bin/curl", &["-fsSL", "--max-time", "30", &catalog_url], None)
        .map_err(|detail| unreachable(&catalog_url, "the Kipster release list", &detail))?;
    let catalog: serde_json::Value = serde_json::from_str(&text)
        .map_err(|_| format!("{} sent a Kipster release list that could not be read. Try again in a few minutes.", host(&catalog_url)))?;
    let entry = &catalog["packages"]["@kipster/installer"];
    let version = entry["version"]
        .as_str()
        .ok_or_else(|| format!("{} has no Kipster installer yet.", host(&catalog_url)))?;
    let file = entry["files"]
        .as_array()
        .and_then(|files| files.iter().find(|f| f["name"].as_str().is_some_and(|n| n.ends_with(".tgz"))))
        .ok_or("The installer release has no package.")?;
    let (url, expected, size) = (
        file["url"].as_str().ok_or("The installer release has no address.")?,
        file["sha256"].as_str().ok_or("The installer release has no checksum.")?,
        file["size"].as_u64().filter(|size| *size > 0).ok_or("The installer release has no size.")?,
    );
    let home = dir.join("installer");
    let marker = home.join(".version");
    if fs::read_to_string(&marker).ok().as_deref() == Some(version) {
        return Ok(home.join("src/cli.mjs"));
    }
    let archive = dir.join("installer.tgz");
    download(app, "installer", url, &archive, size, expected, "the Kipster installer")?;
    extract(&archive, &home)?;
    let _ = fs::remove_file(archive);
    fs::write(marker, version).map_err(|error| error.to_string())?;
    Ok(home.join("src/cli.mjs"))
}

/// Makes Node or the installer ready. The installer returns the Terminal command that checks a step.
#[tauri::command]
pub async fn setup_prepare(app: AppHandle, part: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = base(&app)?;
        match part.as_str() {
            "node" => node(&app, &dir).map(|_| None),
            "installer" => {
                let cli = installer(&app, &dir)?;
                Ok(Some(format!(
                    "{} --no-warnings {} setup check STEP --channel {} --catalog {}",
                    quote(&dir.join("node/bin/node").to_string_lossy()),
                    quote(&cli.to_string_lossy()),
                    channel(&app),
                    CATALOG
                )))
            }
            _ => Err("Unknown setup part.".into()),
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Runs a setup step, emits each progress line and returns the last line, its result.
fn run_step(app: &AppHandle, program: &Path, args: &[&str], cwd: &Path, step: &str) -> Result<String, String> {
    let mut child = Command::new(program)
        .args(args)
        .current_dir(cwd)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Setup could not start: {error}"))?;
    let mut errors = child.stderr.take().ok_or("Setup has no error output.")?;
    let stderr = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = errors.read_to_string(&mut text);
        text
    });
    let mut last = String::new();
    for line in BufReader::new(child.stdout.take().ok_or("Setup has no output.")?).lines() {
        let line = line.map_err(|error| error.to_string())?;
        let mut value: serde_json::Value = serde_json::from_str(&line).unwrap_or_default();
        if value["progress"].is_object() {
            let mut event = value["progress"].take();
            event["step"] = step.into();
            let _ = app.emit(PROGRESS, event);
        } else if !line.trim().is_empty() {
            last = line;
        }
    }
    let status = child.wait().map_err(|error| error.to_string())?;
    let detail = stderr.join().unwrap_or_default();
    if !status.success() {
        return Err(format!("Setup stopped: {}", detail.trim()));
    }
    Ok(last)
}

/// Runs `kipster setup <action> <step>` and returns its JSON line.
#[tauri::command]
pub async fn setup_step(app: AppHandle, action: String, step: String) -> Result<serde_json::Value, String> {
    if !["check", "fix"].contains(&action.as_str()) || !STEPS.contains(&step.as_str()) {
        return Err("Unknown setup step.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let dir = base(&app)?;
        let node = dir.join("node/bin/node");
        let cli = dir.join("installer/src/cli.mjs");
        if !node.exists() || !cli.exists() {
            return Err("Setup is not prepared yet.".to_string());
        }
        let line = run_step(
            &app,
            &node,
            &[
                "--no-warnings",
                &cli.to_string_lossy(),
                "setup",
                &action,
                &step,
                "--channel",
                channel(&app),
                "--catalog",
                CATALOG,
            ],
            &dir,
            &step,
        )?;
        serde_json::from_str(&line).map_err(|_| format!("Setup returned an unexpected answer: {line}"))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(target_os = "macos")]
extern "C" {
    fn kipster_panel_show(app: *const std::ffi::c_char, hint: *const std::ffi::c_char);
    fn kipster_panel_close();
    fn kipster_panel_open() -> bool;
}

/// Runs `work` on the main thread, where AppKit lives, and returns its answer.
#[cfg(target_os = "macos")]
fn on_main<T: Send + 'static>(app: &AppHandle, work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    let (send, receive) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = send.send(work());
    })
    .map_err(|error| error.to_string())?;
    receive.recv().map_err(|error| error.to_string())
}

fn backend_app(app: &AppHandle) -> Result<PathBuf, String> {
    let home = app.path().home_dir().map_err(|error| error.to_string())?;
    Ok(home.join(".kipster/home/backend/Kipster Backend.app"))
}

/// Whether macOS gives Kipster Backend Full Disk Access. Launch Services opens it, so macOS judges
/// Kipster Backend and not this app.
fn access_granted(app: &AppHandle) -> Result<bool, String> {
    let backend = backend_app(app)?;
    let answer = base(app)?.join("access.txt");
    let _ = fs::remove_file(&answer);
    let (answer_path, backend_path) = (answer.to_string_lossy(), backend.to_string_lossy());
    run(
        "/usr/bin/open",
        &["-n", "-g", "--stdout", &answer_path, &backend_path, "--args", "--role", "access"],
        None,
    )?;
    // `open` returns before the answer is written.
    for _ in 0..100 {
        match fs::read_to_string(&answer).unwrap_or_default().trim() {
            "granted" => return Ok(true),
            "denied" => return Ok(false),
            _ => std::thread::sleep(Duration::from_millis(50)),
        }
    }
    Err("Kipster Backend could not check its access.".into())
}

#[tauri::command]
pub async fn setup_access(app: AppHandle) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || access_granted(&app))
        .await
        .map_err(|error| error.to_string())?
}

/// Opens Full Disk Access with the drag panel and waits. True once the access is on, false when
/// the person closes the panel or System Settings.
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn setup_access_request(app: AppHandle, hint: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let text = |value: &str| std::ffi::CString::new(value).map_err(|error| error.to_string());
        let (path, hint) = (text(&backend_app(&app)?.to_string_lossy())?, text(&hint)?);
        run("/usr/bin/open", &["x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"], None)?;
        on_main(&app, move || unsafe { kipster_panel_show(path.as_ptr(), hint.as_ptr()) })?;
        let result = loop {
            match access_granted(&app) {
                Ok(false) => {}
                done => break done,
            }
            if !on_main(&app, || unsafe { kipster_panel_open() })? {
                // The switch may have been turned on just before the window closed.
                break access_granted(&app);
            }
            std::thread::sleep(Duration::from_secs(1));
        };
        on_main(&app, || unsafe { kipster_panel_close() })?;
        if result == Ok(true) {
            let _ = on_main(&app, {
                let app = app.clone();
                move || crate::notifications::show_main_window(&app)
            });
        }
        result
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub async fn setup_access_request(_hint: String) -> Result<bool, String> {
    Err("Full Disk Access is a macOS setting.".into())
}

#[tauri::command]
pub async fn setup_access_close(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    app.run_on_main_thread(|| unsafe { kipster_panel_close() })
        .map_err(|error| error.to_string())?;
    let _ = app;
    Ok(())
}

fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// Opens Terminal for a step that needs the person: installing Homebrew, signing in, or fixing with an AI.
/// `kind` is one of brew, claude-install, codex-install, claude-login, codex-login, claude-fix or codex-fix; `prompt` is only used to fix.
#[tauri::command]
pub fn setup_terminal(app: AppHandle, kind: String, prompt: Option<String>) -> Result<(), String> {
    let dir = base(&app)?;
    let line = match kind.as_str() {
        "brew" => "/bin/bash -c \"$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\"".to_string(),
        "claude-install" => "curl -fsSL https://claude.ai/install.sh | bash && ~/.local/bin/claude auth login".to_string(),
        "codex-install" => "curl -fsSL https://chatgpt.com/codex/install.sh | sh && ~/.local/bin/codex login".to_string(),
        "claude-login" => "claude auth login".to_string(),
        "codex-login" => "codex login".to_string(),
        "claude-fix" | "codex-fix" => {
            let text = prompt.ok_or("Write the problem for the fix first.")?;
            let file = dir.join("fix-prompt.txt");
            fs::write(&file, text).map_err(|error| error.to_string())?;
            let tool = if kind == "claude-fix" { "claude" } else { "codex" };
            format!("cd ~/.kipster && {tool} \"$(cat {})\"", quote(&file.to_string_lossy()))
        }
        _ => return Err("Unknown Terminal action.".into()),
    };
    let script = dir.join("kipster-setup.command");
    fs::write(&script, format!("#!/bin/zsh -il\n{line}\n")).map_err(|error| error.to_string())?;
    run("/bin/chmod", &["700", &script.to_string_lossy()], None)?;
    run("/usr/bin/open", &["-a", "Terminal", &script.to_string_lossy()], None)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_failures_name_the_server() {
        assert_eq!(host("https://updates.kipster.app/v1/next.json"), "updates.kipster.app");
        assert_eq!(host("http://127.0.0.1:43190/v1/"), "127.0.0.1:43190");
        let detail = "curl failed: curl: (22) The requested URL returned error: 503";
        assert_eq!(
            unreachable("https://updates.kipster.app/v1/next.json", "the Kipster release list", detail),
            "updates.kipster.app answered, but could not send the Kipster release list (HTTP 503). Try again in a few minutes."
        );
    }
}
