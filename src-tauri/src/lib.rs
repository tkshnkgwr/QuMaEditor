//! # QuMaEditor Core Native Library
//!
//! Tauri v2 デスクトップアプリケーション用の高速 Rust ネイティブライブラリです。

pub mod commands;
pub mod diff;
pub mod encoding;
pub mod export_zip;
pub mod file_io;
pub mod file_watcher;
pub mod mermaid_validator;
pub mod mmap_reader;
pub mod proofreading;
pub mod rope_buffer;
pub mod search;
pub mod shell_integration;
pub mod sync_manager;
pub mod text_processing;
pub mod workspace_scanner;

use tauri::{Emitter, Manager};

/// Specta により TypeScript 型定義ファイル (src/bindings.ts) を自動エクスポートするハンドラー
#[cfg(debug_assertions)]
pub fn export_specta_types() {
    let builder =
        tauri_specta::Builder::<tauri::Wry>::new().commands(tauri_specta::collect_commands![
            commands::detect_and_convert_to_utf8,
            commands::convert_utf8_to_encoding,
            commands::read_file_chunk_native,
            commands::index_documents_native,
            commands::search_documents_native,
            commands::parse_markdown_native,
            commands::compute_text_diff_native,
            commands::read_file_native,
            commands::get_file_metadata_native,
            commands::write_file_bytes_native,
            commands::write_file_native,
            commands::calculate_text_stats_native,
            commands::parse_yaml_front_matter_native,
            commands::extract_headings_native,
            commands::toggle_task_native,
            commands::export_html_full_native,
            commands::format_markdown_native,
            commands::render_markdown_html_native,
            commands::atomic_write_file_bytes_native,
            commands::atomic_write_file_native,
            commands::search_workspace_dir_native,
            commands::rope_init_buffer,
            commands::rope_get_info,
            commands::rope_get_text_range,
            commands::rope_get_lines,
            commands::rope_insert_text,
            commands::rope_remove_text,
            commands::rope_get_entire_text,
            commands::rope_drop_buffer,
            commands::sync_register_file,
            commands::sync_begin_save,
            commands::sync_finish_save,
            commands::sync_is_self_saving,
            commands::watch_file_native,
            commands::unwatch_file_native,
            commands::unwatch_all_native,
            commands::open_folder_native,
            commands::compute_detailed_diff_native,
            commands::export_notes_to_zip_native,
            commands::lint_markdown_document_native,
            commands::validate_mermaid_syntax_native,
            commands::mmap_read_file_chunk_native,
            commands::scan_workspace_tree_native,
            commands::get_shell_integration_state_native,
            commands::apply_shell_integration_state_native,
        ]);

    let target_path = if std::path::Path::new("src-tauri").exists() {
        "src/bindings.ts"
    } else {
        "../src/bindings.ts"
    };

    builder
        .export(specta_typescript::Typescript::default(), target_path)
        .expect("Specta TS 型定義のエクスポートに失敗しました");
}

/// Release ビルド時は Specta 型定義エクスポートを行わない（no-op）
#[cfg(not(debug_assertions))]
pub fn export_specta_types() {}

/// Tauri アプリケーションエントリポイント
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    export_specta_types();

    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();

                for arg_path in argv.iter().skip(1) {
                    if !arg_path.starts_with('-') && std::path::Path::new(arg_path).exists() {
                        let _ = window.emit("open-file", arg_path.clone());
                    }
                }
            }
        }))
        .setup(|app| {
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let file_args: Vec<String> = std::env::args()
                    .skip(1)
                    .filter(|p| !p.starts_with('-') && std::path::Path::new(p).exists())
                    .collect();
                if !file_args.is_empty() {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    if let Some(window) = app_handle.get_webview_window("main") {
                        for arg_path in file_args {
                            let _ = window.emit("open-file", arg_path);
                        }
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::detect_and_convert_to_utf8,
            commands::convert_utf8_to_encoding,
            commands::read_file_native,
            commands::get_file_metadata_native,
            commands::read_file_chunk_native,
            commands::index_documents_native,
            commands::search_documents_native,
            commands::parse_markdown_native,
            commands::compute_text_diff_native,
            commands::write_file_bytes_native,
            commands::write_file_native,
            commands::calculate_text_stats_native,
            commands::parse_yaml_front_matter_native,
            commands::extract_headings_native,
            commands::toggle_task_native,
            commands::export_html_full_native,
            commands::format_markdown_native,
            commands::render_markdown_html_native,
            commands::atomic_write_file_bytes_native,
            commands::atomic_write_file_native,
            commands::search_workspace_dir_native,
            commands::rope_init_buffer,
            commands::rope_get_info,
            commands::rope_get_text_range,
            commands::rope_get_lines,
            commands::rope_insert_text,
            commands::rope_remove_text,
            commands::rope_get_entire_text,
            commands::rope_drop_buffer,
            commands::sync_register_file,
            commands::sync_begin_save,
            commands::sync_finish_save,
            commands::sync_is_self_saving,
            commands::watch_file_native,
            commands::unwatch_file_native,
            commands::unwatch_all_native,
            commands::open_folder_native,
            commands::compute_detailed_diff_native,
            commands::export_notes_to_zip_native,
            commands::lint_markdown_document_native,
            commands::validate_mermaid_syntax_native,
            commands::mmap_read_file_chunk_native,
            commands::scan_workspace_tree_native,
            commands::get_shell_integration_state_native,
            commands::apply_shell_integration_state_native,
        ])
        .run(tauri::generate_context!())
        .expect("QuMaEditor ネイティブアプリの起動に失敗しました");
}
