# Phase 2 — React UI, System Tray & Weekly Target System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Phase 1 的后端基础上，交付完整可用的前端界面：本周目标进度页、用法图表、快捷键库浏览器、设置页、系统托盘，以及每周目标推荐算法和每日摘要通知。

**Architecture:**
- React 前端通过 `@tauri-apps/api` 调用 Rust 后端命令；状态全部存 SQLite，前端无本地状态持久化。
- 系统托盘通过 Tauri v2 `tray` 特性实现，在 `lib.rs` setup 中配置。
- 通知使用 Tauri `notification` plugin（`tauri-plugin-notification`）；每日摘要通过后台计时器触发（发送当天汇总）。
- 推荐算法纯在 Rust 侧计算，通过新增 `get_recommendations` 命令暴露给前端。

**Tech Stack:** React 18 + TypeScript, Tauri v2 (`tray`, `notification` plugin), Recharts（用法图表），CSS Modules（样式隔离）

---

## 文件结构

### 新建（前端）
```
src/
├── components/
│   ├── TargetCard.tsx          # 单个目标卡片（进度条 + 操作）
│   ├── UsageChart.tsx          # 折线图（Recharts）
│   ├── ShortcutRow.tsx         # 库浏览行
│   └── NavBar.tsx              # 顶部导航（4 个标签）
├── pages/
│   ├── Dashboard.tsx           # 本周目标 + 进度
│   ├── Library.tsx             # 快捷键库浏览 + 添加
│   ├── History.tsx             # 用法图表（按快捷键）
│   └── Settings.tsx            # 通知模式 / 应用过滤
├── hooks/
│   ├── useTargets.ts           # get_active_targets + shortcut-matched 事件
│   └── useShortcuts.ts         # list_shortcuts 命令
├── types.ts                    # 共享 TS 类型（与 Rust 结构体对应）
└── App.tsx                     # 路由（useState-based tab 切换，无 router dep）
```

### 修改（前端）
```
src/styles.css                  # 替换为应用级全局样式（reset + CSS vars）
```

### 新建（后端 Rust）
```
src-tauri/src/
├── recommendation.rs           # get_recommendations 算法
└── notification.rs             # 每日摘要调度逻辑
```

### 修改（后端 Rust）
```
src-tauri/src/lib.rs            # 注册新命令、托盘、通知插件、list_shortcuts
src-tauri/src/db/targets.rs     # 无改动（已完整）
src-tauri/src/db/usage.rs       # 新增 get_today_summary(conn) -> Vec<(id, hits)>
src-tauri/Cargo.toml            # 添加 tauri-plugin-notification
src-tauri/tauri.conf.json       # 添加 tray-icon、notification 权限
```

---

## Task 1: 新增后端 Rust 命令（list_shortcuts + get_recommendations + get_today_summary）

**Files:**
- Create: `src-tauri/src/recommendation.rs`
- Modify: `src-tauri/src/db/usage.rs` (add `get_today_summary`)
- Modify: `src-tauri/src/shortcuts/mod.rs` (add `list_all` returning `Vec<Shortcut>`)
- Modify: `src-tauri/src/lib.rs` (register `list_shortcuts_cmd`, `get_recommendations_cmd`)

- [ ] **Step 1: 为 `db/usage.rs` 添加 `get_today_summary`**

  ```rust
  // 在 src-tauri/src/db/usage.rs 末尾添加：
  
  pub fn get_today_summary(conn: &Connection) -> Result<Vec<(String, i64)>> {
      let date = Utc::now().format("%Y-%m-%d").to_string();
      let mut stmt = conn.prepare(
          "SELECT shortcut_id, hits FROM usage_records WHERE date = ?1"
      )?;
      let rows = stmt.query_map(rusqlite::params![date], |row| {
          Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
      })?.collect::<Result<Vec<_>>>()?;
      Ok(rows)
  }
  ```

- [ ] **Step 2: 运行现有测试，确认无回归**

  ```
  cd src-tauri && cargo test
  ```
  预期：所有测试通过（包括 `test_record_hit_accumulates`、`test_add_and_get_targets`、`test_archive_target`）

- [ ] **Step 3: 为 `shortcuts/mod.rs` 添加 `list_all`**

  当前 `shortcuts/mod.rs` 只有 `load_library`。添加一个按文件名加载并返回 `Vec<Shortcut>` 的函数：

  ```rust
  // 在 src-tauri/src/shortcuts/mod.rs 中添加：
  
  use schema::Shortcut;
  
  /// 加载指定 JSON 文件的全部快捷键，并做 key 小写规范化。
  pub fn list_all(path: &std::path::Path) -> anyhow::Result<Vec<Shortcut>> {
      let lib = load_library(path)?;
      Ok(lib.shortcuts)
  }
  ```

  （`load_library` 已在 Phase 1 实现并做了 key 小写规范化，此处复用。）

