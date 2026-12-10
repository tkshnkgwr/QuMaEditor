//! Windows エクスプローラー連携（`.md` ファイル右クリック「QuMaEditorで開く」・「プログラムから開く」＆「送る (SendTo)」）モジュール。
//!
//! 管理者権限（UAC）を必要とせず、ユーザー領域（`HKCU\Software\Classes` および
//! `%APPDATA%\Microsoft\Windows\SendTo`）に対して登録・解除を行います。

use serde::{Deserialize, Serialize};
use specta::Type;

/// エクスプローラー連携の現在の有効/無効状態。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
pub struct ShellIntegrationState {
    /// 現在の OS でエクスプローラー連携機能がサポートされているか（Windows のみ true）
    pub is_supported: bool,
    /// `.md` ファイルの右クリック「QuMaEditorで開く」および「プログラムから開く」に表示するか
    pub open_md_context_menu: bool,
    /// 「送る (SendTo)」メニューに QuMaEditor を追加するか
    pub send_to_menu: bool,
}

/// 対象拡張子（Markdown 専用）
pub const TARGET_EXTENSION: &str = ".md";

/// 現在の OS でエクスプローラー連携機能がサポートされているかを返します。
pub fn is_supported() -> bool {
    cfg!(target_os = "windows")
}

#[cfg(target_os = "windows")]
mod imp {
    use super::{ShellIntegrationState, TARGET_EXTENSION};
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    const MENU_KEY_NAME: &str = "QuMaEditor";
    const MENU_LABEL: &str = "QuMaEditorで開く";
    const APP_EXE_KEY: &str = "QuMaEditor.exe";
    const APP_FRIENDLY_NAME: &str = "QuMaEditor";
    const LEGACY_ALL_FILES_SHELL_KEY: &str = "Software\\Classes\\*\\shell\\QuMaEditor";
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    fn md_context_menu_subkey() -> String {
        format!(
            "Software\\Classes\\SystemFileAssociations\\{TARGET_EXTENSION}\\shell\\{MENU_KEY_NAME}"
        )
    }

    fn md_open_with_list_subkey() -> String {
        format!(
            "Software\\Classes\\SystemFileAssociations\\{TARGET_EXTENSION}\\OpenWithList\\{APP_EXE_KEY}"
        )
    }

    fn applications_subkey() -> String {
        format!("Software\\Classes\\Applications\\{APP_EXE_KEY}")
    }

    fn send_to_shortcut_path() -> Option<PathBuf> {
        let appdata = std::env::var_os("APPDATA")?;
        Some(
            PathBuf::from(appdata)
                .join("Microsoft")
                .join("Windows")
                .join("SendTo")
                .join("QuMaEditor.lnk"),
        )
    }

    fn register_shell_key(hkcu: &RegKey, subkey: &str, exe_path: &Path) -> Result<(), String> {
        let (key, _) = hkcu
            .create_subkey(subkey)
            .map_err(|e| format!("レジストリ作成失敗 ({subkey}): {e}"))?;
        let exe_str = exe_path.to_string_lossy();
        key.set_value("", &MENU_LABEL)
            .map_err(|e| format!("メニュー名設定失敗 ({subkey}): {e}"))?;
        key.set_value("Icon", &format!("\"{exe_str}\",0"))
            .map_err(|e| format!("アイコン設定失敗 ({subkey}): {e}"))?;

        let (cmd_key, _) = key
            .create_subkey("command")
            .map_err(|e| format!("commandキー作成失敗 ({subkey}): {e}"))?;
        cmd_key
            .set_value("", &format!("\"{exe_str}\" \"%1\""))
            .map_err(|e| format!("コマンド設定失敗 ({subkey}): {e}"))?;
        Ok(())
    }

    fn register_open_with_application(hkcu: &RegKey, exe_path: &Path) -> Result<(), String> {
        let app_subkey = applications_subkey();
        let (app_key, _) = hkcu
            .create_subkey(&app_subkey)
            .map_err(|e| format!("Applications レジストリ作成失敗: {e}"))?;
        let exe_str = exe_path.to_string_lossy();
        app_key
            .set_value("FriendlyAppName", &APP_FRIENDLY_NAME)
            .map_err(|e| format!("FriendlyAppName 設定失敗: {e}"))?;

        let (icon_key, _) = app_key
            .create_subkey("DefaultIcon")
            .map_err(|e| format!("DefaultIcon 作成失敗: {e}"))?;
        icon_key
            .set_value("", &format!("\"{exe_str}\",0"))
            .map_err(|e| format!("DefaultIcon 設定失敗: {e}"))?;

        let (cmd_key, _) = app_key
            .create_subkey("shell\\open\\command")
            .map_err(|e| format!("Applications command 作成失敗: {e}"))?;
        cmd_key
            .set_value("", &format!("\"{exe_str}\" \"%1\""))
            .map_err(|e| format!("Applications command 設定失敗: {e}"))?;

        let (types_key, _) = app_key
            .create_subkey("SupportedTypes")
            .map_err(|e| format!("SupportedTypes 作成失敗: {e}"))?;
        types_key
            .set_value(TARGET_EXTENSION, &"")
            .map_err(|e| format!("SupportedTypes 設定失敗 ({TARGET_EXTENSION}): {e}"))?;

        let open_with_key = md_open_with_list_subkey();
        hkcu.create_subkey(&open_with_key)
            .map_err(|e| format!("OpenWithList 作成失敗 ({open_with_key}): {e}"))?;

        Ok(())
    }

