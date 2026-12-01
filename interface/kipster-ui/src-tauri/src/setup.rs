//! First-run setup on this Mac: fetches a verified Node and the Kipster installer, then runs
//! `kipster setup check|fix <step>` and returns its JSON result to the interface.
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

const NODE_VERSION: &str = "v26.10.0";
const NODE_SHA256: &str = "751fdf7439f115d87ee2a8f3f18c065b6151852068e3e666ac60ac2996f75ac9";
const CATALOG: &str = match option_env!("KIPSTER_SETUP_CATALOG") {
    Some(url) => url,
    None => "https://updates.kipster.app/v1/",
};
const STEPS: [&str; 6] = ["ai", "brew", "database", "backend", "disk", "restart"];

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

/// Downloads `url` to `file` and checks its SHA-256 before anything uses it.
fn download(url: &str, file: &Path, expected: &str) -> Result<(), String> {
    run(
        "/usr/bin/curl",
        &["-fsSL", "--retry", "2", "-o", &file.to_string_lossy(), url],
        None,
    )
    .map_err(|_| format!("Could not download {url}. Check the internet connection."))?;
    if sha256(file)? != expected {
        let _ = fs::remove_file(file);
        return Err(format!("The download from {url} did not match its checksum."));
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

fn node(dir: &Path) -> Result<PathBuf, String> {
    let home = dir.join("node");
    let binary = home.join("bin/node");
    if binary.exists() && run(&binary.to_string_lossy(), &["--version"], None).ok().as_deref() == Some(NODE_VERSION) {
        return Ok(binary);
    }
    let archive = dir.join("node.tar.gz");
    let url = format!("https://nodejs.org/dist/{NODE_VERSION}/node-{NODE_VERSION}-darwin-arm64.tar.gz");
    download(&url, &archive, NODE_SHA256)?;
    extract(&archive, &home)?;
    let _ = fs::remove_file(archive);
    Ok(binary)
}

fn installer(app: &AppHandle, dir: &Path) -> Result<PathBuf, String> {
    let catalog_url = format!("{CATALOG}{}.json", channel(app));
    let text = run("/usr/bin/curl", &["-fsSL", &catalog_url], None)
        .map_err(|_| "Could not reach the Kipster release list. Check the internet connection.".to_string())?;
    let catalog: serde_json::Value = serde_json::from_str(&text).map_err(|error| error.to_string())?;
    let entry = &catalog["packages"]["@kipster/installer"];
    let version = entry["version"].as_str().ok_or("No Kipster installer is released yet.")?;
    let file = entry["files"]
        .as_array()
        .and_then(|files| files.iter().find(|f| f["name"].as_str().is_some_and(|n| n.ends_with(".tgz"))))
        .ok_or("The installer release has no package.")?;
    let (url, expected) = (
        file["url"].as_str().ok_or("The installer release has no address.")?,
        file["sha256"].as_str().ok_or("The installer release has no checksum.")?,
    );
    let home = dir.join("installer");
    let marker = home.join(".version");
    if fs::read_to_string(&marker).ok().as_deref() == Some(version) {
        return Ok(home.join("src/cli.mjs"));
    }
    let archive = dir.join("installer.tgz");
    download(url, &archive, expected)?;
    extract(&archive, &home)?;
    let _ = fs::remove_file(archive);
    fs::write(marker, version).map_err(|error| error.to_string())?;
    Ok(home.join("src/cli.mjs"))
}

/// Makes Node and the installer ready. Returns the installer version and the Terminal command that checks a step.
#[tauri::command]
pub async fn setup_prepare(app: AppHandle) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = base(&app)?;
        let node = node(&dir)?;
        let cli = installer(&app, &dir)?;
        let check = format!(
            "{} --no-warnings {} setup check STEP --channel {} --catalog {}",
            quote(&node.to_string_lossy()),
            quote(&cli.to_string_lossy()),
            channel(&app),
            CATALOG
        );
        Ok(serde_json::json!({
            "version": fs::read_to_string(dir.join("installer/.version")).unwrap_or_default(),
            "check": check,
        }))
    })
    .await
    .map_err(|error| error.to_string())?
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
        let out = run(
            &node.to_string_lossy(),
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
            Some(&dir),
        )?;
        let line = out.lines().last().unwrap_or_default();
        serde_json::from_str(line).map_err(|_| format!("Setup returned an unexpected answer: {line}"))
    })
    .await
    .map_err(|error| error.to_string())?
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
