import { useState } from "react";
import { Drawer } from "vaul";
import { Check, Loader2, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useAccounts, useCreateAccount } from "@/hooks/useMetaQueries";
import {
  useArchiveAccount,
  useUpdateAccount,
} from "@/hooks/useSettingsMutations";
import { formatMoney, normalizeDecimal, parseMinorUnits } from "@/lib/currency";
import { dismissKeyboard } from "@/lib/keyboard";
import type { Account, AccountType } from "@/types/api";

interface AccountsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string; icon: string }> = [
  { value: "card", label: "Card", icon: "💳" },
  { value: "bank", label: "Bank", icon: "🏦" },
  { value: "cash", label: "Cash", icon: "💵" },
  { value: "wallet", label: "Wallet", icon: "👛" },
];

export function AccountsSheet({ open, onOpenChange }: AccountsSheetProps) {
  const { user } = useAuth();
  const primaryCurrency = user?.primary_currency ?? "INR";

  const { data: accounts = [] } = useAccounts();
  const createAccount = useCreateAccount();
  const updateAccount = useUpdateAccount();
  const archiveAccount = useArchiveAccount();

  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("card");
  const [icon, setIcon] = useState("💳");
  const [initialBalance, setInitialBalance] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [editingBalanceId, setEditingBalanceId] = useState<string | null>(null);
  const [editBalanceValue, setEditBalanceValue] = useState("");

  const handleCreate = async () => {
    const cleanIcon = icon.trim();
    const cleanName = name.trim();
    const cleanBal = initialBalance.trim();

    if (!cleanIcon || !cleanName || cleanBal === "") {
      setError(
        "Emoji, account name, and starting balance (enter 0 if none) are required."
      );
      return;
    }

    const units = parseMinorUnits(cleanBal, 2);
    if (units === null) {
      setError("Enter a valid starting balance.");
      return;
    }

    dismissKeyboard();
    setError(null);
    try {
      await createAccount.mutateAsync({
        name: cleanName,
        type,
        icon: cleanIcon,
        initial_balance: normalizeDecimal(cleanBal, 2),
        is_default: accounts.length === 0,
      });
      setName("");
      setInitialBalance("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add account.");
    }
  };

  const startEditBalance = (acc: Account) => {
    setEditingBalanceId(acc.id);
    setEditBalanceValue(acc.initial_balance);
  };

  const saveEditBalance = async (id: string) => {
    const cleanVal = editBalanceValue.trim();
    if (cleanVal === "") return;
    if (parseMinorUnits(cleanVal, 2) === null) return;
    dismissKeyboard();
    await updateAccount.mutateAsync({
      id,
      initial_balance: normalizeDecimal(cleanVal, 2),
    });
    setEditingBalanceId(null);
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] dark:bg-black/60" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 flex max-h-[84dvh] w-full max-w-md -translate-x-1/2 flex-col rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none dark:bg-zinc-950">
          <Drawer.Handle className="mx-auto mb-4 h-1 w-10 shrink-0 rounded-full bg-neutral-200 dark:bg-zinc-800" />
          <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
            Accounts &amp; Balances
          </Drawer.Title>
          <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-400">
            Balances update automatically as you log income and expenses.
          </p>

          {/* Add Account Form */}
          <div className="mt-4 space-y-2.5 rounded-3xl bg-[#F5F5F7] p-3.5 dark:bg-zinc-900">
            <div className="grid grid-cols-4 gap-1.5">
              {ACCOUNT_TYPES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setType(opt.value);
                    setIcon(opt.icon);
                  }}
                  className={`rounded-xl py-1.5 text-xs font-medium transition ${
                    type === opt.value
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
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                maxLength={8}
                placeholder="💳"
                aria-label="Account emoji"
                className="h-11 w-14 shrink-0 rounded-2xl bg-white text-center text-lg placeholder:opacity-45 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:focus:ring-zinc-100"
              />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Account name (e.g. SBI)"
                className="h-11 min-w-0 flex-1 rounded-2xl bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
              />
            </div>

            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={initialBalance}
              onChange={(e) => setInitialBalance(e.target.value)}
              placeholder={`Starting balance in ${primaryCurrency} (e.g. 0)`}
              aria-label="Starting balance"
              className="h-11 w-full rounded-2xl bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
            />

            <button
              type="button"
              disabled={createAccount.isPending}
              onClick={() => void handleCreate()}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-2xl bg-[#0A0A0A] text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
            >
              {createAccount.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  Add Account
                </>
              )}
            </button>
            {error && (
              <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
          </div>

          {/* Account List */}
          <div className="mt-4 flex-1 space-y-2 overflow-y-auto pb-4">
            {accounts.length === 0 ? (
              <p className="py-8 text-center text-sm text-neutral-400 dark:text-zinc-500">
                No accounts yet. Add one above whenever you are ready.
              </p>
            ) : (
              accounts.map((acc) => {
                const isEditing = editingBalanceId === acc.id;
                return (
                  <div
                    key={acc.id}
                    className="rounded-2xl bg-[#F5F5F7] px-4 py-3 dark:bg-zinc-900"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="text-xl">{acc.icon}</span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-neutral-950 dark:text-zinc-50">
                            {acc.name}
                          </p>
                          <p className="text-[11px] capitalize text-neutral-400 dark:text-zinc-500">
                            {acc.type}
                            {acc.is_default ? " · Default" : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <p className="text-sm font-semibold tabular-nums text-neutral-950 dark:text-zinc-50">
                            {formatMoney(acc.current_balance, primaryCurrency)}
                          </p>
                          <p className="text-[10px] tabular-nums text-neutral-400 dark:text-zinc-500">
                            Start {formatMoney(acc.initial_balance, acc.currency)}
                          </p>
                        </div>

                        <div className="flex items-center">
                          <button
                            type="button"
                            aria-label={`Edit starting balance for ${acc.name}`}
                            onClick={() => startEditBalance(acc)}
                            className="rounded-xl p-1.5 text-neutral-400 hover:bg-white hover:text-neutral-900 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {!acc.is_default && (
                            <button
                              type="button"
                              aria-label={`Set ${acc.name} as default`}
                              onClick={() =>
                                updateAccount.mutate({
                                  id: acc.id,
                                  is_default: true,
                                })
                              }
                              className="rounded-xl p-1.5 text-neutral-400 hover:bg-white hover:text-neutral-900 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                            >
                              <Star className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Archive ${acc.name}`}
                            onClick={() => archiveAccount.mutate(acc.id)}
                            className="rounded-xl p-1.5 text-neutral-400 hover:bg-white hover:text-red-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="mt-2.5 flex items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          inputMode="decimal"
                          value={editBalanceValue}
                          onChange={(e) => setEditBalanceValue(e.target.value)}
                          placeholder="Starting balance"
                          className="h-9 min-w-0 flex-1 rounded-xl bg-white px-3 text-xs font-medium text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:focus:ring-zinc-100"
                        />
                        <button
                          type="button"
                          disabled={updateAccount.isPending}
                          onClick={() => void saveEditBalance(acc.id)}
                          className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[#0A0A0A] px-3 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-950"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
