import type { CSSProperties, ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export const CHART_COLORS = Array.from({ length: 6 }, (_, i) => `var(--chart-${i + 1})`);
const tint = (series: Series[]) => series.map((s, i) => ({ ...s, color: CHART_COLORS[i % 6] }));

export const tooltipStyle: CSSProperties = {
  background: "var(--color-ink-850)",
  border: "1px solid var(--color-ink-600)",
  borderRadius: 12,
  fontSize: 12,
  color: "var(--color-ink-100)",
  boxShadow: "0 18px 40px rgba(0,0,0,0.55)",
};

export interface Series {
  key: string;
  name: string;
  color: string;
}

const axisProps = {
  tick: { fill: "var(--color-ink-300)", fontSize: 11 },
  axisLine: false,
  tickLine: false,
} as const;

export function TrendArea({
  data,
  xKey,
  series,
  height = 220,
  stacked = false,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: Series[];
  height?: number;
  stacked?: boolean;
}) {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <defs>
            {tint(series).map((s) => (
              <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.55} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey={xKey} {...axisProps} minTickGap={18} />
          <YAxis {...axisProps} allowDecimals={false} width={44} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: "var(--chart-grid)" }} />
          {tint(series).map((s) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.name}
              stroke={s.color}
              strokeWidth={2.8}
              fill={`url(#grad-${s.key})`}
              stackId={stacked ? "1" : undefined}
              dot={false}
              activeDot={{ r: 4 }}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SeriesBar({
  data,
  xKey,
  series,
  height = 220,
  stacked = false,
  layout = "horizontal",
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: Series[];
  height?: number;
  stacked?: boolean;
  layout?: "horizontal" | "vertical";
}) {
  const vertical = layout === "vertical";
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <BarChart
          data={data}
          layout={layout}
          margin={{ top: 8, right: 12, left: vertical ? 8 : -18, bottom: 0 }}
          barCategoryGap={vertical ? "22%" : "30%"}
        >
          <CartesianGrid stroke="var(--chart-grid)" vertical={vertical} horizontal={!vertical} />
          {vertical ? (
            <>
              <XAxis type="number" {...axisProps} allowDecimals={false} />
              <YAxis type="category" dataKey={xKey} {...axisProps} width={96} />
            </>
          ) : (
            <>
              <XAxis dataKey={xKey} {...axisProps} minTickGap={12} />
              <YAxis {...axisProps} allowDecimals={false} width={44} />
            </>
          )}
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--chart-grid)" }} />
          {tint(series).map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={vertical ? [0, 6, 6, 0] : [6, 6, 0, 0]} stackId={stacked ? "1" : undefined} maxBarSize={38} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SeriesLine({
  data,
  xKey,
  series,
  height = 220,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: Series[];
  height?: number;
}) {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey={xKey} {...axisProps} minTickGap={18} />
          <YAxis {...axisProps} width={48} domain={["auto", "auto"]} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: "var(--chart-grid)" }} />
          {tint(series).map((s) => (
            <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={3} dot={{ r: 2.5, fill: s.color }} activeDot={{ r: 4.5 }} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Donut({
  data,
  colors = CHART_COLORS,
  height = 220,
  innerRadius = 56,
  outerRadius = 82,
  showLegend = true,
  centerLabel,
  centerValue,
}: {
  data: Array<{ name: string; value: number }>;
  colors?: string[];
  height?: number;
  innerRadius?: number;
  outerRadius?: number;
  showLegend?: boolean;
  centerLabel?: string;
  centerValue?: ReactNode;
}) {
  return (
    <div className="relative" style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={innerRadius} outerRadius={outerRadius} paddingAngle={3} stroke="none">
            {data.map((entry, index) => (
              <Cell key={entry.name} fill={colors[index % colors.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} />
          {showLegend && <Legend verticalAlign="bottom" iconType="circle" iconSize={8} formatter={(value) => <span style={{ color: "var(--color-ink-200)", fontSize: 12 }}>{value}</span>} />}
        </PieChart>
      </ResponsiveContainer>
      {centerValue !== undefined && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-8">
          <span className="text-xl font-bold text-ink-50">{centerValue}</span>
          {centerLabel && <span className="text-[10px] uppercase tracking-wider text-ink-400">{centerLabel}</span>}
        </div>
      )}
    </div>
  );
}