- [ ] **Step 4: 创建 `src-tauri/src/recommendation.rs`**

  ```rust
  use crate::db::targets::ShortcutTarget;
  use crate::db::usage::UsageRecord;
  use crate::shortcuts::schema::Shortcut;
  
  #[derive(Debug, serde::Serialize)]
  pub struct Recommendation {
      pub shortcut_id: String,
      pub action: String,
      pub action_zh: Option<String>,
      pub keys: Vec<String>,
      pub category: String,
      pub difficulty: u8,
      pub reason: String, // "new_user" | "high_miss"
  }
  
  /// 返回推荐列表（最多 3 条）。
  ///
  /// 算法：
  ///   - 已有 active targets 的 shortcut_id 排除在外。
  ///   - 若用户没有任何 usage 记录（新用户），按 difficulty 升序。
  ///   - 否则，按过去 7 天 hits 升序（hits 越少代表越少用到）。
  pub fn recommend(
      shortcuts: &[Shortcut],
      active_targets: &[ShortcutTarget],
      usage: &[UsageRecord],
  ) -> Vec<Recommendation> {
      let active_ids: std::collections::HashSet<_> =
          active_targets.iter().map(|t| t.shortcut_id.as_str()).collect();
  
      let is_new_user = usage.is_empty();
  
      let mut candidates: Vec<&Shortcut> = shortcuts
          .iter()
          .filter(|s| !active_ids.contains(s.id.as_str()))
          .collect();
  
      if is_new_user {
          candidates.sort_by_key(|s| s.difficulty);
      } else {
          // hits for each shortcut over the last 7 days
          let hit_map: std::collections::HashMap<&str, i64> = usage
              .iter()
              .fold(std::collections::HashMap::new(), |mut m, r| {
                  *m.entry(r.shortcut_id.as_str()).or_default() += r.hits;
                  m
              });
          candidates.sort_by_key(|s| hit_map.get(s.id.as_str()).copied().unwrap_or(0));
      }
  
      candidates
          .into_iter()
          .take(3)
          .map(|s| Recommendation {
              shortcut_id: s.id.clone(),
              action: s.action.clone(),
              action_zh: s.action_zh.clone(),
              keys: s.keys.clone(),
              category: s.category.clone(),
              difficulty: s.difficulty,
              reason: if is_new_user {
                  "new_user".to_string()
              } else {
                  "high_miss".to_string()
              },
          })
          .collect()
  }
  ```

- [ ] **Step 5: 为 `recommendation.rs` 写单元测试**

  在 `recommendation.rs` 末尾追加：

  ```rust
  #[cfg(test)]
  mod tests {
      use super::*;
      use crate::db::targets::ShortcutTarget;
      use crate::db::usage::UsageRecord;
      use crate::shortcuts::schema::Shortcut;
  
      fn make_shortcut(id: &str, difficulty: u8) -> Shortcut {
          Shortcut {
              id: id.to_string(),
              action: id.to_string(),
              action_zh: None,
              keys: vec!["ctrl".to_string(), "a".to_string()],
              category: "test".to_string(),
              difficulty,
              mouse_equivalent: None,
          }
      }
  
      fn make_target(shortcut_id: &str) -> ShortcutTarget {
          ShortcutTarget {
              id: "uuid".to_string(),
              shortcut_id: shortcut_id.to_string(),
              app: "vscode".to_string(),
              platform: "windows".to_string(),
              added_at: "2026-01-01".to_string(),
              status: "active".to_string(),
          }
      }
  
      fn make_usage(shortcut_id: &str, hits: i64) -> UsageRecord {
          UsageRecord {
              shortcut_id: shortcut_id.to_string(),
              date: "2026-04-17".to_string(),
              hits,
              misses: 0,
          }
      }
  
      #[test]
      fn new_user_sorts_by_difficulty() {
          let shortcuts = vec![
              make_shortcut("hard", 5),
              make_shortcut("easy", 1),
              make_shortcut("medium", 3),
          ];
          let recs = recommend(&shortcuts, &[], &[]);
          assert_eq!(recs[0].shortcut_id, "easy");
          assert_eq!(recs[1].shortcut_id, "medium");
          assert_eq!(recs[2].shortcut_id, "hard");
          assert!(recs.iter().all(|r| r.reason == "new_user"));
      }
  
      #[test]
      fn active_targets_excluded() {
          let shortcuts = vec![make_shortcut("a", 1), make_shortcut("b", 1)];
          let targets = vec![make_target("a")];
          let recs = recommend(&shortcuts, &targets, &[]);
          assert_eq!(recs.len(), 1);
          assert_eq!(recs[0].shortcut_id, "b");
      }
  
      #[test]
      fn active_user_sorts_by_hits_ascending() {
          let shortcuts = vec![
              make_shortcut("often", 1),
              make_shortcut("rarely", 1),
          ];
          let usage = vec![
              make_usage("often", 20),
              make_usage("rarely", 2),
          ];
          let recs = recommend(&shortcuts, &[], &usage);
          assert_eq!(recs[0].shortcut_id, "rarely");
          assert_eq!(recs[0].reason, "high_miss");
      }
  }
  ```

- [ ] **Step 6: 运行测试，确认全部通过**

  ```
  cd src-tauri && cargo test
  ```
  预期输出包含：
  ```
  test recommendation::tests::new_user_sorts_by_difficulty ... ok
  test recommendation::tests::active_targets_excluded ... ok
  test recommendation::tests::active_user_sorts_by_hits_ascending ... ok
  ```

