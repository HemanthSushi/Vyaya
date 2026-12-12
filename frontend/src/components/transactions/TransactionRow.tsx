import { formatMoney } from "@/lib/currency";
import type { TransactionItem } from "@/types/api";

interface TransactionRowProps {
  transaction: TransactionItem;
  onSelect: (tx: TransactionItem) => void;
}

export function TransactionRow({ transaction, onSelect }: TransactionRowProps) {
  const isIncome = transaction.type === "income";
  const timeLabel = new Date(transaction.transacted_at).toLocaleTimeString(
    "en-US",
    { hour: "numeric", minute: "2-digit" }
  );

  const subtext = transaction.note
    ? transaction.account_name
      ? `${transaction.note} · ${transaction.account_name}`
      : transaction.note
    : transaction.account_name
      ? `${transaction.account_name} · ${timeLabel}`
      : timeLabel;

  return (
    <button
      type="button"
      onClick={() => onSelect(transaction)}
      className="flex w-full items-center justify-between gap-3 rounded-2xl py-2.5 text-left transition active:scale-[0.99] active:bg-[#F5F5F7]/70"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F5F5F7] text-xl">
          {transaction.category_emoji}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-neutral-950">
            {transaction.category_name}
          </p>
          <p className="truncate text-xs text-neutral-400">{subtext}</p>
        </div>
      </div>

      <div className="shrink-0 text-right">
        <p
          className={`text-[15px] font-semibold tabular-nums ${
            isIncome ? "text-emerald-600" : "text-neutral-950"
          }`}
        >
          {isIncome ? "+" : ""}
          {formatMoney(transaction.display_amount, transaction.display_currency)}
        </p>
        <p className="text-[11px] font-medium tabular-nums text-neutral-400">
          {formatMoney(
            transaction.display_secondary_amount,
            transaction.display_secondary_currency
          )}
        </p>
      </div>
    </button>
  );
}
