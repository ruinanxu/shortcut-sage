# Regression Watchlist

**目的**：本文件只记录**仍有回归风险**的 bug —— 即没有自动测试守护、AI/人改动易再次踩中的坑。
**已被测试/守卫覆盖**的历史 bug 见 `BUGS_RESOLVED.md`。

每次改动 `src/windows/pill/`、`src-tauri/src/lib.rs`、`src-tauri/src/db/schedule.rs` 前请扫一眼。

---

## 自动守卫（先于本文件触发）

```bash
pnpm check:regressions   # scripts/check-regressions.sh
pnpm test:unit           # vitest，含 BUG-002/BUG-007 断言
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

CI / pre-commit 应同时运行这三条。任一失败即对应一条 BUG 重现。

---

## RISK-A：跨窗口数据同步

任何写入 DB 的 Tauri command 都必须 `app_handle.emit(...)` 至少一个事件，否则 Today / Pill / 其他窗口看到的是过期数据。当前事件契约：

| 事件 | 触发命令（已知） |
|---|---|
| `targets:changed` | `add_target_cmd`, `archive_target_cmd` |
| `schedule:updated` | 上面两个 + `replace_today_slot_cmd`, `set_schedule_strategy` |
| `checkin:recorded` | `record_checkin_cmd` |

**回归触发条件**：
- 新增任何写 DB 的 command 而忘记 emit
- 修改命令但没补上对应事件
- 前端某个 hook 没 listen 这些事件

**没有自动测试覆盖**。改 `src-tauri/src/lib.rs` 时人肉对照本表。

---

## RISK-B：Pill 窗口拖拽 / 双击冲突

Pill 的拖拽和"双击打开主窗"在同一个 div 上，CSS 一改容易互相干扰。守则：

1. **拖拽必须用 JS** `getCurrentWindow().startDragging()`，**禁止** CSS `-webkit-app-region: drag`（已有 grep 守卫）
2. **每个 `<div className="pill ...">` 渲染分支**都要带 `onContextMenu={handleContextMenu}` + `onDoubleClick={handleOpenApp}`（已有 grep + vitest 双重守卫）
3. **右键菜单是原生 Tauri Menu**（`show_pill_menu` command），**不要**改回 React 自绘菜单 —— 自绘菜单会再次踩"窗口边界裁切 / 失焦不关闭"系列 bug
4. **窗口必须保持不透明** (`transparent: false` in tauri.conf.json) —— 透明窗口的隐藏区域会拦截下方 app 的点击事件

---

## RISK-C：跨日 / 时区边界

- `daily_schedule` 用本地日期字符串 `YYYY-MM-DD`（`chrono::Local::now()`），跨天逻辑依赖系统时钟
- Streak 计算 `streak()` 在 `db/schedule.rs` 假设连续日期没有空缺
- 如果用户改系统时区或时间，可能出现"今日"漂移

**没有自动测试覆盖时区切换**。改 schedule.rs 任何日期相关函数时手测：手动改系统日期 +1 天，确认 streak、is_complete、ensure_today_slots 行为正确。

---

## RISK-D：Mutex poison 不可恢复

`Arc<Mutex<Connection>>` 一旦某个 command panic，所有后续 `state.lock()` 永久返回 poisoned error。当前所有 command 都通过 `map_err(|e| e.to_string())?` 把这个错误冒给前端，但前端没有"数据库不可用"的全局错误处理。

**没有自动测试**。理论上不该 panic，但 unwrap/expect 是隐患来源。改 Rust 时优先 `?` + `Result`。

---

## RISK-E：前后端类型漂移

`ShortcutInfo` / `TodayStatus` / `SlotStatus` 在 Rust 和 TS 各定义一份。Rust 加字段不会让 TS 编译失败，反之亦然。

**没有自动同步**。修改任一边时手动更新另一边：
- Rust: `src-tauri/src/lib.rs`（结构体）
- TS: `src/types.ts`
- E2E mock: `src/test/setup.ts` defaultResponses

**长期**：考虑引入 `ts-rs` 或 `specta` 自动生成 TS 类型。

---

## RISK-F：测试 mock 与真实 IPC 漂移

E2E / unit 的 invoke mock 是手写的 `defaultResponses` 表（`src/test/setup.ts`）。新增/重命名 Rust command 时 mock 不会自动同步，导致：
- 测试通过但实际 release 调用未注册的命令
- mock 用 snake_case key 但前端真实代码已经全用 camelCase（BUG-018 历史）

**残余风险**：每次 invoke 调用的 args 必须用 camelCase（已有 grep 守卫），但 mock 内部 key 也要保持 camelCase 才能匹配。

---

## 添加新 RISK 条目的标准

只有当满足下面**全部**条件时才往这里加：
1. 已经踩过至少一次（不是理论上的）
2. 没有简单的自动检测能盖住
3. 改动相关代码时容易再次踩中

否则要么**写自动测试 / 守卫**移到 RESOLVED，要么删掉。

文档不是替代测试，是**测试盖不住的最后一道纸面防线**。保持 ≤ 100 行，超过就该升级覆盖手段。
