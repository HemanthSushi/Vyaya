import {
  Bar,
  BarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "@/hooks/useTheme";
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
    <div className="rounded-2xl bg-[#18181B] px-3 py-2 text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950">
      <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-300 dark:text-zinc-600">
        {point.label}
      </p>
      <p className="mt-0.5 text-xs font-semibold tabular-nums">
        {formatMoney(point.amount, primaryCurrency)}
      </p>
      <p className="text-[10px] tabular-nums text-neutral-300 dark:text-zinc-600">
        ≈ {formatMoney(point.secondary, secondaryCurrency)}
      </p>
    </div>
  );
}

function niceUpperBound(rawMax: number): number {
  if (rawMax <= 0) return 100;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  if (normalized <= 1) return magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

export function SpendingChart({
  buckets,
  period,
  averagePrimary,
  primaryCurrency,
  secondaryCurrency,
}: SpendingChartProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const data: ChartPoint[] = buckets.map((b) => ({
    label: b.label,
    amount: Number(b.amount_primary) || 0,
    secondary: Number(b.amount_secondary) || 0,
  }));

  const rawMax = Math.max(...data.map((d) => d.amount), averagePrimary, 0);
  const yMax = niceUpperBound(rawMax);
  const showAvgTick =
    averagePrimary > 0 &&
    averagePrimary < yMax * 0.88 &&
    averagePrimary > yMax * 0.12;

  const yTicks = showAvgTick ? [0, averagePrimary, yMax] : [0, yMax];

  const isMonth = period === "month";
  const barRadius: [number, number, number, number] = isMonth
    ? [3, 3, 3, 3]
    : [5, 5, 5, 5];

  return (
    <div className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 10, right: 6, left: 0, bottom: 0 }}
          barCategoryGap={isMonth ? "22%" : "30%"}
        >
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            interval={isMonth ? 4 : 0}
            tick={{
              fill: isDark ? "#71717A" : "#A3A3A3",
              fontSize: 11,
              fontWeight: 400,
            }}
            dy={6}
          />
          <YAxis
            orientation="right"
            axisLine={false}
            tickLine={false}
            width={48}
            domain={[0, yMax]}
            ticks={yTicks}
            tick={(props: {
              x?: number | string;
              y?: number | string;
              payload?: { value?: number };
            }) => {
              const val = Number(props.payload?.value ?? 0);
              const isAvg =
                showAvgTick && Math.abs(val - averagePrimary) < 0.01;
              const formatted =
                val === 0
                  ? "0"
                  : val.toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    });
              return (
                <text
                  x={Number(props.x ?? 0) + 4}
                  y={Number(props.y ?? 0) + 3}
                  textAnchor="start"
                  fill={
                    isAvg
                      ? isDark
                        ? "#FAFAFA"
                        : "#18181B"
                      : isDark
                        ? "#52525B"
                        : "#C4C4C8"
                  }
                  fontSize={10.5}
                  fontWeight={isAvg ? 600 : 400}
                >
                  {formatted}
                </text>
              );
            }}
          />
          <Tooltip
            cursor={{ fill: "transparent" }}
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
              stroke={isDark ? "#27272A" : "#E5E5EA"}
              strokeDasharray="3 3"
              strokeWidth={1.25}
            />
          )}
          <Bar
            dataKey="amount"
            fill={isDark ? "#FAFAFA" : "#18181B"}
            radius={barRadius}
            maxBarSize={isMonth ? 8 : 20}
            background={{
              fill: isDark ? "#18181B" : "#F4F4F6",
              radius: isMonth ? 3 : 5,
            }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