    fn unregister_open_with_application(hkcu: &RegKey) -> Result<(), String> {
        delete_shell_key_if_exists(hkcu, &applications_subkey())?;
        delete_shell_key_if_exists(hkcu, &md_open_with_list_subkey())?;
        Ok(())
    }

    fn delete_shell_key_if_exists(hkcu: &RegKey, subkey: &str) -> Result<(), String> {
        match hkcu.delete_subkey_all(subkey) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("レジストリ削除失敗 ({subkey}): {e}")),
        }
    }

    fn create_sendto_shortcut(lnk_path: &Path, exe_path: &Path) -> Result<(), String> {
        if let Some(parent) = lnk_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("SendTo ディレクトリ作成失敗: {e}"))?;
        }
        let lnk_escaped = lnk_path.to_string_lossy().replace('\'', "''");
        let exe_escaped = exe_path.to_string_lossy().replace('\'', "''");
        let script = format!(
            "$ws = New-Object -ComObject WScript.Shell; \
             $sc = $ws.CreateShortcut('{lnk_escaped}'); \
             $sc.TargetPath = '{exe_escaped}'; \
             $sc.IconLocation = '{exe_escaped},0'; \
             $sc.Save()"
        );
        let status = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("SendTo ショートカット作成コマンド起動失敗: {e}"))?;
        if !status.success() {
            return Err(format!(
                "SendTo ショートカット作成に失敗しました (exit={status})"
            ));
        }
        Ok(())
    }

    /// Windows レジストリおよび SendTo フォルダから現在の連携状態を取得する
    pub fn detect_current_state() -> ShellIntegrationState {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let md_key = md_context_menu_subkey();

        ShellIntegrationState {
            is_supported: true,
            open_md_context_menu: hkcu.open_subkey(&md_key).is_ok(),
            send_to_menu: send_to_shortcut_path().is_some_and(|p| p.exists()),
        }
    }

    /// Windows レジストリおよび SendTo フォルダへ指定された連携状態を適用する
    pub fn apply_state(state: &ShellIntegrationState) -> Result<ShellIntegrationState, String> {
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("実行ファイルパスの取得に失敗しました: {e}"))?;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        // 旧バージョンの全ファイル対象キー (`*`) が残っていればクリーンアップ
        delete_shell_key_if_exists(&hkcu, LEGACY_ALL_FILES_SHELL_KEY)?;

        // 1. `.md` ファイル右クリックメニュー＆「プログラムから開く（エディタで開く）」
        let md_key = md_context_menu_subkey();
        if state.open_md_context_menu {
            register_shell_key(&hkcu, &md_key, &exe_path)?;
            register_open_with_application(&hkcu, &exe_path)?;
        } else {
            delete_shell_key_if_exists(&hkcu, &md_key)?;
            unregister_open_with_application(&hkcu)?;
        }

        // 2. 「送る (SendTo)」メニュー
        if let Some(lnk_path) = send_to_shortcut_path() {
            if state.send_to_menu {
                create_sendto_shortcut(&lnk_path, &exe_path)?;
            } else if lnk_path.exists() {
                std::fs::remove_file(&lnk_path)
                    .map_err(|e| format!("SendTo ショートカット削除失敗: {e}"))?;
            }
        }

        Ok(detect_current_state())
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::ShellIntegrationState;

    /// Windows レジストリおよび SendTo フォルダから現在の連携状態を取得する
    pub fn detect_current_state() -> ShellIntegrationState {
        ShellIntegrationState {
            is_supported: false,
            open_md_context_menu: false,
            send_to_menu: false,
        }
    }

    /// 非 Windows 環境では変更を行わず非対応状態を返す
    pub fn apply_state(_state: &ShellIntegrationState) -> Result<ShellIntegrationState, String> {
        Ok(detect_current_state())
    }
}

/// OS 側の実状態（レジストリキーおよび SendTo ショートカットの有無）を読み取ります。
pub fn detect_current_state() -> ShellIntegrationState {
    imp::detect_current_state()
}

/// 指定されたエクスプローラー連携状態を OS へ反映し、反映後の実状態を返します。
pub fn apply_state(state: &ShellIntegrationState) -> Result<ShellIntegrationState, String> {
    imp::apply_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_target_extension_is_markdown_only() {
        assert_eq!(TARGET_EXTENSION, ".md");
        assert!(TARGET_EXTENSION.starts_with('.'));
    }

    #[test]
    fn test_is_supported_matches_target_os() {
        assert_eq!(is_supported(), cfg!(target_os = "windows"));
    }
}
