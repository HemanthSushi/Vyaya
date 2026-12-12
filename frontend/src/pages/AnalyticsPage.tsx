import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { SpendingChart } from "@/components/analytics/SpendingChart";
import { useAnalytics } from "@/hooks/useAnalytics";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney } from "@/lib/currency";
import type { AnalyticsPeriod } from "@/types/api";

const PERIODS: Array<{ id: AnalyticsPeriod; label: string; heading: string }> = [
  { id: "week", label: "Week", heading: "Spent this week" },
  { id: "month", label: "Month", heading: "Spent this month" },
  { id: "year", label: "Year", heading: "Spent this year" },
];

export function AnalyticsPage() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<AnalyticsPeriod>("week");
  const { data, isLoading, isError } = useAnalytics(period);

  const primaryCurrency = data?.primary_currency ?? user?.primary_currency ?? "INR";
  const secondaryCurrency =
    data?.secondary_currency ?? user?.secondary_currency ?? "USD";

  const activePeriodMeta =
    PERIODS.find((p) => p.id === period) ?? PERIODS[0];

  const trend = data?.trend_percent ?? null;
  const isDecrease = trend !== null && trend <= 0;

  return (
    <section className="px-5 pt-7 pb-28">
      {/* Period Header & Trend */}
      <header>
        <p className="text-sm font-medium text-neutral-500">
          {activePeriodMeta.heading}
        </p>
        <div className="mt-1 flex items-baseline gap-2.5">
          <h1 className="text-[36px] font-bold leading-none tracking-tight text-neutral-950 tabular-nums">
            {formatMoney(data?.total_primary ?? 0, primaryCurrency)}
          </h1>

          {trend !== null && (
            <span
              className={`inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
                isDecrease
                  ? "bg-emerald-50 text-emerald-600"
                  : "bg-[#F5F5F7] text-neutral-700"
              }`}
            >
              {isDecrease ? (
                <ArrowDown className="h-3 w-3" />
              ) : (
                <ArrowUp className="h-3 w-3" />
              )}
              {Math.abs(trend)}%
            </span>
          )}
        </div>
        <p className="mt-1.5 text-xs font-medium text-neutral-400 tabular-nums">
          ≈ {formatMoney(data?.total_secondary ?? 0, secondaryCurrency)}
        </p>
      </header>

      {/* Week / Month / Year Segmented Toggle */}
      <div className="mt-6 grid grid-cols-3 rounded-2xl bg-[#F5F5F7] p-1">
        {PERIODS.map((p) => {
          const active = period === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`rounded-xl py-2 text-xs font-semibold transition ${
                active
                  ? "bg-white text-neutral-950 shadow-xs"
                  : "text-neutral-500 hover:text-neutral-800"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Bar Chart */}
      <div className="mt-6">
        {isLoading ? (
          <div className="h-52 w-full animate-pulse rounded-3xl bg-[#F5F5F7]" />
        ) : isError || !data ? (
          <div className="rounded-3xl bg-red-50 p-5 text-center text-sm text-red-600">
            Could not load analytics right now.
          </div>
        ) : (
          <SpendingChart
            buckets={data.buckets}
            period={period}
            averagePrimary={Number(data.average_primary) || 0}
            primaryCurrency={primaryCurrency}
            secondaryCurrency={secondaryCurrency}
          />
        )}
      </div>

      {/* Category Breakdown */}
      <div className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
            By Category
          </h2>
          {data && data.average_primary !== undefined && (
            <span className="text-xs font-medium text-neutral-400 tabular-nums">
              Avg {formatMoney(data.average_primary, primaryCurrency)}
            </span>
          )}
        </div>

        {!isLoading && data && data.categories.length === 0 && (
          <div className="rounded-3xl bg-[#F5F5F7] p-6 text-center text-sm text-neutral-500">
            No expenses recorded in this {period} yet.
          </div>
        )}

        <div className="space-y-3">
          {data?.categories.map((cat) => (
            <div key={cat.category_id} className="space-y-1.5 py-1">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F5F5F7] text-lg">
                    {cat.emoji}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-neutral-950">
                      {cat.name}
                    </p>
                    <p className="text-xs text-neutral-400">
                      {cat.entry_count}{" "}
                      {cat.entry_count === 1 ? "entry" : "entries"}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold tabular-nums text-neutral-950">
                    {formatMoney(cat.total_primary, primaryCurrency)}
                  </p>
                  <p className="text-[11px] font-medium tabular-nums text-neutral-400">
                    {formatMoney(cat.total_secondary, secondaryCurrency)}
                  </p>
                </div>
              </div>

              <div className="h-1 w-full overflow-hidden rounded-full bg-[#F5F5F7]">
                <div
                  className="h-full rounded-full bg-[#0A0A0A] transition-all"
                  style={{ width: `${Math.min(100, Math.max(4, cat.percentage))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
