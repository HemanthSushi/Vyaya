import { formatMoney } from "@/lib/currency";
import type { TransactionItem } from "@/types/api";

interface TransactionRowProps {
  transaction: TransactionItem;
  onSelect: (tx: TransactionItem) => void;
  isLast?: boolean;
}

export function TransactionRow({
  transaction,
  onSelect,
  isLast = false,
}: TransactionRowProps) {
  const isIncome = transaction.type === "income";
  const isTransfer = transaction.type === "transfer";
  const timeLabel = new Date(transaction.transacted_at).toLocaleTimeString(
    "en-US",
    { hour: "numeric", minute: "2-digit" }
  );

  const subtext = transaction.note ? transaction.note : timeLabel;

  return (
    <button
      type="button"
      onClick={() => onSelect(transaction)}
      className="flex w-full items-center gap-3.5 text-left transition active:opacity-70"
    >
      {/* Bare native emoji on canvas */}
      <span className="flex w-8 shrink-0 items-center justify-center text-[22px] leading-none">
        {transaction.category_emoji}
      </span>

      {/* Inset text + amount block with subtle bottom hairline */}
      <div
        className={`flex min-w-0 flex-1 items-center justify-between gap-3 py-3 ${
          isLast ? "" : "border-b border-neutral-100 dark:border-zinc-800/80"
        }`}
      >
        <div className="min-w-0">
          <p className="truncate text-[15px] font-medium text-neutral-950 dark:text-zinc-50">
            {transaction.category_name}
          </p>
          <p className="mt-0.5 truncate text-xs text-neutral-500 dark:text-zinc-400">
            {subtext}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p
            className={`text-[15px] font-medium tabular-nums ${
              isIncome
                ? "text-emerald-700 dark:text-emerald-400"
                : isTransfer
                  ? "text-sky-700 dark:text-sky-400"
                  : "text-neutral-950 dark:text-zinc-50"
            }`}
          >
            {formatMoney(transaction.display_amount, transaction.display_currency)}
          </p>
          <p
            className={`mt-0.5 text-xs tabular-nums ${
              isIncome
                ? "text-emerald-700 dark:text-emerald-400"
                : isTransfer
                  ? "text-neutral-500 dark:text-zinc-400"
                  : "text-neutral-500 dark:text-zinc-400"
            }`}
          >
            {formatMoney(
              transaction.display_secondary_amount,
              transaction.display_secondary_currency
            )}
          </p>
        </div>
      </div>
    </button>
  );
}
