export function Settings() {
  return (
    <div className="page">
      <h2>设置</h2>
      <div className="card">
        <h3>每日摘要通知</h3>
        <p className="dim" style={{ marginTop: 8, fontSize: 13 }}>
          每天 20:00（北京时间）自动发送今日快捷键使用摘要。
        </p>
      </div>
      <div className="card">
        <h3>版本</h3>
        <p className="dim" style={{ marginTop: 8, fontSize: 13 }}>ShortcutSage v0.1 — Phase 2</p>
      </div>
    </div>
  );
}