- [ ] **Step 7: 在 `lib.rs` 添加新命令并注册**

  在 `lib.rs` 顶部 `pub mod` 列表追加：

  ```rust
  pub mod recommendation;
  ```

  添加两个新 Tauri 命令（放在现有命令下方）：

  ```rust
  #[derive(serde::Serialize, serde::Deserialize)]
  pub struct ShortcutInfo {
      pub id: String,
      pub action: String,
      pub action_zh: Option<String>,
      pub keys: Vec<String>,
      pub category: String,
      pub difficulty: u8,
  }
  
  #[tauri::command]
  fn list_shortcuts_cmd(app: tauri::AppHandle) -> Result<Vec<ShortcutInfo>, String> {
      let path = app
          .path()
          .resource_dir()
          .map_err(|e| e.to_string())?
          .join("shortcut-data/vscode-windows.json");
      let shortcuts = shortcuts::list_all(&path).map_err(|e| e.to_string())?;
      Ok(shortcuts
          .into_iter()
          .map(|s| ShortcutInfo {
              id: s.id,
              action: s.action,
              action_zh: s.action_zh,
              keys: s.keys,
              category: s.category,
              difficulty: s.difficulty,
          })
          .collect())
  }
  
  #[tauri::command]
  fn get_recommendations_cmd(
      state: tauri::State<Arc<Mutex<Connection>>>,
      app: tauri::AppHandle,
  ) -> Result<Vec<recommendation::Recommendation>, String> {
      let conn = state.lock().map_err(|e| e.to_string())?;
      let active = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
      // 取过去 7 天所有 active target 的 usage 合并
      let mut all_usage: Vec<db::usage::UsageRecord> = Vec::new();
      for t in &active {
          let mut u = db::usage::get_usage(&conn, &t.shortcut_id, 7)
              .map_err(|e| e.to_string())?;
          all_usage.append(&mut u);
      }
      let path = app
          .path()
          .resource_dir()
          .map_err(|e| e.to_string())?
          .join("shortcut-data/vscode-windows.json");
      let shortcuts = shortcuts::list_all(&path).map_err(|e| e.to_string())?;
      Ok(recommendation::recommend(&shortcuts, &active, &all_usage))
  }
  ```

  在 `invoke_handler!` 中追加：

  ```rust
  .invoke_handler(tauri::generate_handler![
      get_active_targets,
      add_target_cmd,
      archive_target_cmd,
      get_usage_cmd,
      list_shortcuts_cmd,
      get_recommendations_cmd,
  ])
  ```

- [ ] **Step 8: 编译检查**

  ```
  cd src-tauri && cargo build
  ```
  预期：`warning` 可接受，`error` 为零。

- [ ] **Step 9: 提交**

  ```bash
  git add src-tauri/src/recommendation.rs src-tauri/src/db/usage.rs \
          src-tauri/src/shortcuts/mod.rs src-tauri/src/lib.rs
  git commit -m "feat(backend): add list_shortcuts, get_recommendations, get_today_summary commands"
  ```

---

## Task 2: 系统托盘 + 通知插件接入

**Files:**
- Create: `src-tauri/src/notification.rs`
- Modify: `src-tauri/src/lib.rs` (setup 中加托盘 + 通知调度)
- Modify: `src-tauri/Cargo.toml` (添加 `tauri-plugin-notification`)
- Modify: `src-tauri/tauri.conf.json` (添加 trayIcon + notification 权限)

- [ ] **Step 1: 在 `Cargo.toml` 添加依赖**

  在 `[dependencies]` 中追加：

  ```toml
  tauri-plugin-notification = "2"
  ```

- [ ] **Step 2: 在 `tauri.conf.json` 添加 trayIcon 和权限**

  找到 `"bundle"` 部分，添加 `"trayIcon"` 字段：

  ```json
  "trayIcon": {
    "iconPath": "icons/32x32.png",
    "iconAsTemplate": true
  }
  ```

  在 `"app"` -> `"windows"` 同级添加（或在现有 `"security"` -> `"capabilities"` 中追加）：

  > 如果 `tauri.conf.json` 已有 `"security": { "capabilities": [] }`，则在 capabilities 数组中引用权限文件。
  > Tauri v2 权限通过 capability 文件管理。在 `src-tauri/capabilities/default.json` 中已有 `core:default`，追加：

  ```json
  "tauri-plugin-notification:default"
  ```

  完整 `src-tauri/capabilities/default.json` 示例（基于 scaffold 生成的内容追加）：

  ```json
  {
    "$schema": "../gen/schemas/desktop-schema.json",
    "identifier": "default",
    "description": "default capability",
    "windows": ["main"],
    "permissions": [
      "core:default",
      "tauri-plugin-notification:default"
    ]
  }
  ```

