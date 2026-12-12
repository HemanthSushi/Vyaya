import { useState } from "react";
import { ArrowDown, ArrowUp, MoreHorizontal } from "lucide-react";
import { SpendingChart } from "@/components/analytics/SpendingChart";
import { useAnalytics } from "@/hooks/useAnalytics";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney } from "@/lib/currency";
import type { AnalyticsPeriod } from "@/types/api";

const PERIODS: Array<{ id: AnalyticsPeriod; label: string; heading: string }> = [
  { id: "week", label: "Week", heading: "Total spent this week" },
  { id: "month", label: "Month", heading: "Total spent this month" },
  { id: "year", label: "Year", heading: "Total spent this year" },
];

export function AnalyticsPage() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<AnalyticsPeriod>("week");
  const [showSecondaryHero, setShowSecondaryHero] = useState(false);

  const { data, isLoading, isError } = useAnalytics(period);

  const primaryCurrency = data?.primary_currency ?? user?.primary_currency ?? "INR";
  const secondaryCurrency =
    data?.secondary_currency ?? user?.secondary_currency ?? "USD";

  const activePeriodMeta =
    PERIODS.find((p) => p.id === period) ?? PERIODS[0];

  const trend = data?.trend_percent ?? null;
  const isDecrease = trend !== null && trend <= 0;

  const heroAmount = showSecondaryHero
    ? formatMoney(data?.total_secondary ?? 0, secondaryCurrency)
    : formatMoney(data?.total_primary ?? 0, primaryCurrency);

  return (
    <section className="px-5 pt-4 pb-24">
      {/* Top-right compact ... button */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowSecondaryHero((prev) => !prev)}
          aria-label="Toggle display currency"
          title="Switch primary / secondary total"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-neutral-300 text-neutral-600 transition active:scale-95"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>

      {/* Period Total Header */}
      <header className="mt-1">
        <h1 className="text-[32px] font-semibold leading-tight tracking-tight text-[#18181B] tabular-nums">
          {heroAmount}
        </h1>

        <div className="mt-1 flex items-center gap-2">
          <p className="text-xs font-medium text-neutral-400">
            {activePeriodMeta.heading}
          </p>

          {trend !== null && (
            <span
              className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                isDecrease ? "text-emerald-500" : "text-neutral-600"
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${
                  isDecrease
                    ? "bg-emerald-500/15 text-emerald-600"
                    : "bg-neutral-200 text-neutral-700"
                }`}
              >
                {isDecrease ? (
                  <ArrowDown className="h-2.5 w-2.5" strokeWidth={2.5} />
                ) : (
                  <ArrowUp className="h-2.5 w-2.5" strokeWidth={2.5} />
                )}
              </span>
              {Math.abs(Math.round(trend))}%
            </span>
          )}
        </div>
      </header>

      {/* Bar Chart */}
      <div className="mt-5">
        {isLoading ? (
          <div className="h-48 w-full animate-pulse rounded-3xl bg-[#F4F4F6]" />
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

      {/* Week / Month / Year Segmented Control below chart */}
      <div className="mt-4 flex items-center gap-2 border-b border-neutral-100 pb-4">
        {PERIODS.map((p) => {
          const active = period === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`rounded-xl px-4 py-1.5 text-xs transition ${
                active
                  ? "border border-neutral-200/80 bg-white font-semibold text-neutral-950 shadow-2xs"
                  : "font-medium text-neutral-400 hover:text-neutral-700"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Category Breakdown List (bare emojis + inset hairlines) */}
      <div className="mt-2">
        {!isLoading && data && data.categories.length === 0 && (
          <p className="py-10 text-center text-sm text-neutral-400">
            No expenses recorded this {period} yet.
          </p>
        )}

        <div>
          {data?.categories.map((cat, idx) => {
            const isLast = idx === data.categories.length - 1;
            return (
              <div
                key={cat.category_id}
                className="flex w-full items-center gap-3.5"
              >
                <span className="flex w-8 shrink-0 items-center justify-center text-[22px] leading-none">
                  {cat.emoji}
                </span>

                <div
                  className={`flex min-w-0 flex-1 items-center justify-between gap-3 py-3 ${
                    isLast ? "" : "border-b border-neutral-100"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-medium text-neutral-950">
                      {cat.name}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-400">
                      {cat.entry_count}{" "}
                      {cat.entry_count === 1 ? "entry" : "entries"}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-[15px] font-medium tabular-nums text-neutral-950">
                      {formatMoney(cat.total_primary, primaryCurrency)}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-neutral-400">
                      {formatMoney(cat.total_secondary, secondaryCurrency)}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
