//! The environment the server starts with.
//!
//! A program started from a desktop shortcut inherits Explorer's environment, which
//! can predate tools installed since sign-in (Git, Claude Code, PowerShell 7). On
//! Windows the PATH is therefore rebuilt from the registry, machine then user, as a
//! new terminal would see it, followed by any inherited entries not already there.
//! Nothing is installed and no setting is changed.

use std::{
    collections::HashSet,
    env,
    ffi::OsString,
    path::{Path, PathBuf},
};

pub fn fresh_path() -> OsString {
    let inherited = env::var_os("PATH").unwrap_or_default();
    #[cfg(windows)]
    {
        use winreg::{enums::*, RegKey};
        let read = |hive, key: &str| -> Option<String> {
            RegKey::predef(hive).open_subkey(key).ok()?.get_value::<String, _>("Path").ok()
        };
        let machine = read(HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment");
        let user = read(HKEY_CURRENT_USER, "Environment");
        let mut seen = HashSet::new();
        let mut parts: Vec<PathBuf> = Vec::new();
        let listed = [machine.map(|value| expand(&value)), user.map(|value| expand(&value))];
        let registry = listed.iter().flatten().flat_map(|value| env::split_paths(value).collect::<Vec<_>>());
        for part in registry.chain(env::split_paths(&inherited)) {
            let key = part.to_string_lossy().trim_end_matches('\\').to_lowercase();
            if !key.is_empty() && seen.insert(key) {
                parts.push(part);
            }
        }
        env::join_paths(parts).unwrap_or(inherited)
    }
    #[cfg(not(windows))]
    {
        let _ = HashSet::<()>::new();
        inherited
    }
}

/// Expands %NAME% from this process's environment; unknown names are left as written.
#[cfg_attr(not(windows), allow(dead_code))]
fn expand(value: &str) -> String {
    let mut out = String::new();
    let mut rest = value;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) => {
                let name = &after[..end];
                match env::var(name) {
                    Ok(found) if !name.is_empty() => out.push_str(&found),
                    _ => {
                        out.push('%');
                        out.push_str(name);
                        out.push('%');
                    }
                }
                rest = &after[end + 1..];
            }
            None => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Finds a program on `path` the way a shell would (PATHEXT on Windows).
pub fn which(name: &str, path: &OsString) -> Option<PathBuf> {
    let extensions: Vec<String> = if cfg!(windows) {
        env::var("PATHEXT")
            .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
            .split(';')
            .filter(|ext| !ext.is_empty())
            .map(|ext| ext.to_lowercase())
            .collect()
    } else {
        vec![String::new()]
    };
    for dir in env::split_paths(path) {
        for ext in &extensions {
            let candidate = dir.join(format!("{name}{ext}"));
            if is_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn is_file(path: &Path) -> bool {
    path.metadata().map(|meta| meta.is_file()).unwrap_or(false)
}

/// Tools Axio uses but does not need to start. Missing ones are reported, never installed.
pub fn missing_tools(path: &OsString) -> Vec<String> {
    let mut missing = Vec::new();
    if which("git", path).is_none() {
        missing.push("Git was not found on PATH: changes, branches and Files will not work.".into());
    }
    if which("claude", path).is_none() {
        missing.push("Claude Code (claude) was not found on PATH: Agent sessions can only be copied by hand.".into());
    }
    if cfg!(windows) && which("pwsh", path).is_none() && which("powershell", path).is_none() {
        missing.push("PowerShell was not found on PATH: terminals cannot start.".into());
    }
    missing
}

#[cfg(test)]
mod tests {
    use super::expand;

    #[test]
    fn expands_known_names_and_keeps_unknown_ones() {
        std::env::set_var("AXIO_TEST_DIR", r"C:\Tools");
        assert_eq!(expand(r"%AXIO_TEST_DIR%\bin;%AXIO_NOT_SET%\x"), r"C:\Tools\bin;%AXIO_NOT_SET%\x");
        assert_eq!(expand("100%"), "100%");
    }
}
