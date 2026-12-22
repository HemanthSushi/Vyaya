import { useState } from "react";
import { Plus } from "lucide-react";
import { TransactionRow } from "@/components/transactions/TransactionRow";
import { TransactionSheet } from "@/components/transactions/TransactionSheet";
import { useAuth } from "@/hooks/useAuth";
import { useAccounts, useCategories } from "@/hooks/useMetaQueries";
import { useTransactionFeed } from "@/hooks/useTransactions";
import { formatMoney, getCurrencySymbol } from "@/lib/currency";
import { NumberTicker } from "@/registry/magicui/number-ticker";
import Loader from "@/components/ui/Loader";
import type { TransactionItem } from "@/types/api";

export function HomePage() {
  const { user } = useAuth();
  const {
    data: feed,
    isLoading,
    isError,
    isLoadingMore,
    loadMore,
  } = useTransactionFeed();

  useAccounts();
  useCategories();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionItem | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const primaryCurrency = feed?.primary_currency ?? user?.primary_currency ?? "INR";
  const weeklySpentValue = Number(feed?.weekly_spent ?? 0) || 0;
  const currencySymbol = getCurrencySymbol(primaryCurrency);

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
          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#18181B] text-white transition active:scale-95 dark:bg-zinc-100 dark:text-zinc-950"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
        </button>
      </div>

      {/* Centered high-whitespace weekly total */}
      <header className="pt-8 pb-10 text-center">
        <h1 className="text-xs font-medium text-neutral-500 dark:text-zinc-400">
          Spent this week
        </h1>
        <div className="mt-1.5 inline-flex items-start justify-center tracking-tight tabular-nums">
          <span className="mt-1.5 mr-0.5 text-lg font-normal text-neutral-500 dark:text-zinc-400">
            {currencySymbol}
          </span>
          <NumberTicker
            value={weeklySpentValue}
            currency={primaryCurrency}
            className="text-[44px] font-medium leading-none tracking-tight text-neutral-950 dark:text-zinc-50"
            fractionClassName="mt-1.5 text-lg font-medium text-neutral-900 dark:text-zinc-200"
          />
        </div>
      </header>

      {/* Feed Content */}
      <div className="space-y-6">
        {saveError && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-600 dark:bg-red-950/50 dark:text-red-400">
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

        {isLoading && <Loader className="h-56 w-full" />}

        {isError && (
          <div className="rounded-3xl bg-red-50 p-5 text-center text-sm text-red-600 dark:bg-red-950/50 dark:text-red-400">
            Could not load transactions right now.
          </div>
        )}

        {!isLoading && !isError && feed && feed.days.length === 0 && (
          <div className="mt-8 rounded-3xl bg-[#F5F5F7] px-6 py-10 text-center dark:bg-zinc-900">
            <p className="text-2xl">✨</p>
            <p className="mt-3 text-base font-semibold text-neutral-900 dark:text-zinc-100">
              No transactions yet
            </p>
            <p className="mt-1 text-sm text-neutral-500 dark:text-zinc-400">
              Tap + to log your first expense, income, or transfer in {primaryCurrency}.
            </p>
          </div>
        )}

        {!isLoading &&
          feed?.days.map((day) => {
            const dayExpense = Number(day.expense_total_primary) || 0;
            return (
              <div key={day.date}>
                <div className="pl-11.5">
                  <div className="flex items-center justify-between border-b border-neutral-100 pb-2 text-xs font-medium text-neutral-500 dark:border-zinc-800/80 dark:text-zinc-400">
                    <span>{day.label}</span>
                    {dayExpense > 0 ? (
                      <span className="tabular-nums">
                        {formatMoney(dayExpense, primaryCurrency)}
                      </span>
                    ) : Number(day.income_total_primary) > 0 ? (
                      <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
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

        {!isLoading && feed?.has_more && (
          <div className="pt-2 text-center">
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => void loadMore()}
              className="inline-flex h-10 items-center justify-center rounded-full bg-[#F5F5F7] px-5 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-200 disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {isLoadingMore ? "Loading..." : "Show earlier entries"}
            </button>
          </div>
        )}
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
