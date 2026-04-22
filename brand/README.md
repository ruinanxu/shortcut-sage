# Brand assets

ShortcutSage 的 sprout 标识全套资产。**只编辑 `svg/` 下的源文件**，所有 PNG / ICO / ICNS 都从 SVG 生成。

## 目录

```
brand/
├── README.md              ← 你在这里
├── logo-mockups.html      ← 8 个备选方向（已选 sprout）
├── sprout-kit.html        ← 选定方向的完整 kit 预览（浏览器打开）
├── svg/                   ← 源文件，所有改动从这里开始
│   ├── master.svg              主标识 1024×1024（深色键帽 + 双叶 + 嫩芽）
│   ├── master-mini.svg         ≤32px favicon 用的精简版
│   ├── mono.svg                单色版（currentColor，可染任意颜色）
│   ├── windows-icon.svg        Windows 全填充版（小圆角，无外边距）
│   ├── apple-touch.svg         iOS / Safari pinned tab
│   ├── wordmark-horizontal.svg 横版 logo + 文字
│   ├── wordmark-stacked.svg    竖版 logo + 文字 + tagline
│   ├── social-card.svg         GitHub social preview 1200×630
│   └── readme-hero.svg         README 顶部 banner 1600×360
├── png/                   ← 自动生成，勿手改
└── icons/
    ├── icon.ico                Windows 多分辨率（16/24/32/48/64/128/256）
    └── icon.icns               macOS 多分辨率（16/32/64/128/256/512/1024）
```

## 重新生成

```bash
pnpm build:brand
```

脚本：`scripts/build-brand-assets.mjs`。依赖 `sharp` + `png-to-ico` + `png2icons`（已在 devDependencies）。

## 使用建议

| 场景 | 用哪个 |
|---|---|
| Tauri 桌面 app icon (macOS) | `icons/icon.icns` |
| Tauri 桌面 app icon (Windows) | `icons/icon.ico` |
| Tauri `bundle.icon` PNG 列表 | `png/macos-{32,128,256,512,1024}.png` 或 `windows-*.png` |
| 网页 favicon | `png/favicon-{16,24,32,48,64,96,128,256}.png` |
| iOS 主屏 / Safari pinned | `png/apple-touch-180.png` |
| GitHub repo Social preview | `png/social-card-1200x630.png` |
| README 顶部 hero | `png/readme-hero-1600x360.png` |
| 文档 / 演讲 wordmark | `png/wordmark-horizontal.png` 或 `wordmark-stacked.png` |
| 单色场景（印刷 / 邮件签名） | `svg/mono.svg`（用 CSS `color:` 染色） |

## 配色

| 角色 | Hex | 用法 |
|---|---|---|
| Sprout primary | `#4ade80` | 嫩芽、主茎、tip bud、wordmark 中 "Sage" |
| Sprout secondary | `#22c55e` | 背叶（叶片层次） |
| Keycap base | `#16161a` → `#2c2c34` | 键帽渐变 |
| Edge / inset | `rgba(255,255,255,0.10)` | 键帽 1px 描边 + 顶部高光 |

## 安全区

- 外圆角 = 172/1024 ≈ **22%**（macOS Squircle 兼容）
- 内安全区 = 680/1024 ≈ **66%**（标识图形完全在内）
- 标识中心：`(512, 512)`

## 替换 Tauri 默认图标

目前 `src-tauri/icons/` 还是 Tauri scaffold 的占位图标。要替换：

```bash
cp brand/icons/icon.ico  src-tauri/icons/icon.ico
cp brand/icons/icon.icns src-tauri/icons/icon.icns
cp brand/png/macos-32.png       src-tauri/icons/32x32.png
cp brand/png/macos-128.png      src-tauri/icons/128x128.png
cp brand/png/macos-256.png      src-tauri/icons/128x128@2x.png
```

然后 `pnpm tauri build` 即生效。
