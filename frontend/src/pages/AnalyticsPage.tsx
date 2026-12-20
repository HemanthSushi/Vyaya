import { useState } from "react";
import { Drawer } from "vaul";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Loader2,
  MoreHorizontal,
} from "lucide-react";
import { SpendingChart } from "@/components/analytics/SpendingChart";
import Loader from "@/components/ui/Loader";
import { useAnalytics } from "@/hooks/useAnalytics";
import { useAuth } from "@/hooks/useAuth";
import { apiDownloadBlob } from "@/lib/api";
import { formatMoney, getLocalTimezone } from "@/lib/currency";
import type { AnalyticsPeriod } from "@/types/api";

const PERIODS: Array<{ id: AnalyticsPeriod; label: string }> = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function AnalyticsPage() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<AnalyticsPeriod>("week");
  const [offset, setOffset] = useState(0);
  const [showSecondaryHero, setShowSecondaryHero] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const [customExport, setCustomExport] = useState<{
    year?: number;
    month?: number;
  } | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const { data, isLoading, isError } = useAnalytics(period, offset);

  const exportYear =
    customExport?.year ?? data?.active_year ?? currentYear;
  const exportMonthNum =
    customExport?.month ?? data?.active_month ?? currentMonth;

  const primaryCurrency = data?.primary_currency ?? user?.primary_currency ?? "INR";
  const secondaryCurrency =
    data?.secondary_currency ?? user?.secondary_currency ?? "USD";

  const trend = data?.trend_percent ?? null;
  const isDecrease = trend !== null && trend <= 0;

  const heroAmount = showSecondaryHero
    ? formatMoney(data?.total_secondary ?? 0, secondaryCurrency)
    : formatMoney(data?.total_primary ?? 0, primaryCurrency);

  const periodHeading =
    offset === 0
      ? `Total spent this ${period}`
      : `Total spent · ${data?.period_label ?? ""}`;

  const handleSelectPeriod = (nextPeriod: AnalyticsPeriod) => {
    setPeriod(nextPeriod);
    setOffset(0);
    setCustomExport(null);
  };

  const handleDownloadPdf = async () => {
    setIsDownloadingPdf(true);
    setPdfError(null);
    try {
      const tz = getLocalTimezone();
      const blob = await apiDownloadBlob(
        `/analytics/export-pdf?year=${exportYear}&month=${exportMonthNum}&tz=${encodeURIComponent(tz)}`
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `vyaya-statement-${exportYear}-${String(exportMonthNum).padStart(2, "0")}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMenuOpen(false);
    } catch (err) {
      setPdfError(
        err instanceof Error ? err.message : "Could not generate PDF statement."
      );
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <section className="px-5 pt-4 pb-24">
      {/* Top-right compact ... button */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => {
            setPdfError(null);
            setMenuOpen(true);
          }}
          aria-label="Analytics options and PDF export"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-neutral-300 text-neutral-600 transition active:scale-95 dark:border-zinc-700 dark:text-zinc-300"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>

      {/* Period Total Header */}
      <header className="mt-1">
        <h1 className="text-[32px] font-semibold leading-tight tracking-tight text-[#18181B] tabular-nums dark:text-zinc-50">
          {heroAmount}
        </h1>

        <div className="mt-1 flex items-center gap-2">
          <p className="text-xs font-medium text-neutral-500 dark:text-zinc-400">
            {periodHeading}
          </p>

          {trend !== null && (
            <span
              className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                isDecrease
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-neutral-600 dark:text-zinc-300"
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${
                  isDecrease
                    ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400"
                    : "bg-neutral-200 text-neutral-700 dark:bg-zinc-800 dark:text-zinc-300"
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
          <Loader className="h-48 w-full" />
        ) : isError || !data ? (
          <div className="rounded-3xl bg-red-50 p-5 text-center text-sm text-red-600 dark:bg-red-950/50 dark:text-red-400">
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

      {/* Week / Month / Year Segmented Control + Past Period Arrows */}
      <div className="mt-4 flex items-center justify-between border-b border-neutral-100 pb-4 dark:border-zinc-800">
        <div className="flex items-center gap-1.5">
          {PERIODS.map((p) => {
            const active = period === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPeriod(p.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs transition ${
                  active
                    ? "border border-neutral-200/80 bg-white font-semibold text-neutral-950 shadow-2xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
                    : "font-medium text-neutral-500 hover:text-neutral-800 dark:text-zinc-400 dark:hover:text-zinc-300"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setOffset((prev) => prev - 1)}
            aria-label={`Previous ${period}`}
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition hover:bg-[#F5F5F7] active:scale-90 dark:text-zinc-400 dark:hover:bg-zinc-900"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={offset >= 0}
            onClick={() => setOffset((prev) => Math.min(0, prev + 1))}
            aria-label={`Next ${period}`}
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition hover:bg-[#F5F5F7] active:scale-90 disabled:opacity-25 dark:text-zinc-400 dark:hover:bg-zinc-900"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Category Breakdown List */}
      <div className="mt-2">
        {!isLoading && data && data.categories.length === 0 && (
          <p className="py-10 text-center text-sm text-neutral-500 dark:text-zinc-400">
            No expenses recorded for {data.period_label.toLowerCase()}.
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
                    isLast
                      ? ""
                      : "border-b border-neutral-100 dark:border-zinc-800/80"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-medium text-neutral-950 dark:text-zinc-50">
                      {cat.name}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-500 dark:text-zinc-400">
                      {cat.entry_count}{" "}
                      {cat.entry_count === 1 ? "entry" : "entries"}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-[15px] font-medium tabular-nums text-neutral-950 dark:text-zinc-50">
                      {formatMoney(cat.total_primary, primaryCurrency)}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-neutral-500 dark:text-zinc-400">
                      {formatMoney(cat.total_secondary, secondaryCurrency)}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Analytics Actions & PDF Export Sheet */}
      <Drawer.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] dark:bg-black/60" />
          <Drawer.Content className="fixed bottom-0 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none dark:bg-zinc-950">
            <Drawer.Handle className="mx-auto mb-4 h-1 w-10 rounded-full bg-neutral-200 dark:bg-zinc-800" />
            <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
              Statement &amp; Display
            </Drawer.Title>

            <div className="mt-4 space-y-4 pb-3">
              <div className="space-y-3 rounded-3xl bg-[#F5F5F7] p-4 dark:bg-zinc-900">
                <div>
                  <p className="text-sm font-semibold text-neutral-950 dark:text-zinc-50">
                    Monthly PDF Statement
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-zinc-400">
                    Includes all expenses &amp; income for the selected month.
                  </p>
                </div>

                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <select
                    value={exportMonthNum}
                    onChange={(e) =>
                      setCustomExport({
                        year: exportYear,
                        month: Number(e.target.value),
                      })
                    }
                    aria-label="Statement month"
                    className="h-11 min-w-0 w-full rounded-2xl bg-white px-3.5 text-sm font-medium text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:focus:ring-zinc-100"
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={name} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={exportYear}
                    onChange={(e) =>
                      setCustomExport({
                        year: Number(e.target.value),
                        month: exportMonthNum,
                      })
                    }
                    aria-label="Statement year"
                    className="h-11 w-24 rounded-2xl bg-white px-3 text-sm font-medium text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:focus:ring-zinc-100"
                  >
                    {Array.from({ length: 6 }, (_, i) => currentYear - i).map(
                      (yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      )
                    )}
                  </select>
                </div>

                {pdfError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">
                    {pdfError}
                  </p>
                )}

                <button
                  type="button"
                  disabled={isDownloadingPdf}
                  onClick={() => void handleDownloadPdf()}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#18181B] text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                >
                  {isDownloadingPdf ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <FileDown className="h-4 w-4" />
                      Download PDF
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowSecondaryHero((prev) => !prev);
                  setMenuOpen(false);
                }}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#F5F5F7] text-sm font-semibold text-neutral-950 transition active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-50"
              >
                <ArrowLeftRight className="h-4 w-4" />
                Show total in{" "}
                {showSecondaryHero ? primaryCurrency : secondaryCurrency}
              </button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </section>
  );
}