- [ ] **Step 3: 创建 `src-tauri/src/notification.rs`**

  ```rust
  use tauri::AppHandle;
  use tauri_plugin_notification::NotificationExt;
  
  /// 发送每日快捷键摘要通知。
  /// `summary` 格式示例：[("vscode-command-palette", 5), ("vscode-quick-open", 2)]
  pub fn send_daily_summary(app: &AppHandle, summary: &[(String, i64)]) {
      if summary.is_empty() {
          return;
      }
      let body = summary
          .iter()
          .map(|(id, hits)| format!("{}: {} hits", id, hits))
          .collect::<Vec<_>>()
          .join(", ");
      let title = format!("ShortcutSage — {} shortcuts used today", summary.len());
      if let Err(e) = app.notification().builder()
          .title(&title)
          .body(&body)
          .show()
      {
          eprintln!("[notification] failed to send: {e}");
      }
  }
  ```

- [ ] **Step 4: 在 `lib.rs` 注册通知插件并配置系统托盘**

  在 `pub mod` 列表加：

  ```rust
  pub mod notification;
  ```

  在 `tauri::Builder::default()` 链中加入插件注册（放在 `.setup(...)` 之前）：

  ```rust
  tauri::Builder::default()
      .plugin(tauri_plugin_notification::init())
      .setup(|app| {
          // ... 现有 setup 代码 ...

          // 系统托盘
          use tauri::tray::{TrayIconBuilder, TrayIconEvent};
          let tray = TrayIconBuilder::new()
              .tooltip("ShortcutSage")
              .on_tray_icon_event(|tray, event| {
                  if let TrayIconEvent::Click { .. } = event {
                      let app = tray.app_handle();
                      if let Some(win) = app.get_webview_window("main") {
                          let _ = win.show();
                          let _ = win.set_focus();
                      }
                  }
              })
              .build(app)?;
          let _ = tray; // 保持 tray 存活

          // 每日摘要通知：每隔 ~60 秒检查是否到 20:00（仅在当天首次发送）
          // 用一个简单的标记 sent_date 防止重复发送。
          {
              let app_handle = app.handle().clone();
              let conn_for_notif = conn.clone();
              std::thread::spawn(move || {
                  let mut last_sent_date = String::new();
                  loop {
                      std::thread::sleep(std::time::Duration::from_secs(60));
                      let now = chrono::Utc::now();
                      let today = now.format("%Y-%m-%d").to_string();
                      // 发送时间：UTC 12:00（对应北京时间 20:00），可在 Settings 中配置（v2）
                      if now.time().hour() >= 12 && last_sent_date != today {
                          if let Ok(c) = conn_for_notif.lock() {
                              if let Ok(summary) = crate::db::usage::get_today_summary(&c) {
                                  crate::notification::send_daily_summary(&app_handle, &summary);
                                  last_sent_date = today;
                              }
                          }
                      }
                  }
              });
          }

          Ok(())
      })
  ```

  **注意**：需要在 `lib.rs` 顶部添加：

  ```rust
  use chrono::Timelike;
  ```

- [ ] **Step 5: 编译检查**

  ```
  cd src-tauri && cargo build
  ```
  预期：无 `error`。

- [ ] **Step 6: 提交**

  ```bash
  git add src-tauri/src/notification.rs src-tauri/src/lib.rs \
          src-tauri/Cargo.toml src-tauri/tauri.conf.json \
          src-tauri/capabilities/default.json
  git commit -m "feat(tray+notification): add system tray and daily summary notification"
  ```

---

## Task 3: 前端类型 + 共享 Hook + 样式系统

**Files:**
- Create: `src/types.ts`
- Create: `src/hooks/useTargets.ts`
- Create: `src/hooks/useShortcuts.ts`
- Modify: `src/styles.css`

- [ ] **Step 1: 创建 `src/types.ts`**

  ```typescript
  export interface ShortcutTarget {
    id: string;
    shortcut_id: string;
    app: string;
    platform: string;
    added_at: string;
    status: string;
  }
  
  export interface UsageRecord {
    shortcut_id: string;
    date: string;
    hits: number;
    misses: number;
  }
  
  export interface ShortcutInfo {
    id: string;
    action: string;
    action_zh: string | null;
    keys: string[];
    category: string;
    difficulty: number;
  }
  
  export interface Recommendation {
    shortcut_id: string;
    action: string;
    action_zh: string | null;
    keys: string[];
    category: string;
    difficulty: number;
    reason: "new_user" | "high_miss";
  }
  ```

- [ ] **Step 2: 创建 `src/hooks/useTargets.ts`**

  ```typescript
  import { useState, useEffect, useCallback } from "react";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import type { ShortcutTarget } from "../types";
  
  export function useTargets() {
    const [targets, setTargets] = useState<ShortcutTarget[]>([]);
    const [loading, setLoading] = useState(true);
  
    const refresh = useCallback(async () => {
      try {
        const result = await invoke<ShortcutTarget[]>("get_active_targets");
        setTargets(result);
      } catch (e) {
        console.error("get_active_targets failed:", e);
      } finally {
        setLoading(false);
      }
    }, []);
  
    useEffect(() => {
      refresh();
      // 每次快捷键匹配时刷新目标列表（hits 可能变化）
      let unlisten: (() => void) | undefined;
      listen<string>("shortcut-matched", () => {
        refresh();
      }).then((fn) => {
        unlisten = fn;
      });
      return () => {
        unlisten?.();
      };
    }, [refresh]);
  
    const addTarget = useCallback(
      async (shortcut_id: string, app: string, platform: string) => {
        await invoke("add_target_cmd", { shortcut_id, app, platform });
        await refresh();
      },
      [refresh]
    );
  
    const archiveTarget = useCallback(
      async (target_id: string) => {
        await invoke("archive_target_cmd", { target_id });
        await refresh();
      },
      [refresh]
    );
  
    return { targets, loading, addTarget, archiveTarget, refresh };
  }
  ```

