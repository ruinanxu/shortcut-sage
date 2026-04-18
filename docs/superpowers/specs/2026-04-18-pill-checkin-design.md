# Design: ShortcutSage Pill + 打卡系统

**Date:** 2026-04-18
**Status:** Approved

---

## Problem

现有 app 是一个普通桌面窗口，用户需要主动打开才能看到快捷键目标。这与肌肉记忆训练的核心需求矛盾——训练需要持续的、低摩擦的上下文提醒，而不是用户主动回忆要练什么。

## Goal

在用户工作的同时，通过一个常驻顶部药丸条（pill），持续展示今日练习快捷键，并提供一键打卡记录使用行为。App 窗口作为设置和统计入口，首页改为"今日"视角。

## Non-Goals

- 不做 OS 级键盘监控（隐私/权限问题）
- 不改动现有 Library / Statistics / Settings 页面（后续迭代）
- 不做 pill 窗口动画展开/收缩（方案 3，风险高，后续迭代）

---

## Architecture

### 双窗口模型

| 窗口 | 类型 | 用途 |
|------|------|------|
| **Pill 窗口** | always-on-top, 透明无边框 | 常驻提醒 + 快速打卡 |
| **App 窗口** | 普通窗口（现有） | 设置、查看统计、切换目标 |

两窗口通过 **Tauri event bus** 通信：
- `checkin:recorded` — pill 打卡后通知 app 刷新 streak
- `schedule:updated` — app 更换今日目标后通知 pill 刷新显示

### 数据层

在现有 SQLite（`src-tauri/src/db/`）新增两张表：

```sql
-- 每日调度表：记录每天分配的练习快捷键
CREATE TABLE daily_schedule (
  date        TEXT PRIMARY KEY,  -- YYYY-MM-DD
  shortcut_id INTEGER NOT NULL,
  strategy    TEXT NOT NULL DEFAULT 'sequential',  -- sequential | weakest | manual
  FOREIGN KEY (shortcut_id) REFERENCES shortcuts(id)
);

-- 打卡记录表
CREATE TABLE checkins (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  shortcut_id  INTEGER NOT NULL,
  checked_at   TEXT NOT NULL,  -- ISO 8601 timestamp
  FOREIGN KEY (shortcut_id) REFERENCES shortcuts(id)
);
```

Streak 计算：查询 `checkins` 按自然日去重，从今天往前找连续有记录的天数。

---

## Pill 窗口

### 显示内容

```
[ ⌘K  删除行  |  ✓ 用了 ]
```

- 左侧：键位 badge（monospace，底部 border 模拟按键感）+ 功能名称
- 右侧分隔线后：打卡按钮"✓ 用了"

### 交互

| 操作 | 结果 |
|------|------|
| 点"✓ 用了" | 写入 checkins，2秒变绿显示"✓ 已打卡！"，恢复原状 |
| 点键位/名称区域 | 打开/激活 App 窗口，跳转今日页面 |
| 右键 pill | 上下文菜单：更换今日目标、查看统计、退出 |

### Tauri 配置

```json
// tauri.conf.json 新增 pill 窗口
{
  "label": "pill",
  "title": "ShortcutSage",
  "decorations": false,
  "transparent": true,
  "alwaysOnTop": true,
  "skipTaskbar": true,
  "width": 260,
  "height": 40,
  "x": "right-offset-20",
  "y": "top-offset-40",
  "resizable": false
}
```

---

## App 窗口改版（首页）

### 现有首页问题

- 空状态无任何引导
- 无数据时 CTA 不可点击
- 没有"今日"概念

### 新首页设计

```
┌─────────────────────────────┐
│  今日练习                    │
│                              │
│  ┌────────────────────────┐  │
│  │  ⌘K                    │  │
│  │  删除行                 │  │
│  │  VS Code               │  │
│  └────────────────────────┘  │
│                              │
│  🔥 连续 7 天                │
│  今日已打卡 3 次             │
│                              │
│  [更换今日目标]  [查看历史]  │
└─────────────────────────────┘
```

- 大字展示今日快捷键（键位 + 功能名 + 所属应用）
- Streak 数字 + 今日打卡次数
- 两个次要操作：手动更换目标、查看打卡历史

### 空状态处理

首次使用时，首页显示引导：
1. "选择你要练习的应用" → 跳转 Library 页
2. Library 页预置常用快捷键包（VS Code、浏览器等）供一键导入

---

## Daily Schedule 逻辑

### 默认策略：Sequential（每日一键，顺序轮转）

从用户已添加的快捷键库中，按添加顺序每日分配一个，到底后循环。每天 00:00 本地时间自动生成当日记录（若尚未生成）。

### 可切换策略（设置页）

| 策略 | 说明 |
|------|------|
| **Sequential**（默认） | 顺序轮转，节奏感强 |
| **Weakest first** | 优先分配历史打卡次数最少的键 |
| **Manual** | 用户在 app 里手动选择今日目标 |

---

## Implementation Phases

### Phase 1 — Pill 窗口 MVP
- 新建 Tauri pill 窗口（always-on-top, 透明）
- React pill 组件（显示今日键 + 打卡按钮）
- 打卡逻辑（写 DB + 绿色反馈动画）
- Daily schedule：sequential 策略

### Phase 2 — App 首页改版
- 重写 Home 页面为"今日"视角
- Streak 计算与展示
- 空状态引导流程
- Library 预置快捷键包

### Phase 3 — 策略切换 + 历史
- Settings 页增加调度策略选项
- 打卡历史日历视图
- Weakest-first 策略实现

---

## Open Questions

- Pill 窗口初始位置：固定右上角还是用户可拖拽？（建议先固定，后续加拖拽）
- 应用切换时 pill 显示的快捷键是否跟随当前激活应用？（超出当前范围，Phase 3+ 考虑）
