---
name: docs-sync
description: >-
  QuMaEditorプロジェクトにおけるリファクタリング、モジュール分割、機能追加、設定・コマンド変更の後に、
  プロジェクトドキュメント（docs/ja、docs/en、README）の更新・監査・日英同期を行うスキル。
---

# ドキュメント整備・日英バイリンガル同期ワークフロー

本スキルは、`QuMaEditor` におけるリファクタリング・ファイル分割・新機能追加・設定変更などの後に、コードベースとドキュメント（`docs/ja/`・`docs/en/`・`README.md`・`README_JA.md`）の整合性を保つための整備手順書です。

> [!IMPORTANT]
> **ビルド／コード検証の完全省略**:
> ドキュメント（`*.md`）のみを更新する場合は、`cargo check`、`cargo build`、`cargo test`、`cargo clippy`、`cargo fmt`、`npm run lint` は **すべて不要（実行しない）** です（[RULES.md](../../../RULES.md) および [tauri-verification スキル](../tauri-verification/SKILL.md) 準拠）。

---

## 1. コード変更とドキュメントの乖離スキャン

まず高速 CLI ツール（`git diff` / `fd` / `rg`）を用いて、コード側の最新状態とドキュメント間のズレを洗い出します。

```powershell
# 1. 直近のファイル構成・変更差分の確認
git status -s
git log -n 5 --stat

# 2. 現在のフロントエンド・Rust モジュール構成の一覧取得
fd -e ts -e tsx . src/
fd -e rs . src-tauri/src/

# 3. 削除・改名された旧ファイルパスがドキュメントに残っていないか検索
rg -n "旧ファイル名や旧シンボル名" docs/ README.md README_JA.md
```

---

## 2. 変更種別と更新対象ドキュメントの対応表

コードや設定の変更内容に応じて、該当する日英ドキュメントを対で更新します。

| 変更種別                                 | 主な更新対象ドキュメント（日・英ペア）                                  |
| :--------------------------------------- | :---------------------------------------------------------------------- |
| モジュール構成変更、大規模リファクタ     | `docs/{ja,en}/ARCHITECTURE.md`, `DEVELOPMENT.md`, `TAURI_GUIDE.md`      |
| 環境設定項目・UI機能・ショートカット追加 | `docs/{ja,en}/SPECIFICATION.md`, `USER_GUIDE.md`, `INSTRUCTIONS.md`     |
| Tauri コマンド・ネイティブ機能の追加     | `docs/{ja,en}/ARCHITECTURE.md`, `TAURI_GUIDE.md`, `SPECIFICATION.md`    |
| タスク進捗の完了・新規タスク発生         | `docs/{ja,en}/TODO.md`                                                  |
| バージョン更新・リリース相当の変更集約   | `docs/{ja,en}/CHANGELOG.md`, `RELEASE.md`, `README.md`, `README_JA.md`  |
| テスト体系・新規テストシナリオの追加     | `docs/{ja,en}/TESTING.md`, `TEST_REPORT.md`                             |

---

## 3. 記述・品質チェックリスト（`RULES.md` 準拠）

編集時および保存前に、以下を必ず確認してください。

- [ ] **日英バイリンガル同期**: `docs/ja/` を更新したら対応する `docs/en/`（および `README_JA.md` と `README.md`）も同時に更新したか。
- [ ] **Markdown テーブル垂直整列**: 作成した／編集した表組みのパイプ `|` とハイフン `-` が [markdown-table スキル](../markdown-table/SKILL.md) に沿って垂直整列されているか。
- [ ] **ローカル絶対パスの環境変数化**: `C:\Users\<名前>\...` のような生パスを含めず、`%USERPROFILE%`、`$HOME`、またはリポジトリ内相対パスを使用しているか。
- [ ] **ファイルリンク・存在確認**: 記載したファイルパスやモジュールパスが現在の `src/`・`src-tauri/src/` 構造に実在し、リンク切れがないか。
- [ ] **事実ベース記述**: 実装されていない挙動や未確認の数値を推測で書かず、コード・実測に基づく正確な内容になっているか。

---

## 4. 整備完了後の簡易検証（Markdown 専用）

Rust / npm ツールチェーンは実行せず、テキスト検索のみでドキュメント品質を検証します。

```powershell
# 1. 生のローカル絶対パス（C:\Users\ 等）が混入していないか検査
rg -n -i "C:\\Users\\|C:/Users/" docs/ README.md README_JA.md

# 2. 削除・移動済みの旧ファイル参照が残っていないか検査
rg -n "確認したい旧パス" docs/ README.md README_JA.md
```
