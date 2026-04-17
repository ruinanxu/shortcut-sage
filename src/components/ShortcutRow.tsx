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
          {shortcut.keys.map((k) => (
            <kbd key={k} className="kbd">{k}</kbd>
          ))}
          <span className="dim" style={{ marginLeft: 8, fontSize: 11 }}>
            难度 {shortcut.difficulty} · {shortcut.category}
          </span>
        </div>
      </div>
      <button
        className={`btn${added ? " secondary" : ""}`}
        onClick={() => !added && onAdd(shortcut.id)}
        disabled={added}
      >
        {added ? "已添加" : "添加目标"}
      </button>
    </div>
  );
}
