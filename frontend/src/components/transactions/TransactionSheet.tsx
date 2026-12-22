import { useMemo, useRef, useState } from "react";
import { Drawer } from "vaul";
import { RefreshCw, Trash2 } from "lucide-react";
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
import {
  formatMoney,
  getCurrencySymbol,
  multiplyDecimalRate,
  normalizeDecimal,
  parseMinorUnits,
} from "@/lib/currency";
import { dismissKeyboard } from "@/lib/keyboard";
import { ShimmerButton } from "@/registry/magicui/shimmer-button";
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
  onSaveError?: (message: string) => void;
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
  if (sameDay) return `Today at ${timePart}`;

  const datePart = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  return `${datePart} at ${timePart}`;
}

function formatAmountStringForEdit(raw: string): string {
  const units = parseMinorUnits(raw, 2);
  if (units === null || units <= 0n) return "0";
  const normalized = normalizeDecimal(raw, 2);
  if (normalized.endsWith(".00")) return normalized.slice(0, -3);
  if (normalized.endsWith("0")) return normalized.slice(0, -1);
  return normalized;
}

export function TransactionSheet({
  open,
  onOpenChange,
  editingTransaction,
  onSaveError,
}: TransactionSheetProps) {
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[1px] dark:bg-black/60" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 flex h-[92dvh] w-full max-w-md -translate-x-1/2 flex-col justify-between overflow-y-auto rounded-t-[28px] bg-white pt-4 outline-none dark:bg-zinc-950">
          <Drawer.Title className="sr-only">
            {editingTransaction ? "Edit transaction" : "Add transaction"}
          </Drawer.Title>
          <TransactionSheetBody
            key={`${open ? "open" : "closed"}-${editingTransaction?.id ?? "new"}`}
            onOpenChange={onOpenChange}
            editingTransaction={editingTransaction}
            onSaveError={onSaveError}
          />
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function TransactionSheetBody({
  onOpenChange,
  editingTransaction,
  onSaveError,
}: Omit<TransactionSheetProps, "open">) {
  const { user } = useAuth();
  const primaryCurrency = user?.primary_currency ?? "INR";
  const secondaryCurrency = user?.secondary_currency ?? "USD";

  const { data: accounts = [] } = useAccounts();
  const { data: allCategories = [] } = useCategories();

  const createTx = useCreateTransaction();
  const updateTx = useUpdateTransaction();
  const deleteTx = useDeleteTransaction();

  const [txType, setTxType] = useState<TransactionType>(
    editingTransaction?.type ?? "expense"
  );
  const [amountStr, setAmountStr] = useState(() =>
    editingTransaction
      ? formatAmountStringForEdit(editingTransaction.base_amount)
      : "0"
  );
  const [inputCurrency, setInputCurrency] = useState(
    editingTransaction?.base_currency ?? primaryCurrency
  );
  const [accountId, setAccountId] = useState<string | null>(
    () =>
      editingTransaction
        ? editingTransaction.account_id
        : (accounts.find((a) => a.is_default)?.id ?? accounts[0]?.id ?? null)
  );
  const [toAccountId, setToAccountId] = useState<string | null>(
    () => editingTransaction?.to_account_id ?? null
  );
  const [hasSelectedAccount, setHasSelectedAccount] = useState(
    Boolean(editingTransaction)
  );
  const [hasSelectedToAccount, setHasSelectedToAccount] = useState(
    Boolean(editingTransaction?.to_account_id)
  );
  const [categoryId, setCategoryId] = useState<string>(
    () =>
      editingTransaction?.category_id ??
      allCategories.find((c) => c.type === "expense")?.id ??
      ""
  );
  const [note, setNote] = useState(editingTransaction?.note ?? "");
  const [dateTimeLocal, setDateTimeLocal] = useState(() =>
    toLocalDateTimeInput(
      editingTransaction ? new Date(editingTransaction.transacted_at) : new Date()
    )
  );
  const [showPicker, setShowPicker] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const submitLockRef = useRef(false);

  const isTransfer = txType === "transfer";

  const filteredCategories = useMemo(
    () => (isTransfer ? [] : allCategories.filter((cat) => cat.type === txType)),
    [allCategories, isTransfer, txType]
  );

  const effectiveAccountId =
    !hasSelectedAccount && !editingTransaction && accountId === null
      ? (accounts.find((a) => a.is_default)?.id ?? accounts[0]?.id ?? null)
      : accountId;

  const effectiveToAccountId = useMemo(() => {
    if (!isTransfer) return null;
    if (hasSelectedToAccount && toAccountId && toAccountId !== effectiveAccountId) {
      return toAccountId;
    }
    return accounts.find((a) => a.id !== effectiveAccountId)?.id ?? null;
  }, [accounts, effectiveAccountId, hasSelectedToAccount, isTransfer, toAccountId]);

  const effectiveCategoryId = filteredCategories.some((c) => c.id === categoryId)
    ? categoryId
    : (filteredCategories[0]?.id ?? "");

  const targetCurrency =
    inputCurrency === primaryCurrency ? secondaryCurrency : primaryCurrency;

  const { data: rateQuote } = useExchangeRate(inputCurrency, targetCurrency);
  const amountUnits = parseMinorUnits(amountStr, 2) ?? 0n;
  const activeRateStr = rateQuote?.rate ?? "";
  const convertedPreview = activeRateStr
    ? multiplyDecimalRate(amountStr, activeRateStr, 2)
    : "0.00";

  const selectedAccount =
    accounts.find((a) => a.id === effectiveAccountId) ?? null;
  const selectedToAccount =
    accounts.find((a) => a.id === effectiveToAccountId) ?? null;
  const selectedCategory = isTransfer
    ? null
    : (filteredCategories.find((c) => c.id === effectiveCategoryId) ??
      allCategories.find((c) => c.id === effectiveCategoryId) ??
      null);

  const handleSelectType = (nextType: TransactionType) => {
    setTxType(nextType);
    if (nextType === "transfer") {
      if (effectiveAccountId === null && accounts.length > 0) {
        const fallbackFrom = accounts.find((a) => a.is_default)?.id ?? accounts[0].id;
        setAccountId(fallbackFrom);
      }
      return;
    }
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
    if (submitLockRef.current || createTx.isPending || updateTx.isPending) {
      return;
    }
    if (!user || amountUnits <= 0n) return;
    if (isTransfer) {
      if (
        !selectedAccount ||
        !selectedToAccount ||
        selectedAccount.id === selectedToAccount.id
      ) {
        return;
      }
    } else if (!selectedCategory) {
      return;
    }
    dismissKeyboard();
    submitLockRef.current = true;
    const parsedDate = new Date(dateTimeLocal);
    const isoDate = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    const normalizedBaseAmount = normalizeDecimal(amountStr, 2);
    const effectiveRate =
      activeRateStr ||
      (editingTransaction ? editingTransaction.exchange_rate_used : "1");

    if (editingTransaction) {
      updateTx.mutate(
        {
          id: editingTransaction.id,
          type: txType,
          category_id: isTransfer ? null : selectedCategory?.id ?? null,
          account_id: effectiveAccountId,
          to_account_id: isTransfer ? effectiveToAccountId : null,
          clear_account: !isTransfer && effectiveAccountId === null,
          base_amount: normalizedBaseAmount,
          base_currency: inputCurrency,
          secondary_currency: targetCurrency,
          note: note.trim() || null,
          transacted_at: isoDate,
          _meta: {
            user,
            category: selectedCategory,
            account: selectedAccount,
            toAccount: selectedToAccount,
            rate: effectiveRate,
          },
        },
        {
          onSettled: () => {
            submitLockRef.current = false;
          },
          onError: (err) => {
            onSaveError?.(
              err instanceof Error
                ? err.message
                : "Could not update transaction."
            );
          },
        }
      );
    } else {
      createTx.mutate(
        {
          type: txType,
          category_id: isTransfer ? null : selectedCategory?.id ?? null,
          account_id: effectiveAccountId,
          to_account_id: isTransfer ? effectiveToAccountId : null,
          base_amount: normalizedBaseAmount,
          base_currency: inputCurrency,
          secondary_currency: targetCurrency,
          note: note.trim() || null,
          transacted_at: isoDate,
          _meta: {
            user,
            category: selectedCategory,
            account: selectedAccount,
            toAccount: selectedToAccount,
            rate: effectiveRate,
          },
        },
        {
          onSettled: () => {
            submitLockRef.current = false;
          },
          onError: (err) => {
            onSaveError?.(
              err instanceof Error ? err.message : "Could not save transaction."
            );
          },
        }
      );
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

  const canSave =
    amountUnits > 0n &&
    (isTransfer
      ? Boolean(
          selectedAccount &&
            selectedToAccount &&
            selectedAccount.id !== selectedToAccount.id
        )
      : Boolean(selectedCategory)) &&
    !createTx.isPending &&
    !updateTx.isPending;

  return (
    <>
      {showPicker ? (
        <div className="px-5 pb-safe">
          <AccountCategoryPicker
            mode={isTransfer ? "transfer" : "standard"}
            accounts={accounts}
            categories={filteredCategories}
            selectedAccountId={effectiveAccountId}
            selectedToAccountId={effectiveToAccountId}
            selectedCategoryId={effectiveCategoryId}
            onSelectAccount={(nextId) => {
              setHasSelectedAccount(true);
              setAccountId(nextId);
              if (isTransfer && nextId && nextId === effectiveToAccountId) {
                const other = accounts.find((a) => a.id !== nextId)?.id ?? null;
                setHasSelectedToAccount(Boolean(other));
                setToAccountId(other);
              }
            }}
            onSelectToAccount={(nextId) => {
              setHasSelectedToAccount(true);
              setToAccountId(nextId);
            }}
            onSelectCategory={setCategoryId}
            onClose={() => setShowPicker(false)}
          />
        </div>
      ) : (
        <>
              {/* Top Header: Cancel | Delete (edit) + Type Segmented Pill */}
              <div className="space-y-2.5 px-5 pt-1">
                <header className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    className="w-16 text-left text-sm font-normal text-neutral-500 transition hover:text-neutral-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    Cancel
                  </button>

                  <span className="text-sm font-semibold capitalize text-neutral-950 dark:text-zinc-50">
                    {editingTransaction ? `Edit ${txType}` : txType}
                  </span>

                  <div className="flex w-16 justify-end">
                    {editingTransaction && (
                      <button
                        type="button"
                        onClick={handleDelete}
                        aria-label="Delete transaction"
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium transition ${
                          confirmDelete
                            ? "bg-red-600 text-white"
                            : "text-red-500 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {confirmDelete && <span>Delete</span>}
                      </button>
                    )}
                  </div>
                </header>

                <div className="mx-auto grid max-w-[260px] grid-cols-3 rounded-full bg-[#F5F5F7] p-1 dark:bg-zinc-900">
                  {(["expense", "income", "transfer"] as const).map((t) => {
                    const active = txType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleSelectType(t)}
                        className={`rounded-full py-1 text-xs font-semibold capitalize transition ${
                          active
                            ? t === "income"
                              ? "bg-white text-emerald-700 shadow-xs dark:bg-zinc-800 dark:text-emerald-400"
                              : t === "transfer"
                                ? "bg-white text-sky-700 shadow-xs dark:bg-zinc-800 dark:text-sky-400"
                                : "bg-white text-neutral-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-50"
                            : "text-neutral-500 hover:text-neutral-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Center Live Dual-Currency Display + Swap Button */}
              <div className="relative flex min-h-[112px] flex-1 flex-col items-center justify-center px-5">
                <p className="text-base font-normal text-neutral-500 tabular-nums dark:text-zinc-400">
                  {formatMoney(convertedPreview, targetCurrency)}
                </p>

                <div className="mt-2 flex flex-col items-center">
                  <div className="inline-flex items-start justify-center tabular-nums">
                    <span className="mt-1.5 mr-0.5 text-xl font-normal text-neutral-500 dark:text-zinc-400">
                      {getCurrencySymbol(inputCurrency)}
                    </span>
                    <span
                      className={`text-[46px] font-medium leading-none tracking-tight ${
                        txType === "income"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : isTransfer
                            ? "text-sky-700 dark:text-sky-400"
                            : "text-neutral-950 dark:text-zinc-50"
                      }`}
                    >
                      {amountStr}
                    </span>
                  </div>
                  <div className="mt-2 h-0.5 w-10 rounded-full bg-neutral-200 dark:bg-zinc-800" />
                </div>

                <button
                  type="button"
                  onClick={handleSwapCurrency}
                  aria-label="Swap input currency"
                  className="absolute right-6 top-1/2 -translate-y-1/2 rounded-full p-2 text-neutral-500 transition hover:bg-[#F5F5F7] active:scale-90 dark:text-zinc-400 dark:hover:bg-zinc-800"
                >
                  <RefreshCw className="h-4.5 w-4.5" strokeWidth={1.75} />
                </button>
              </div>

              {/* Bottom Controls + Keypad */}
              <div className="shrink-0">
                {/* Date/Time & Dedicated Note Input */}
                <div className="flex flex-col items-center gap-2.5 px-5 pb-3 text-xs text-neutral-500 dark:text-zinc-400">
                  <label className="relative z-0 inline-flex cursor-pointer items-center overflow-hidden rounded-full px-3 py-1 hover:text-neutral-700 dark:hover:text-zinc-300">
                    <span>{formatReadableDateTime(dateTimeLocal)}</span>
                    <input
                      type="datetime-local"
                      value={dateTimeLocal}
                      onChange={(e) => setDateTimeLocal(e.target.value)}
                      aria-label="Transaction date and time"
                      className="absolute inset-0 block h-full w-full min-w-0 max-w-full cursor-pointer opacity-0"
                    />
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onFocus={(e) => {
                      const el = e.currentTarget;
                      window.setTimeout(() => {
                        el.scrollIntoView({ block: "center", behavior: "smooth" });
                      }, 150);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                    enterKeyHint="done"
                    maxLength={280}
                    placeholder="Add Note"
                    aria-label="Transaction note"
                    className="relative z-10 w-full max-w-[260px] rounded-full bg-[#F5F5F7] px-4 py-2 text-center text-xs text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-neutral-950/15 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-400 dark:focus:ring-zinc-100/20"
                  />
                </div>

                {/* Account -> Category Selector + Inline Save Pill */}
                <div className="flex items-center justify-between gap-3 border-y border-neutral-100 px-5 py-3 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setShowPicker(true)}
                    className="flex min-w-0 items-center gap-2 text-left text-sm font-medium text-neutral-900 transition active:opacity-70 dark:text-zinc-100"
                  >
                    <span className="truncate">
                      {selectedAccount
                        ? `${selectedAccount.icon} ${selectedAccount.name}`
                        : isTransfer
                          ? "From Account"
                          : "No Account"}
                    </span>
                    <span className="text-neutral-500 dark:text-zinc-400">→</span>
                    <span className="truncate">
                      {isTransfer
                        ? selectedToAccount
                          ? `${selectedToAccount.icon} ${selectedToAccount.name}`
                          : "To Account"
                        : selectedCategory
                          ? `${selectedCategory.emoji} ${selectedCategory.name}`
                          : "Category"}
                    </span>
                  </button>

                  <ShimmerButton
                    type="button"
                    disabled={!canSave}
                    onClick={handleSave}
                    shimmerDuration="2.6s"
                    className="shrink-0 px-4 py-1.5 text-xs font-semibold shadow-sm"
                  >
                    <span className="text-center text-xs font-semibold leading-none tracking-tight text-white">
                      {editingTransaction ? "Update" : "Save"}
                    </span>
                  </ShimmerButton>
                </div>

                {/* Custom Numeric Keypad */}
                <NumericKeypad onKeyPress={handleKeypadPress} />
              </div>
            </>
          )}
    </>
  );
}