- [ ] **Step 3: 创建 `src/hooks/useShortcuts.ts`**

  ```typescript
  import { useState, useEffect } from "react";
  import { invoke } from "@tauri-apps/api/core";
  import type { ShortcutInfo, Recommendation } from "../types";
  
  export function useShortcuts() {
    const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
    const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
    const [loading, setLoading] = useState(true);
  
    useEffect(() => {
      Promise.all([
        invoke<ShortcutInfo[]>("list_shortcuts_cmd"),
        invoke<Recommendation[]>("get_recommendations_cmd"),
      ])
        .then(([s, r]) => {
          setShortcuts(s);
          setRecommendations(r);
        })
        .catch((e) => console.error("shortcuts load failed:", e))
        .finally(() => setLoading(false));
    }, []);
  
    return { shortcuts, recommendations, loading };
  }
  ```

- [ ] **Step 4: 更新 `src/styles.css`**

  覆盖为如下内容（CSS 变量 + reset + 基础布局类）：

  ```css
  :root {
    --bg: #1e1e2e;
    --surface: #313244;
    --surface2: #45475a;
    --text: #cdd6f4;
    --text-dim: #6c7086;
    --accent: #89b4fa;
    --accent2: #a6e3a1;
    --warn: #f38ba8;
    --radius: 8px;
    --gap: 12px;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 14px;
    color: var(--text);
    background: var(--bg);
  }
  
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  
  body { min-height: 100vh; background: var(--bg); }
  
  .app { display: flex; flex-direction: column; height: 100vh; }
  
  .page { flex: 1; overflow-y: auto; padding: 20px; }
  
  .card {
    background: var(--surface);
    border-radius: var(--radius);
    padding: 16px;
    margin-bottom: var(--gap);
  }
  
  .btn {
    padding: 6px 14px;
    border-radius: var(--radius);
    border: none;
    cursor: pointer;
    font-size: 13px;
    background: var(--accent);
    color: var(--bg);
    font-weight: 600;
  }
  .btn:hover { opacity: 0.85; }
  .btn.secondary { background: var(--surface2); color: var(--text); }
  .btn.danger { background: var(--warn); }
  
  .kbd {
    background: var(--surface2);
    border-radius: 4px;
    padding: 2px 6px;
    font-family: monospace;
    font-size: 12px;
    margin: 0 2px;
  }
  
  .progress-bar {
    height: 6px;
    background: var(--surface2);
    border-radius: 3px;
    overflow: hidden;
    margin-top: 8px;
  }
  .progress-bar__fill {
    height: 100%;
    background: var(--accent2);
    transition: width 0.3s ease;
  }
  
  h2 { font-size: 18px; margin-bottom: 16px; }
  h3 { font-size: 15px; margin-bottom: 8px; }
  
  .row { display: flex; align-items: center; gap: var(--gap); }
  .spacer { flex: 1; }
  .dim { color: var(--text-dim); }
  ```

- [ ] **Step 5: 编译检查（TypeScript）**

  在项目根目录：

  ```
  pnpm exec tsc --noEmit
  ```

  预期：无类型错误。

- [ ] **Step 6: 提交**

  ```bash
  git add src/types.ts src/hooks/useTargets.ts src/hooks/useShortcuts.ts src/styles.css
  git commit -m "feat(frontend): add shared types, hooks, and design system CSS"
  ```

---

## Task 4: Dashboard 页 + NavBar + App 路由

