import {
  Bar,
  BarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney } from "@/lib/currency";
import type { AnalyticsBucket, AnalyticsPeriod } from "@/types/api";

interface ChartPoint {
  label: string;
  amount: number;
  secondary: number;
}

interface SpendingChartProps {
  buckets: AnalyticsBucket[];
  period: AnalyticsPeriod;
  averagePrimary: number;
  primaryCurrency: string;
  secondaryCurrency: string;
}

interface TooltipPayloadItem {
  payload?: ChartPoint;
}

function ChartTooltip({
  active,
  payload,
  primaryCurrency,
  secondaryCurrency,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  primaryCurrency: string;
  secondaryCurrency: string;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const point = payload[0].payload;
  return (
    <div className="rounded-2xl bg-[#0A0A0A] px-3 py-2 text-white shadow-lg">
      <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-400">
        {point.label}
      </p>
      <p className="mt-0.5 text-xs font-semibold tabular-nums">
        {formatMoney(point.amount, primaryCurrency)}
      </p>
      <p className="text-[10px] tabular-nums text-neutral-400">
        ≈ {formatMoney(point.secondary, secondaryCurrency)}
      </p>
    </div>
  );
}

export function SpendingChart({
  buckets,
  period,
  averagePrimary,
  primaryCurrency,
  secondaryCurrency,
}: SpendingChartProps) {
  const data: ChartPoint[] = buckets.map((b) => ({
    label: b.label,
    amount: Number(b.amount_primary) || 0,
    secondary: Number(b.amount_secondary) || 0,
  }));

  const isMonth = period === "month";
  const barRadius: [number, number, number, number] = isMonth
    ? [4, 4, 0, 0]
    : [8, 8, 0, 0];

  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 12, right: 4, left: 4, bottom: 0 }}
          barCategoryGap={isMonth ? "22%" : "28%"}
        >
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            interval={isMonth ? 4 : 0}
            tick={{ fill: "#A3A3A3", fontSize: 11, fontWeight: 500 }}
            dy={6}
          />
          <YAxis
            hide
            domain={[0, (dataMax: number) => Math.max(dataMax, 1)]}
          />
          <Tooltip
            cursor={{ fill: "rgba(10, 10, 10, 0.03)" }}
            content={
              <ChartTooltip
                primaryCurrency={primaryCurrency}
                secondaryCurrency={secondaryCurrency}
              />
            }
          />
          {averagePrimary > 0 && (
            <ReferenceLine
              y={averagePrimary}
              stroke="#A3A3A3"
              strokeDasharray="4 4"
              strokeWidth={1.25}
              label={{
                value: "avg",
                position: "insideTopRight",
                fill: "#A3A3A3",
                fontSize: 10,
                fontWeight: 600,
              }}
            />
          )}
          <Bar
            dataKey="amount"
            fill="#0A0A0A"
            radius={barRadius}
            maxBarSize={isMonth ? 10 : 28}
            background={{ fill: "#F5F5F7", radius: isMonth ? 4 : 8 }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
