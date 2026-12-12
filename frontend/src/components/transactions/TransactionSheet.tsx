import { useEffect, useMemo, useState } from "react";
import { Drawer } from "vaul";
import { ArrowUpDown, Calendar, ChevronRight, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  useAccounts,
  useCategories,
  useExchangeRate,
} from "@/hooks/useMetaQueries";
import {
  useCreateTransaction,
  useDeleteTransaction,
  useUpdateTransaction,
} from "@/hooks/useTransactions";
import { formatMoney, getCurrencySymbol } from "@/lib/currency";
import type { TransactionItem, TransactionType } from "@/types/api";
import { AccountCategoryPicker } from "./AccountCategoryPicker";
import {
  applyKeypadInput,
  NumericKeypad,
  type KeypadKey,
} from "./NumericKeypad";

interface TransactionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingTransaction: TransactionItem | null;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatReadableDateTime(localValue: string): string {
  const d = new Date(localValue);
  if (Number.isNaN(d.getTime())) return "Now";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const timePart = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  if (sameDay) return `Today, ${timePart}`;

  const datePart = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  return `${datePart}, ${timePart}`;
}

function formatAmountStringForEdit(raw: string): string {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return "0";
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/0$/, "");
}

export function TransactionSheet({
  open,
  onOpenChange,
  editingTransaction,
}: TransactionSheetProps) {
  const { user } = useAuth();
  const primaryCurrency = user?.primary_currency ?? "INR";
  const secondaryCurrency = user?.secondary_currency ?? "USD";

  const { data: accounts = [] } = useAccounts();
  const { data: allCategories = [] } = useCategories();

  const createTx = useCreateTransaction();
  const updateTx = useUpdateTransaction();
  const deleteTx = useDeleteTransaction();

  const [txType, setTxType] = useState<TransactionType>("expense");
  const [amountStr, setAmountStr] = useState("0");
  const [inputCurrency, setInputCurrency] = useState(primaryCurrency);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string>("");
  const [note, setNote] = useState("");
  const [dateTimeLocal, setDateTimeLocal] = useState(() =>
    toLocalDateTimeInput(new Date())
  );
  const [showPicker, setShowPicker] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const filteredCategories = useMemo(
    () => allCategories.filter((cat) => cat.type === txType),
    [allCategories, txType]
  );

  useEffect(() => {
    if (!open) {
      setShowPicker(false);
      setConfirmDelete(false);
      return;
    }

    if (editingTransaction) {
      setTxType(editingTransaction.type);
      setAmountStr(formatAmountStringForEdit(editingTransaction.base_amount));
      setInputCurrency(editingTransaction.base_currency);
      setAccountId(editingTransaction.account_id);
      setCategoryId(editingTransaction.category_id);
      setNote(editingTransaction.note ?? "");
      setDateTimeLocal(
        toLocalDateTimeInput(new Date(editingTransaction.transacted_at))
      );
    } else {
      const defaultAcc = accounts.find((a) => a.is_default) ?? null;
      const defaultCat = allCategories.find((c) => c.type === "expense");
      setTxType("expense");
      setAmountStr("0");
      setInputCurrency(primaryCurrency);
      setAccountId(defaultAcc?.id ?? null);
      setCategoryId(defaultCat?.id ?? "");
      setNote("");
      setDateTimeLocal(toLocalDateTimeInput(new Date()));
    }
  }, [
    open,
    editingTransaction,
    accounts,
    allCategories,
    primaryCurrency,
  ]);

  // Keep category aligned when switching Expense <-> Income
  useEffect(() => {
    if (!open || filteredCategories.length === 0) return;
    const stillValid = filteredCategories.some((c) => c.id === categoryId);
    if (!stillValid) {
      setCategoryId(filteredCategories[0].id);
    }
  }, [open, filteredCategories, categoryId]);

  const targetCurrency =
    inputCurrency === primaryCurrency ? secondaryCurrency : primaryCurrency;

  const { data: rateQuote } = useExchangeRate(inputCurrency, targetCurrency);
  const numericAmount = Number(amountStr) || 0;
  const activeRate = rateQuote ? Number(rateQuote.rate) : 0;
  const convertedPreview =
    activeRate > 0 ? numericAmount * activeRate : 0;

  const selectedAccount =
    accounts.find((a) => a.id === accountId) ?? null;
  const selectedCategory =
    filteredCategories.find((c) => c.id === categoryId) ??
    allCategories.find((c) => c.id === categoryId) ??
    null;

  const handleTypeSwitch = (nextType: TransactionType) => {
    setTxType(nextType);
    const firstMatch = allCategories.find((c) => c.type === nextType);
    if (firstMatch) setCategoryId(firstMatch.id);
  };

  const handleSwapCurrency = () => {
    setInputCurrency((prev) =>
      prev === primaryCurrency ? secondaryCurrency : primaryCurrency
    );
  };

  const handleKeypadPress = (key: KeypadKey) => {
    setAmountStr((prev) => applyKeypadInput(prev, key));
  };

  const handleSave = () => {
    if (!user || !selectedCategory || numericAmount <= 0) return;
    const parsedDate = new Date(dateTimeLocal);
    const isoDate = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    const effectiveRate =
      activeRate > 0
        ? activeRate
        : editingTransaction
          ? Number(editingTransaction.exchange_rate_used) || 1
          : 1;

    if (editingTransaction) {
      updateTx.mutate({
        id: editingTransaction.id,
        type: txType,
        category_id: selectedCategory.id,
        account_id: accountId,
        clear_account: accountId === null,
        base_amount: numericAmount.toFixed(2),
        base_currency: inputCurrency,
        secondary_currency: targetCurrency,
        note: note.trim() || null,
        transacted_at: isoDate,
        _meta: {
          user,
          category: selectedCategory,
          account: selectedAccount,
          rate: effectiveRate,
        },
      });
    } else {
      createTx.mutate({
        type: txType,
        category_id: selectedCategory.id,
        account_id: accountId,
        base_amount: numericAmount.toFixed(2),
        base_currency: inputCurrency,
        secondary_currency: targetCurrency,
        note: note.trim() || null,
        transacted_at: isoDate,
        _meta: {
          user,
          category: selectedCategory,
          account: selectedAccount,
          rate: effectiveRate,
        },
      });
    }

    onOpenChange(false);
  };

  const handleDelete = () => {
    if (!editingTransaction) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    deleteTx.mutate(editingTransaction.id);
    onOpenChange(false);
  };

  const canSave = numericAmount > 0 && Boolean(selectedCategory);

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none">
          <Drawer.Handle className="mx-auto mb-3 h-1 w-10 rounded-full bg-neutral-200" />
          <Drawer.Title className="sr-only">
            {editingTransaction ? "Edit transaction" : "Add transaction"}
          </Drawer.Title>

          {showPicker ? (
            <AccountCategoryPicker
              accounts={accounts}
              categories={filteredCategories}
              selectedAccountId={accountId}
              selectedCategoryId={categoryId}
              onSelectAccount={setAccountId}
              onSelectCategory={setCategoryId}
              onClose={() => setShowPicker(false)}
            />
          ) : (
            <div className="space-y-4 pb-2">
              {/* Top segmented toggle + optional delete */}
              <div className="flex items-center justify-between">
                <div className="w-16" />
                <div className="inline-flex rounded-full bg-[#F5F5F7] p-1">
                  {(["expense", "income"] as const).map((mode) => {
                    const active = txType === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleTypeSwitch(mode)}
                        className={`rounded-full px-4 py-1.5 text-xs font-semibold capitalize transition ${
                          active
                            ? "bg-white text-neutral-950 shadow-xs"
                            : "text-neutral-500"
                        }`}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
                <div className="flex w-16 justify-end">
                  {editingTransaction && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      aria-label="Delete transaction"
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold transition ${
                        confirmDelete
                          ? "bg-red-600 text-white"
                          : "bg-[#F5F5F7] text-red-600"
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {confirmDelete && <span>Confirm</span>}
                    </button>
                  )}
                </div>
              </div>

              {/* Live Dual-Currency Display + Swap Button */}
              <div className="flex flex-col items-center py-1 text-center">
                <div className="flex items-center justify-center gap-2">
                  <span
                    className={`text-4xl font-bold tracking-tight ${
                      txType === "income"
                        ? "text-emerald-600"
                        : "text-neutral-950"
                    }`}
                  >
                    {getCurrencySymbol(inputCurrency)}
                    {amountStr}
                  </span>
                  <button
                    type="button"
                    onClick={handleSwapCurrency}
                    aria-label="Swap input currency"
                    className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2.5 py-1 text-xs font-semibold text-neutral-700 transition active:scale-95"
                  >
                    <span>{inputCurrency}</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </div>
                <p className="mt-1 text-xs font-medium text-neutral-400">
                  {activeRate > 0
                    ? `≈ ${formatMoney(convertedPreview, targetCurrency)} ${targetCurrency}`
                    : `Fetching ${targetCurrency} rate...`}
                </p>
              </div>

              {/* Account -> Category Selector Pill */}
              <button
                type="button"
                onClick={() => setShowPicker(true)}
                className="flex w-full items-center justify-between rounded-2xl bg-[#F5F5F7] px-4 py-3 text-left transition active:scale-[0.99]"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-neutral-900">
                  <span>
                    {selectedAccount
                      ? `${selectedAccount.icon} ${selectedAccount.name}`
                      : "No Account"}
                  </span>
                  <span className="text-neutral-400">→</span>
                  <span>
                    {selectedCategory
                      ? `${selectedCategory.emoji} ${selectedCategory.name}`
                      : "Select Category"}
                  </span>
                </div>
                <ChevronRight className="h-4 w-4 text-neutral-400" />
              </button>

              {/* Date/Time + Add Note Row */}
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <label className="relative flex h-11 cursor-pointer items-center gap-1.5 rounded-2xl bg-[#F5F5F7] px-3 text-xs font-medium text-neutral-700">
                  <Calendar className="h-3.5 w-3.5 text-neutral-500" />
                  <span className="whitespace-nowrap">
                    {formatReadableDateTime(dateTimeLocal)}
                  </span>
                  <input
                    type="datetime-local"
                    value={dateTimeLocal}
                    onChange={(e) => setDateTimeLocal(e.target.value)}
                    aria-label="Transaction date and time"
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>

                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={280}
                  placeholder="Add note..."
                  className="h-11 w-full rounded-2xl bg-[#F5F5F7] px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
              </div>

              {/* Custom Numeric Keypad */}
              <NumericKeypad onKeyPress={handleKeypadPress} />

              {/* Save Action */}
              <button
                type="button"
                disabled={!canSave}
                onClick={handleSave}
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-[15px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-35"
              >
                {editingTransaction ? "Save Changes" : "Save"}
              </button>
            </div>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
