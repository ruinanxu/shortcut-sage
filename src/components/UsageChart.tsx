import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from "recharts";
import type { UsageRecord } from "../types";

interface Props {
  shortcutId: string;
}

export function UsageChart({ shortcutId }: Props) {
  const { t } = useTranslation();
  const [data, setData] = useState<UsageRecord[]>([]);

  useEffect(() => {
    invoke<UsageRecord[]>("get_usage_cmd", { shortcut_id: shortcutId, days: 30 })
      .then(setData)
      .catch(console.error);
  }, [shortcutId]);

  if (data.length === 0) {
    return <div className="dim" style={{ fontSize: 12, padding: "8px 0" }}>{t("history.noData", { defaultValue: "暂无使用数据" })}</div>;
  }

  // Fix #6: Sort ascending so X-axis reads left-to-right chronologically
  const chartData = [...data]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => ({
    date: r.date.slice(5),
    hits: r.hits,
  }));

  return (
    <ResponsiveContainer width="100%" height={120}>
      <LineChart data={chartData}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--surface2)" />
        <XAxis dataKey="date" tick={{ fill: "var(--text-dim)", fontSize: 10 }} />
        <YAxis tick={{ fill: "var(--text-dim)", fontSize: 10 }} />
        <Tooltip
          contentStyle={{ background: "var(--surface)", border: "none", color: "var(--text)" }}
        />
        <Line type="monotone" dataKey="hits" stroke="var(--accent)" dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
