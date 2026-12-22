import { useState } from "react";
import { ArrowLeft, Check, Loader2, Plus } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useCreateAccount } from "@/hooks/useMetaQueries";
import { formatMoney } from "@/lib/currency";
import { dismissKeyboard } from "@/lib/keyboard";
import type { Account, AccountType, Category } from "@/types/api";

interface AccountCategoryPickerProps {
  mode?: "standard" | "transfer";
  accounts: Account[];
  categories: Category[];
  selectedAccountId: string | null;
  selectedToAccountId?: string | null;
  selectedCategoryId: string;
  onSelectAccount: (accountId: string | null) => void;
  onSelectToAccount?: (accountId: string | null) => void;
  onSelectCategory: (categoryId: string) => void;
  onClose: () => void;
}

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string; icon: string }> = [
  { value: "card", label: "Card", icon: "💳" },
  { value: "bank", label: "Bank", icon: "🏦" },
  { value: "cash", label: "Cash", icon: "💵" },
  { value: "wallet", label: "Wallet", icon: "👛" },
];

export function AccountCategoryPicker({
  mode = "standard",
  accounts,
  categories,
  selectedAccountId,
  selectedToAccountId = null,
  selectedCategoryId,
  onSelectAccount,
  onSelectToAccount,
  onSelectCategory,
  onClose,
}: AccountCategoryPickerProps) {
  const isTransfer = mode === "transfer";
  const { user } = useAuth();
  const primaryCurrency = user?.primary_currency ?? "INR";

  const [showAddAccount, setShowAddAccount] = useState(false);
  const [newIcon, setNewIcon] = useState("💳");
  const [newName, setNewName] = useState("");
  const [newBalance, setNewBalance] = useState("");
  const [newType, setNewType] = useState<AccountType>("card");
  const [accountError, setAccountError] = useState<string | null>(null);

  const createAccount = useCreateAccount();

  const handleCreateAccount = async () => {
    const cleanIcon = newIcon.trim();
    const cleanName = newName.trim();
    const cleanBal = newBalance.trim();

    if (!cleanIcon || !cleanName || cleanBal === "") {
      setAccountError(
        "Emoji, name, and starting balance (enter 0 if none) are required."
      );
      return;
    }

    const parsedBal = Number(cleanBal);
    if (!Number.isFinite(parsedBal)) {
      setAccountError("Enter a valid starting balance.");
      return;
    }

    dismissKeyboard();
    setAccountError(null);
    try {
      const created = await createAccount.mutateAsync({
        name: cleanName,
        type: newType,
        icon: cleanIcon,
        initial_balance: parsedBal.toFixed(2),
        is_default: accounts.length === 0,
      });
      if (isTransfer && selectedAccountId && onSelectToAccount) {
        onSelectToAccount(created.id);
      } else {
        onSelectAccount(created.id);
      }
      setNewName("");
      setNewBalance("");
      setShowAddAccount(false);
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Could not create account."
      );
    }
  };

  return (
    <div className="flex max-h-[76dvh] flex-col">
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 hover:text-neutral-950 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          <ArrowLeft className="h-4 w-4" />
          Done
        </button>
        <span className="text-sm font-semibold text-neutral-950 dark:text-zinc-50">
          {isTransfer ? "From & To Accounts" : "Account & Category"}
        </span>
        <span className="w-12" />
      </div>

      <div className="space-y-5 overflow-y-auto pb-2">
        {/* Accounts section */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-zinc-400">
              {isTransfer ? "From Account" : "Account"}
            </p>
            <button
              type="button"
              onClick={() => setShowAddAccount((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-950 dark:text-zinc-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Account
            </button>
          </div>

          {showAddAccount && (
            <div className="mb-3 space-y-2.5 rounded-2xl bg-[#F5F5F7] p-3 dark:bg-zinc-900">
              <div className="grid grid-cols-4 gap-1.5">
                {ACCOUNT_TYPES.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setNewType(opt.value);
                      setNewIcon(opt.icon);
                    }}
                    className={`rounded-xl py-1.5 text-xs font-medium transition ${
                      newType === opt.value
                        ? "bg-white text-neutral-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-50"
                        : "text-neutral-500 dark:text-zinc-400"
                    }`}
                  >
                    {opt.icon} {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newIcon}
                  onChange={(e) => setNewIcon(e.target.value)}
                  maxLength={8}
                  placeholder="💳"
                  aria-label="Account emoji"
                  className="h-10 w-13 shrink-0 rounded-xl bg-white text-center text-base placeholder:opacity-45 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:focus:ring-zinc-100"
                />
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Name (e.g. SBI, Cash)"
                  className="h-10 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  value={newBalance}
                  onChange={(e) => setNewBalance(e.target.value)}
                  placeholder={`Starting balance (${primaryCurrency})`}
                  className="h-10 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
                />
                <button
                  type="button"
                  disabled={createAccount.isPending}
                  onClick={() => void handleCreateAccount()}
                  className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-[#0A0A0A] px-4 text-xs font-semibold text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                >
                  {createAccount.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    "Add"
                  )}
                </button>
              </div>
              {accountError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {accountError}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {!isTransfer && (
              <button
                type="button"
                onClick={() => onSelectAccount(null)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition ${
                  selectedAccountId === null
                    ? "bg-[#0A0A0A] text-white dark:bg-zinc-100 dark:text-zinc-950"
                    : "bg-[#F5F5F7] text-neutral-700 dark:bg-zinc-900 dark:text-zinc-300"
                }`}
              >
                No Account
                {selectedAccountId === null && <Check className="h-3.5 w-3.5" />}
              </button>
            )}

            {accounts.map((acc) => {
              const selected = acc.id === selectedAccountId;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectAccount(acc.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition ${
                    selected
                      ? "bg-[#0A0A0A] text-white dark:bg-zinc-100 dark:text-zinc-950"
                      : "bg-[#F5F5F7] text-neutral-700 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  <span>{acc.icon}</span>
                  <span>{acc.name}</span>
                  <span
                    className={`tabular-nums ${
                      selected
                        ? "text-neutral-300 dark:text-zinc-600"
                        : "text-neutral-500 dark:text-zinc-400"
                    }`}
                  >
                    {formatMoney(acc.current_balance, primaryCurrency)}
                  </span>
                  {selected && <Check className="h-3.5 w-3.5" />}
                </button>
              );
            })}
          </div>
        </div>

        {isTransfer ? (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-zinc-400">
              To Account
            </p>
            <div className="flex flex-wrap gap-2">
              {accounts.map((acc) => {
                const selected = acc.id === selectedToAccountId;
                const sameAsFrom = acc.id === selectedAccountId;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={sameAsFrom}
                    onClick={() => {
                      onSelectToAccount?.(acc.id);
                      if (selectedAccountId && selectedAccountId !== acc.id) {
                        onClose();
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition disabled:opacity-35 ${
                      selected
                        ? "bg-[#0A0A0A] text-white dark:bg-zinc-100 dark:text-zinc-950"
                        : "bg-[#F5F5F7] text-neutral-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    <span>{acc.icon}</span>
                    <span>{acc.name}</span>
                    <span
                      className={`tabular-nums ${
                        selected
                          ? "text-neutral-300 dark:text-zinc-600"
                          : "text-neutral-500 dark:text-zinc-400"
                      }`}
                    >
                      {formatMoney(acc.current_balance, primaryCurrency)}
                    </span>
                    {selected && <Check className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>
            {accounts.length < 2 && (
              <p className="mt-2.5 text-xs text-neutral-500 dark:text-zinc-400">
                Add at least two accounts to transfer between them.
              </p>
            )}
          </div>
        ) : (
          /* Categories grid */
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-zinc-400">
              Category
            </p>
            <div className="grid grid-cols-3 gap-2">
              {categories.map((cat) => {
                const selected = cat.id === selectedCategoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      onSelectCategory(cat.id);
                      onClose();
                    }}
                    className={`flex flex-col items-center justify-center gap-1 rounded-2xl px-2 py-3 text-center transition active:scale-95 ${
                      selected
                        ? "bg-[#0A0A0A] text-white dark:bg-zinc-100 dark:text-zinc-950"
                        : "bg-[#F5F5F7] text-neutral-900 dark:bg-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    <span className="text-xl leading-none">{cat.emoji}</span>
                    <span className="line-clamp-1 text-[11px] font-medium">
                      {cat.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
