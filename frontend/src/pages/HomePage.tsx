import { useState } from "react";
import { Plus } from "lucide-react";
import { TransactionRow } from "@/components/transactions/TransactionRow";
import { TransactionSheet } from "@/components/transactions/TransactionSheet";
import { useAuth } from "@/hooks/useAuth";
import { useAccounts, useCategories } from "@/hooks/useMetaQueries";
import { useTransactionFeed } from "@/hooks/useTransactions";
import { formatMoney, splitMoneyParts } from "@/lib/currency";
import type { TransactionItem } from "@/types/api";

export function HomePage() {
  const { user } = useAuth();
  const { data: feed, isLoading, isError } = useTransactionFeed();

  // Prefetch accounts & categories so the Add Sheet opens instantaneously
  useAccounts();
  useCategories();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionItem | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const primaryCurrency = feed?.primary_currency ?? user?.primary_currency ?? "INR";
  const hero = splitMoneyParts(feed?.weekly_spent ?? 0, primaryCurrency);

  const openCreateSheet = () => {
    setSaveError(null);
    setEditingTx(null);
    setSheetOpen(true);
  };

  const openEditSheet = (tx: TransactionItem) => {
    setSaveError(null);
    setEditingTx(tx);
    setSheetOpen(true);
  };

  return (
    <section className="px-5 pt-4 pb-24">
      {/* Top-right compact + button */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={openCreateSheet}
          aria-label="Add transaction"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#18181B] text-white transition active:scale-95"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
        </button>
      </div>

      {/* Centered high-whitespace weekly total */}
      <header className="pt-8 pb-10 text-center">
        <p className="text-xs font-medium text-neutral-400">Spent this week</p>
        <div className="mt-1.5 inline-flex items-start justify-center tracking-tight tabular-nums">
          <span className="mt-1.5 mr-0.5 text-lg font-normal text-neutral-400">
            {hero.symbol}
          </span>
          <span className="text-[44px] font-medium leading-none text-neutral-950">
            {hero.integer}
          </span>
          <span className="mt-1.5 text-lg font-medium text-neutral-900">
            {hero.fraction}
          </span>
        </div>
      </header>

      {/* Feed Content */}
      <div className="space-y-6">
        {saveError && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
            <span>{saveError}</span>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="shrink-0 font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {isLoading && (
          <div className="space-y-4">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="flex items-center gap-3.5 py-2">
                <div className="h-8 w-8 animate-pulse rounded-full bg-[#F5F5F7]" />
                <div className="flex flex-1 items-center justify-between border-b border-neutral-100 pb-3">
                  <div className="space-y-2">
                    <div className="h-3.5 w-24 animate-pulse rounded bg-[#F5F5F7]" />
                    <div className="h-2.5 w-16 animate-pulse rounded bg-[#F5F5F7]" />
                  </div>
                  <div className="space-y-2 text-right">
                    <div className="ml-auto h-3.5 w-14 animate-pulse rounded bg-[#F5F5F7]" />
                    <div className="ml-auto h-2.5 w-10 animate-pulse rounded bg-[#F5F5F7]" />
                  </div>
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
          <div className="mt-8 rounded-3xl bg-[#F5F5F7] px-6 py-10 text-center">
            <p className="text-2xl">✨</p>
            <p className="mt-3 text-base font-semibold text-neutral-900">
              No transactions yet
            </p>
            <p className="mt-1 text-sm text-neutral-500">
              Tap + to log your first expense or income in {primaryCurrency}.
            </p>
          </div>
        )}

        {!isLoading &&
          feed?.days.map((day) => {
            const dayExpense = Number(day.expense_total_primary) || 0;
            return (
              <div key={day.date}>
                {/* Day group header aligned with category text column */}
                <div className="pl-11.5">
                  <div className="flex items-center justify-between border-b border-neutral-100 pb-2 text-xs font-medium text-neutral-400">
                    <span>{day.label}</span>
                    {dayExpense > 0 ? (
                      <span className="tabular-nums">
                        {formatMoney(dayExpense, primaryCurrency)}
                      </span>
                    ) : Number(day.income_total_primary) > 0 ? (
                      <span className="tabular-nums text-emerald-500">
                        {formatMoney(day.income_total_primary, primaryCurrency)}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div>
                  {day.transactions.map((tx, idx) => (
                    <TransactionRow
                      key={tx.id}
                      transaction={tx}
                      onSelect={openEditSheet}
                      isLast={idx === day.transactions.length - 1}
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
        onSaveError={setSaveError}
      />
    </section>
  );
}
