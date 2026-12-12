import { useState } from "react";
import { Plus } from "lucide-react";
import { TransactionRow } from "@/components/transactions/TransactionRow";
import { TransactionSheet } from "@/components/transactions/TransactionSheet";
import { useAuth } from "@/hooks/useAuth";
import { useAccounts, useCategories } from "@/hooks/useMetaQueries";
import { useTransactionFeed } from "@/hooks/useTransactions";
import { formatMoney } from "@/lib/currency";
import type { TransactionItem } from "@/types/api";

export function HomePage() {
  const { user } = useAuth();
  const { data: feed, isLoading, isError } = useTransactionFeed();

  // Prefetch accounts & categories so the Add Sheet opens instantaneously
  useAccounts();
  useCategories();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionItem | null>(null);

  const primaryCurrency = feed?.primary_currency ?? user?.primary_currency ?? "INR";
  const secondaryCurrency =
    feed?.secondary_currency ?? user?.secondary_currency ?? "USD";

  const openCreateSheet = () => {
    setEditingTx(null);
    setSheetOpen(true);
  };

  const openEditSheet = (tx: TransactionItem) => {
    setEditingTx(tx);
    setSheetOpen(true);
  };

  return (
    <section className="px-5 pt-7 pb-28">
      {/* High-whitespace header */}
      <header className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-neutral-500">Spent this week</p>
          <h1 className="mt-1 text-[38px] font-bold leading-none tracking-tight text-neutral-950 tabular-nums">
            {formatMoney(feed?.weekly_spent ?? 0, primaryCurrency)}
          </h1>
          <p className="mt-1.5 text-xs font-medium text-neutral-400 tabular-nums">
            ≈ {formatMoney(feed?.weekly_spent_secondary ?? 0, secondaryCurrency)}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateSheet}
          aria-label="Add transaction"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0A0A0A] text-white shadow-xs transition active:scale-95"
        >
          <Plus className="h-5 w-5" />
        </button>
      </header>

      {/* Feed Content */}
      <div className="mt-8 space-y-6">
        {isLoading && (
          <div className="space-y-4">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="flex items-center justify-between py-2"
              >
                <div className="flex items-center gap-3.5">
                  <div className="h-11 w-11 animate-pulse rounded-2xl bg-[#F5F5F7]" />
                  <div className="space-y-2">
                    <div className="h-3.5 w-28 animate-pulse rounded bg-[#F5F5F7]" />
                    <div className="h-2.5 w-20 animate-pulse rounded bg-[#F5F5F7]" />
                  </div>
                </div>
                <div className="space-y-2 text-right">
                  <div className="ml-auto h-3.5 w-16 animate-pulse rounded bg-[#F5F5F7]" />
                  <div className="ml-auto h-2.5 w-12 animate-pulse rounded bg-[#F5F5F7]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {isError && (
          <div className="rounded-3xl bg-red-50 p-5 text-center text-sm text-red-600">
            Could not load transactions right now.
          </div>
        )}

        {!isLoading && !isError && feed && feed.days.length === 0 && (
          <div className="mt-12 rounded-3xl bg-[#F5F5F7] px-6 py-10 text-center">
            <p className="text-2xl">✨</p>
            <p className="mt-3 text-base font-semibold text-neutral-900">
              No transactions yet
            </p>
            <p className="mt-1 text-sm text-neutral-500">
              Tap + to log your first expense or income in {primaryCurrency}.
            </p>
            <button
              type="button"
              onClick={openCreateSheet}
              className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0A0A0A] px-5 text-xs font-semibold text-white transition active:scale-95"
            >
              <Plus className="h-4 w-4" />
              Add Entry
            </button>
          </div>
        )}

        {!isLoading &&
          feed?.days.map((day) => {
            const dayExpense = Number(day.expense_total_primary) || 0;
            const dayIncome = Number(day.income_total_primary) || 0;
            return (
              <div key={day.date}>
                <div className="mb-1.5 flex items-center justify-between px-0.5">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                    {day.label}
                  </h2>
                  <span className="text-xs font-medium tabular-nums text-neutral-400">
                    {dayExpense > 0
                      ? formatMoney(dayExpense, primaryCurrency)
                      : dayIncome > 0
                        ? `+${formatMoney(dayIncome, primaryCurrency)}`
                        : ""}
                  </span>
                </div>

                <div className="divide-y divide-neutral-100">
                  {day.transactions.map((tx) => (
                    <TransactionRow
                      key={tx.id}
                      transaction={tx}
                      onSelect={openEditSheet}
                    />
                  ))}
                </div>
              </div>
            );
          })}
      </div>

      <TransactionSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        editingTransaction={editingTx}
      />
    </section>
  );
}
