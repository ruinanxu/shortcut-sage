# Resolved Bugs Archive

历史 bug 记录。下面每条要么已被自动测试覆盖，要么是一次性事故无回归风险，移到此处归档。
**当前活跃的回归风险见 `BUGS.md`。**

---

## Pill 浮窗

### BUG-001: Pill 无法拖拽
- **现象**：Pill 浮窗不能拖动位置
- **根因**：Tauri v2 的 `startDragging()` 需要 `core:window:allow-start-dragging` capability
- **修复**：`capabilities/default.json` 添加权限 + JS `getCurrentWindow().startDragging()`
- **守护**：手动 capability 配置；改窗口权限时人工核对

### BUG-002: Pill 右键菜单不弹出
- **现象**：右键 Pill 无反应
- **根因**：CSS `-webkit-app-region: drag` 在 WebView2 拦截所有鼠标事件
- **修复**：移除 CSS drag，纯 JS `startDragging()`；`onContextMenu` 在 `.pill` 上
- **守护**：`scripts/check-regressions.sh` grep + `PillApp.test.tsx` 4 个分支断言

### BUG-003: Pill 右键菜单被裁切
- **现象**：多行 Pill 右键菜单显示不全
- **根因**：`#root` 设了 `overflow: hidden`，React 自绘菜单超出窗口被裁切
- **彻底解决**：右键菜单换成原生 Tauri Menu（2026-04-22），不再受窗口边界约束
- **守护**：见 `BUGS.md` RISK-B 第 3 条（不要改回 React 自绘菜单）

### BUG-004: Pill 右键菜单失焦不消失
- **现象**：点击 Pill 窗口外部菜单不关闭
- **根因**：React 自绘菜单的失焦逻辑在小窗口里失效
- **彻底解决**：右键菜单换成原生 Tauri Menu（2026-04-22），由 OS 管理生命周期

### BUG-005: Pill 只显示一个目标
- **现象**：添加 3 个目标但 Pill 只显示 1 行
- **根因**：`ensure_today_schedule` 短路逻辑 + add 后未刷新
- **修复**：刷新流程改为 ensure → get_today_status；`add_target_cmd` 写新 slot
- **守护**：Rust `ensure_today_slots_*` 单元测试

### BUG-006: Pill 背景不透明
- **现象**：Pill 胶囊周围有矩形不透明区域
- **根因**：WebView2 默认不透明，`transparent: true` 只作用于窗口框架
- **修复**：Rust `pill.set_background_color(Color(0,0,0,0))` + html/body `background: transparent !important`
- **守护**：一次性配置，回归概率低

### BUG-007: 双击 Pill 打开面板功能丢失
- **现象**：双击 Pill 无反应
- **根因**：5 处 `.pill` div 中漏了 `onDoubleClick`
- **修复**：所有分支补上
- **守护**：`scripts/check-regressions.sh` grep + `PillApp.test.tsx` 4 个分支断言

### BUG-008: 双击 Pill 导致面板闪烁
- **现象**：面板已打开时双击 Pill 闪烁
- **根因**：`show_main_window` 无条件切 always_on_top
- **修复**：先检查 `is_visible() && is_focused()`，命中直接 return
- **守护**：`show_main_window` 实现内固化，回归概率低

---

## 数据同步

### BUG-009: 添加/删除目标后 Today 和 Pill 不同步
- **修复**：`add_target_cmd` / `archive_target_cmd` emit `targets:changed` + `schedule:updated`
- **守护**：见 `BUGS.md` RISK-A（人工核对事件契约）

### BUG-010: 隐藏窗口接收不到事件
- **现象**：先用 Pill 操作再打开主窗口，Today 显示空
- **根因**：主窗口隐藏时 WebView 可能不接收 IPC 事件
- **修复**：Today 加 `window.focus` 监听重新 loadAll
- **守护**：固化在 Today.tsx，回归概率低

### BUG-011: 策略变更后不刷新
- **修复**：`set_schedule_strategy` 加 `app_handle.emit('schedule:updated')`
- **守护**：见 `BUGS.md` RISK-A

---

## IPC / 参数

### BUG-012: 添加目标"添加失败"
- **根因**：Tauri v2 自动 snake_case → camelCase；前端用了 snake_case key
- **修复**：所有 invoke 第二参数 key 改 camelCase
- **守护**：`scripts/check-regressions.sh` grep `invoke(... { foo_bar:`

### BUG-013: 跨 app 快捷键不显示
- **根因**：`list_shortcuts_cmd` 只加载一个 vscode 文件
- **修复**：新增 `list_all_shortcuts_cmd` 加载所有文件
- **守护**：固化在 lib.rs

---

## 数据库

### BUG-014: 归档后重新添加不生效
- **根因**：`ON CONFLICT DO NOTHING` 跳过归档行
- **修复**：`ON CONFLICT DO UPDATE SET status='active', added_at=?5`
- **守护**：Rust `add_target` 单元测试

### BUG-015: 删除目标后 schedule slot 残留
- **修复**：`archive_target_cmd` 同时 DELETE 当天 schedule
- **加固**：`build_today_status` 在 active 为空时调 `clear_today_unchecked_slots`（2026-04-21）
- **守护**：`clear_today_unchecked_slots_*` Rust 单元测试

---

## UI / 样式

### BUG-016: Windows 默认滚动条
- **修复**：自定义 `::-webkit-scrollbar`；`html/body` `overflow: hidden`
- **守护**：`scripts/check-regressions.sh` 检查 html/body overflow

### BUG-017: 关闭面板后无法重新打开
- **根因**：默认 close 销毁窗口
- **修复**：`on_window_event` 拦截 main 的 `CloseRequested` 改为 `hide()`
- **守护**：固化在 lib.rs `setup`

---

## E2E Mock

### BUG-018: E2E mock 参数名不匹配
- **修复**：mock 参数 key 改 camelCase；mock add/archive 也 emit 事件
- **守护**：见 `BUGS.md` RISK-F（手工同步）

### BUG-019: E2E mock TodayStatus 结构过时
- **修复**：mock 返回新结构 `{ slots, streak, is_complete }`
- **守护**：见 `BUGS.md` RISK-F

### BUG-020: 透明 pill 窗口拦截下方 app 点击
- **现象**：点击 pill 旁边其他 app 的按钮不生效
- **根因**：pill 窗口 `transparent: true` + 高度 400px，但实际可见的胶囊只有 38px。透明区仍接收鼠标事件，把下面 app 的点击吃掉
- **彻底解决**（2026-04-22）：改 `transparent: false`，窗口高度收到 200，背景 off-black `#0e0e10` 实色。同时右键菜单换原生 Tauri Menu，不再需要预留多余高度
- **守护**：见 `BUGS.md` RISK-B 第 4 条（不要再开 transparent）
