# ShortcutSage Bug 记录

记录已发现和修复的 Bug，以及 AI 改代码时容易引入的 regression。每次改代码前应对照检查。

---

## Pill 浮窗相关

### BUG-001: Pill 无法拖拽
- **现象**: Pill 浮窗不能拖动位置
- **根因**: Tauri v2 的 `startDragging()` API 需要 `core:window:allow-start-dragging` 权限，capabilities 中缺失
- **修复**: `capabilities/default.json` 添加权限 + JS `handlePillMouseDown` 调用 `getCurrentWindow().startDragging()`
- **回归风险**: 不要用 CSS `-webkit-app-region: drag`，会吞掉右键和双击事件

### BUG-002: Pill 右键菜单不弹出
- **现象**: 右键 Pill 无反应
- **根因**: CSS `-webkit-app-region: drag` 在 WebView2 原生层拦截了所有鼠标事件（包括右键）
- **修复**: 移除 CSS drag，完全用 JS `startDragging()` 方案；`onContextMenu` 放在 `.pill` div 上
- **回归风险**: 每次改 PillApp.css 时检查不能出现 `-webkit-app-region: drag`

### BUG-003: Pill 右键菜单被裁切
- **现象**: 多行 Pill 右键菜单显示不全
- **根因**: `#root` 设了 `overflow: hidden`，菜单超出 Pill 元素被裁切
- **修复**: `#root` 改为 `overflow: visible`；窗口高度从 200→400px

### BUG-004: Pill 右键菜单失焦不消失
- **现象**: 点击 Pill 窗口外部菜单不关闭
- **根因**: `position: fixed; inset: 0` 遮罩层在小窗口（320×400）中无法覆盖窗口外
- **修复**: 用 `window.blur` + `document.mousedown` + `Escape` 键三种方式关闭

### BUG-005: Pill 只显示一个目标
- **现象**: 添加了 3 个目标但 Pill 只显示 1 行
- **根因**: `ensure_today_schedule` 有短路逻辑（已有 slots 就直接返回），新 slot 是 `add_target_cmd` 后插入的但刷新时 ensure 返回旧数据
- **修复**: 刷新流程改为先调 `ensure_today_schedule` 再调 `get_today_status`

### BUG-006: Pill 背景不透明
- **现象**: Pill 胶囊周围有矩形不透明区域
- **根因**: WebView2 默认不透明背景，`transparent: true` 只作用于窗口框架
- **修复**: Rust 侧调 `pill.set_background_color(Color(0,0,0,0))` + html/body `background: transparent !important`

### BUG-007: 双击 Pill 打开面板功能丢失
- **现象**: 双击 Pill 无反应
- **根因**: 代码重构时 `onDoubleClick={handleOpenApp}` 没加到所有 `.pill` div 上
- **修复**: 5 处 `.pill` div 全部加 `onDoubleClick`
- **回归风险**: 新增 Pill 渲染路径时必须包含 `onDoubleClick`

### BUG-008: 双击 Pill 导致面板闪烁
- **现象**: 面板已打开时双击 Pill 导致闪烁
- **根因**: `show_main_window` 无条件执行 `set_always_on_top(true/false)` 切换
- **修复**: 先检查 `is_visible()` + `is_focused()`，已可见有焦点则直接 return

---

## 数据同步相关

### BUG-009: 添加/删除目标后 Today 页和 Pill 不同步
- **现象**: 在快捷键库添加目标后，Today 页和 Pill 仍显示旧状态
- **根因**: 各页面独立管理状态，`add_target_cmd`/`archive_target_cmd` 没发事件通知
- **修复**: 两个命令都 emit `targets:changed` + `schedule:updated` 事件；`useTargets` hook 和 Today 页监听这些事件
- **回归风险**: 新增修改目标的命令时必须 emit 这两个事件

### BUG-010: Today 页和 Pill 数据不一致（隐藏窗口）
- **现象**: 先通过 Pill 操作，再打开主窗口，Today 页显示空
- **根因**: 主窗口隐藏时 WebView 可能不接收 Tauri IPC 事件
- **修复**: Today 页加 `window.focus` 事件监听，窗口获焦时重新 loadAll

### BUG-011: 策略变更后不刷新
- **现象**: 在设置里改策略，Today/Pill 无变化
- **根因**: `set_schedule_strategy` 没有 emit `schedule:updated`
- **修复**: 函数签名加 `app_handle`，末尾 emit 事件

---

## IPC / 参数相关

### BUG-012: 添加目标显示"添加失败"
- **现象**: Release build 中点击"添加目标"始终失败
- **根因**: Tauri v2 自动将 Rust snake_case 参数映射为 JS camelCase，但前端用了 `{ shortcut_id }` 而不是 `{ shortcutId }`
- **修复**: `useTargets.ts` 中 `shortcut_id` → `shortcutId`，`target_id` → `targetId`；`UsageChart.tsx` 同理
- **回归风险**: 每次新增 invoke 调用时参数名必须用 camelCase

### BUG-013: 跨 app 快捷键不显示
- **现象**: 添加了 emacs 的快捷键但 Today/Pill 找不到
- **根因**: `list_shortcuts_cmd` 只加载 vscode-windows.json 一个文件
- **修复**: 新增 `list_all_shortcuts_cmd` 加载所有 app 文件；Today/Pill 改用此命令
- **回归风险**: Today.tsx 的 `loadAll` 里也有直接 invoke，不要忘记改

---

## 数据库相关

### BUG-014: 归档后重新添加不生效
- **现象**: 取消添加快捷键后再次添加无反应
- **根因**: SQL 用 `ON CONFLICT DO NOTHING`，归档行仍在表中，再次 INSERT 被跳过
- **修复**: 改为 `ON CONFLICT DO UPDATE SET status = 'active', added_at = ?5`

### BUG-015: 删除目标后 schedule slot 残留
- **现象**: 删除目标后 Pill 仍显示该目标
- **根因**: `archive_target_cmd` 只归档 target 表，没清理 daily_schedule
- **修复**: 归档时同时 `DELETE FROM daily_schedule WHERE date = today AND shortcut_id = ?`

---

## UI / 样式相关

### BUG-016: 滚动条与深色主题不搭
- **现象**: 首次打开就有 Windows 默认灰白滚动条
- **修复**: 自定义 `::-webkit-scrollbar` 样式；`html/body` 设 `overflow: hidden`，只在 `.page` 滚动

### BUG-017: 关闭面板后无法重新打开
- **现象**: 关闭主窗口后点 Pill/托盘打不开
- **根因**: 默认关闭行为销毁窗口，`get_webview_window("main")` 返回 None
- **修复**: `on_window_event` 拦截 main 的 `CloseRequested`，改为 `hide()`

---

## E2E Mock 相关

### BUG-018: E2E mock 参数名不匹配
- **现象**: E2E 测试通过但真实构建失败
- **根因**: mock 中 `add_target_cmd` 读 `args?.["shortcut_id"]`，但实际 invoke 发的是 `shortcutId`
- **修复**: mock 参数名改为 camelCase；mock 的 add/archive 也要 emit 事件

### BUG-019: E2E mock TodayStatus 结构过时
- **现象**: 新增多 slot 后 E2E 测试全挂
- **根因**: mock 还返回旧结构 `{ schedule, checkin_count }`，实际是 `{ slots: [...], streak, is_complete }`
- **修复**: 更新 mock 的 `ensure_today_schedule` / `get_today_status` 返回新结构