**Files:**
- Create: `src/components/NavBar.tsx`
- Create: `src/components/TargetCard.tsx`
- Create: `src/pages/Dashboard.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: 创建 `src/components/NavBar.tsx`**

  ```tsx
  interface NavBarProps {
    active: string;
    onChange: (tab: string) => void;
  }
  
  const TABS = [
    { id: "dashboard", label: "本周目标" },
    { id: "library", label: "快捷键库" },
    { id: "history", label: "历史" },
    { id: "settings", label: "设置" },
  ];
  
  export function NavBar({ active, onChange }: NavBarProps) {
    return (
      <nav style={{
        display: "flex",
        gap: "4px",
        padding: "8px 16px",
        background: "var(--surface)",
        borderBottom: "1px solid var(--surface2)",
      }}>
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => onChange(tab.id)}
            style={{
              padding: "6px 16px",
              borderRadius: "var(--radius)",
              border: "none",
              background: active === tab.id ? "var(--accent)" : "transparent",
              color: active === tab.id ? "var(--bg)" : "var(--text)",
              cursor: "pointer",
              fontWeight: active === tab.id ? 600 : 400,
            }}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    );
  }
  ```

- [ ] **Step 2: 创建 `src/components/TargetCard.tsx`**

  进度条用过去 7 天 hits 总和 / 理论目标值（暂定 50 次/周为"满格"，UI 用百分比夹在 0~100）：

  ```tsx
  import { useState, useEffect } from "react";
  import { invoke } from "@tauri-apps/api/core";
  import type { ShortcutTarget, UsageRecord } from "../types";
  
  interface Props {
    target: ShortcutTarget;
    onArchive: (id: string) => void;
  }
  
  export function TargetCard({ target, onArchive }: Props) {
    const [usage, setUsage] = useState<UsageRecord[]>([]);
  
    useEffect(() => {
      invoke<UsageRecord[]>("get_usage_cmd", {
        shortcut_id: target.shortcut_id,
        days: 7,
      }).then(setUsage).catch(console.error);
    }, [target.shortcut_id]);
  
    const totalHits = usage.reduce((sum, r) => sum + r.hits, 0);
    const pct = Math.min(100, Math.round((totalHits / 50) * 100));
    const isMastered = pct >= 80;
  
    return (
      <div className="card">
        <div className="row">
          <span style={{ fontWeight: 600 }}>{target.shortcut_id}</span>
          {isMastered && (
            <span style={{ color: "var(--accent2)", fontSize: 12 }}>✓ 已掌握</span>
          )}
          <span className="spacer" />
          <button
            className="btn secondary"
            onClick={() => onArchive(target.id)}
            style={{ fontSize: 12, padding: "3px 10px" }}
          >
            归档
          </button>
        </div>
        <div className="dim" style={{ marginTop: 4, fontSize: 12 }}>
          <span>App: {target.app}</span>
          <span style={{ marginLeft: 12 }}>过去 7 天：{totalHits} 次</span>
        </div>
        <div className="progress-bar">
          <div
            className="progress-bar__fill"
            style={{
              width: `${pct}%`,
              background: isMastered ? "var(--accent2)" : "var(--accent)",
            }}
          />
        </div>
        <div className="dim" style={{ marginTop: 4, fontSize: 11 }}>
          {pct}% 进度（50 次 / 周 = 100%）
        </div>
      </div>
    );
  }
  ```

- [ ] **Step 3: 创建 `src/pages/Dashboard.tsx`**

  ```tsx
  import { useTargets } from "../hooks/useTargets";
  import { useShortcuts } from "../hooks/useShortcuts";
  import { TargetCard } from "../components/TargetCard";
  
  export function Dashboard() {
    const { targets, loading, addTarget, archiveTarget } = useTargets();
    const { recommendations } = useShortcuts();
  
    if (loading) return <div className="page dim">加载中…</div>;
  
    return (
      <div className="page">
        <h2>本周目标</h2>
        {targets.length === 0 ? (
          <p className="dim">还没有目标，去快捷键库添加一个吧。</p>
        ) : (
          targets.map((t) => (
            <TargetCard
              key={t.id}
              target={t}
              onArchive={archiveTarget}
            />
          ))
        )}
  
        {recommendations.length > 0 && (
          <>
            <h2 style={{ marginTop: 24 }}>推荐学习</h2>
            {recommendations.map((r) => (
              <div key={r.shortcut_id} className="card row">
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{r.action}</div>
                  {r.action_zh && <div className="dim" style={{ fontSize: 12 }}>{r.action_zh}</div>}
                  <div style={{ marginTop: 4 }}>
                    {r.keys.map((k) => <kbd key={k} className="kbd">{k}</kbd>)}
                  </div>
                </div>
                <button
                  className="btn"
                  onClick={() => addTarget(r.shortcut_id, "vscode", "windows")}
                >
                  添加目标
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    );
  }
  ```

- [ ] **Step 4: 更新 `src/App.tsx`**

  ```tsx
  import { useState } from "react";
  import { NavBar } from "./components/NavBar";
  import { Dashboard } from "./pages/Dashboard";
  import "./styles.css";
  
  // 其余页面先用占位符，Task 5 实现
  const Placeholder = ({ name }: { name: string }) => (
    <div className="page dim">{name} — 即将推出</div>
  );
  
  function App() {
    const [tab, setTab] = useState("dashboard");
  
    const renderPage = () => {
      switch (tab) {
        case "dashboard": return <Dashboard />;
        case "library": return <Placeholder name="快捷键库" />;
        case "history": return <Placeholder name="历史图表" />;
        case "settings": return <Placeholder name="设置" />;
        default: return null;
      }
    };
  
    return (
      <div className="app">
        <NavBar active={tab} onChange={setTab} />
        {renderPage()}
      </div>
    );
  }
  
  export default App;
  ```

- [ ] **Step 5: TypeScript 检查**

  ```
  pnpm exec tsc --noEmit
  ```
  预期：无类型错误。

- [ ] **Step 6: 启动开发服务器目视确认**

  ```
  pnpm tauri dev
  ```

  确认：
  - 顶部导航 4 个标签显示正常
  - Dashboard 页显示"还没有目标"或已有目标的进度卡片
  - 推荐区域显示 1~3 条推荐（若后端有数据）
  - 点击"添加目标"后卡片出现在目标列表中
  - 点击"归档"后卡片消失

- [ ] **Step 7: 提交**

  ```bash
  git add src/App.tsx src/components/NavBar.tsx src/components/TargetCard.tsx \
          src/pages/Dashboard.tsx
  git commit -m "feat(ui): add dashboard page with target cards, progress bars, and recommendations"
  ```

---

## Task 5: Library 页 + History 页 + Settings 页

**Files:**
- Create: `src/components/ShortcutRow.tsx`
- Create: `src/components/UsageChart.tsx`
- Create: `src/pages/Library.tsx`
- Create: `src/pages/History.tsx`
- Create: `src/pages/Settings.tsx`
- Modify: `src/App.tsx` (替换占位符)

依赖：`recharts`（图表库）

- [ ] **Step 1: 安装 recharts**

  ```
  pnpm add recharts
  ```

- [ ] **Step 2: 创建 `src/components/ShortcutRow.tsx`**

  ```tsx
  import type { ShortcutInfo } from "../types";
  
  interface Props {
    shortcut: ShortcutInfo;
    onAdd: (id: string) => void;
    added: boolean;
  }
  
  export function ShortcutRow({ shortcut, onAdd, added }: Props) {
    return (
      <div className="card row" style={{ marginBottom: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600 }}>
            {shortcut.action}
            {shortcut.action_zh && (
              <span className="dim" style={{ fontWeight: 400, marginLeft: 8, fontSize: 12 }}>
                {shortcut.action_zh}
              </span>
            )}
          </div>
          <div style={{ marginTop: 4 }}>
            {shortcut.keys.map((k) => <kbd key={k} className="kbd">{k}</kbd>)}
            <span className="dim" style={{ fontSize: 11, marginLeft: 8 }}>
              难度 {shortcut.difficulty} · {shortcut.category}
            </span>
          </div>
        </div>
        <button
          className={`btn ${added ? "secondary" : ""}`}
          onClick={() => onAdd(shortcut.id)}
          disabled={added}
        >
          {added ? "已添加" : "添加目标"}
        </button>
      </div>
    );
  }
  ```

- [ ] **Step 3: 创建 `src/components/UsageChart.tsx`**

  ```tsx
  import {
    LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  } from "recharts";
  import type { UsageRecord } from "../types";
  
  interface Props {
    usage: UsageRecord[];
    shortcutId: string;
  }
  
  export function UsageChart({ usage, shortcutId }: Props) {
    const data = [...usage]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => ({ date: r.date.slice(5), hits: r.hits })); // 显示 MM-DD
  
    if (data.length === 0) {
      return <div className="dim" style={{ padding: "16px 0" }}>暂无数据</div>;
    }
  
    return (
      <div>
        <div style={{ fontWeight: 600, marginBottom: 8 }}>{shortcutId}</div>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={data}>
            <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--text-dim)" }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--text-dim)" }} />
            <Tooltip
              contentStyle={{ background: "var(--surface)", border: "none", borderRadius: 8 }}
              labelStyle={{ color: "var(--text)" }}
            />
            <Line
              type="monotone"
              dataKey="hits"
              stroke="var(--accent)"
              strokeWidth={2}
              dot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  }
  ```

- [ ] **Step 4: 创建 `src/pages/Library.tsx`**

  ```tsx
  import { useState } from "react";
  import { useTargets } from "../hooks/useTargets";
  import { useShortcuts } from "../hooks/useShortcuts";
  import { ShortcutRow } from "../components/ShortcutRow";
  
  export function Library() {
    const { targets, addTarget } = useTargets();
    const { shortcuts, loading } = useShortcuts();
    const [search, setSearch] = useState("");
  
    const activeIds = new Set(targets.map((t) => t.shortcut_id));
  
    const filtered = shortcuts.filter((s) => {
      const q = search.toLowerCase();
      return (
        s.action.toLowerCase().includes(q) ||
        (s.action_zh ?? "").includes(q) ||
        s.keys.join("+").toLowerCase().includes(q)
      );
    });
  
    if (loading) return <div className="page dim">加载中…</div>;
  
    return (
      <div className="page">
        <h2>快捷键库</h2>
        <input
          type="text"
          placeholder="搜索快捷键…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            width: "100%",
            padding: "8px 12px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--surface2)",
            background: "var(--surface)",
            color: "var(--text)",
            marginBottom: 16,
            fontSize: 14,
          }}
        />
        {filtered.length === 0 ? (
          <div className="dim">没有找到匹配的快捷键</div>
        ) : (
          filtered.map((s) => (
            <ShortcutRow
              key={s.id}
              shortcut={s}
              added={activeIds.has(s.id)}
              onAdd={(id) => addTarget(id, "vscode", "windows")}
            />
          ))
        )}
      </div>
    );
  }
  ```

- [ ] **Step 5: 创建 `src/pages/History.tsx`**

  ```tsx
  import { useState, useEffect } from "react";
  import { invoke } from "@tauri-apps/api/core";
  import { useTargets } from "../hooks/useTargets";
  import { UsageChart } from "../components/UsageChart";
  import type { UsageRecord } from "../types";
  
  export function History() {
    const { targets } = useTargets();
    const [usageMap, setUsageMap] = useState<Record<string, UsageRecord[]>>({});
  
    useEffect(() => {
      targets.forEach((t) => {
        invoke<UsageRecord[]>("get_usage_cmd", {
          shortcut_id: t.shortcut_id,
          days: 30,
        }).then((records) => {
          setUsageMap((prev) => ({ ...prev, [t.shortcut_id]: records }));
        }).catch(console.error);
      });
    }, [targets]);
  
    if (targets.length === 0) {
      return <div className="page dim">还没有追踪目标，先到"快捷键库"添加目标。</div>;
    }
  
    return (
      <div className="page">
        <h2>30 天用量历史</h2>
        {targets.map((t) => (
          <div key={t.id} className="card" style={{ marginBottom: 16 }}>
            <UsageChart
              shortcutId={t.shortcut_id}
              usage={usageMap[t.shortcut_id] ?? []}
            />
          </div>
        ))}
      </div>
    );
  }
  ```

- [ ] **Step 6: 创建 `src/pages/Settings.tsx`**

  设置页 v1：只展示静态说明（通知时间为 UTC 12:00，即北京时间 20:00），为 v2 动态配置占位。

  ```tsx
  export function Settings() {
    return (
      <div className="page">
        <h2>设置</h2>
        <div className="card">
          <h3>每日摘要通知</h3>
          <p className="dim" style={{ marginTop: 8, lineHeight: 1.6 }}>
            ShortcutSage 每天 UTC 12:00（北京时间 20:00）发送一次每日使用摘要通知。
            <br />
            动态配置通知时间将在 v2 中支持。
          </p>
        </div>
        <div className="card">
          <h3>监控应用</h3>
          <p className="dim" style={{ marginTop: 8, lineHeight: 1.6 }}>
            目前监控全局键盘输入，与具体应用无关。应用过滤将在 v2 中支持。
          </p>
        </div>
        <div className="card">
          <h3>关于</h3>
          <p className="dim" style={{ marginTop: 8, lineHeight: 1.6 }}>
            ShortcutSage v1 — 通过被动监控建立键盘快捷键肌肉记忆。
          </p>
        </div>
      </div>
    );
  }
  ```

- [ ] **Step 7: 更新 `src/App.tsx` 替换占位符**

  将 `renderPage()` 中的占位符替换为真实页面：

  ```tsx
  import { useState } from "react";
  import { NavBar } from "./components/NavBar";
  import { Dashboard } from "./pages/Dashboard";
  import { Library } from "./pages/Library";
  import { History } from "./pages/History";
  import { Settings } from "./pages/Settings";
  import "./styles.css";
  
  function App() {
    const [tab, setTab] = useState("dashboard");
  
    const renderPage = () => {
      switch (tab) {
        case "dashboard": return <Dashboard />;
        case "library": return <Library />;
        case "history": return <History />;
        case "settings": return <Settings />;
        default: return null;
      }
    };
  
    return (
      <div className="app">
        <NavBar active={tab} onChange={setTab} />
        {renderPage()}
      </div>
    );
  }
  
  export default App;
  ```

- [ ] **Step 8: TypeScript 检查**

  ```
  pnpm exec tsc --noEmit
  ```
  预期：无错误。

- [ ] **Step 9: 目视验收**

  ```
  pnpm tauri dev
  ```

  检查清单：
  - [ ] 快捷键库页：显示列表，搜索框可过滤，"添加目标"后变为"已添加"
  - [ ] 历史页：已有目标显示折线图（有数据时），无目标时显示提示
  - [ ] 设置页：3 个卡片正常显示
  - [ ] 导航切换流畅，无白屏/报错

- [ ] **Step 10: 提交**

  ```bash
  git add src/components/ShortcutRow.tsx src/components/UsageChart.tsx \
          src/pages/Library.tsx src/pages/History.tsx src/pages/Settings.tsx \
          src/App.tsx
  git commit -m "feat(ui): add library, history, and settings pages"
  ```

---

## 自检（Spec Coverage）

| 设计规格要求 | 覆盖任务 |
|---|---|
| 本周目标 + 进度条 | Task 4（TargetCard + Dashboard） |
| 历史用量图表（每快捷键、每周）| Task 5（UsageChart + History） |
| 浏览快捷键库、手动添加目标 | Task 5（Library + ShortcutRow） |
| 设置：通知模式、DND | Task 5（Settings — v1 静态说明） |
| 系统托盘 | Task 2 |
| 每日摘要通知 | Task 2（notification.rs + 60s 轮询） |
| 推荐算法：新用户按难度、老用户按低命中 | Task 1（recommendation.rs） |
| "已掌握"标准：progress ≥ 80% | Task 4（TargetCard isMastered 判断） |
