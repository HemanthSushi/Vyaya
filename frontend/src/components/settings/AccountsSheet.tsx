import { useState } from "react";
import { Drawer } from "vaul";
import { Loader2, Plus, Star, Trash2 } from "lucide-react";
import { useAccounts, useCreateAccount } from "@/hooks/useMetaQueries";
import { useArchiveAccount, useUpdateAccount } from "@/hooks/useSettingsMutations";
import type { AccountType } from "@/types/api";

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
  const { data: accounts = [] } = useAccounts();
  const createAccount = useCreateAccount();
  const updateAccount = useUpdateAccount();
  const archiveAccount = useArchiveAccount();

  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("card");
  const [icon, setIcon] = useState("💳");
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter an account name.");
      return;
    }
    setError(null);
    try {
      await createAccount.mutateAsync({
        name: trimmed,
        type,
        icon,
        is_default: accounts.length === 0,
      });
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add account.");
    }
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 flex max-h-[82dvh] w-full max-w-md -translate-x-1/2 flex-col rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none">
          <Drawer.Handle className="mx-auto mb-4 h-1 w-10 shrink-0 rounded-full bg-neutral-200" />
          <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950">
            Accounts
          </Drawer.Title>
          <p className="mt-1 text-xs text-neutral-500">
            Create cards, bank accounts, or cash wallets. Archiving keeps past entries intact.
          </p>

          {/* Add Account Form */}
          <div className="mt-4 space-y-2.5 rounded-3xl bg-[#F5F5F7] p-3.5">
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
                      ? "bg-white text-neutral-950 shadow-xs"
                      : "text-neutral-500"
                  }`}
                >
                  {opt.icon} {opt.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. HDFC Credit, Cash, UPI"
                className="h-11 flex-1 rounded-2xl bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950"
              />
              <button
                type="button"
                disabled={createAccount.isPending}
                onClick={() => void handleCreate()}
                className="inline-flex h-11 items-center gap-1 rounded-2xl bg-[#0A0A0A] px-4 text-xs font-semibold text-white disabled:opacity-50"
              >
                {createAccount.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    Add
                  </>
                )}
              </button>
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
          </div>

          {/* Account List */}
          <div className="mt-4 flex-1 space-y-2 overflow-y-auto pb-4">
            {accounts.length === 0 ? (
              <p className="py-8 text-center text-sm text-neutral-400">
                No accounts yet. Add one above whenever you are ready.
              </p>
            ) : (
              accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between rounded-2xl bg-[#F5F5F7] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">{acc.icon}</span>
                    <div>
                      <p className="text-sm font-semibold text-neutral-950">
                        {acc.name}
                      </p>
                      <p className="text-[11px] capitalize text-neutral-400">
                        {acc.type}
                        {acc.is_default ? " · Default" : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    {!acc.is_default && (
                      <button
                        type="button"
                        aria-label={`Set ${acc.name} as default`}
                        onClick={() =>
                          updateAccount.mutate({ id: acc.id, is_default: true })
                        }
                        className="rounded-xl p-2 text-neutral-400 hover:bg-white hover:text-neutral-900"
                      >
                        <Star className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Archive ${acc.name}`}
                      onClick={() => archiveAccount.mutate(acc.id)}
                      className="rounded-xl p-2 text-neutral-400 hover:bg-white hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
