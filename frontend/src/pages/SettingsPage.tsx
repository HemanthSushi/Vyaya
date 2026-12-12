import { useState } from "react";
import {
  Check,
  ChevronRight,
  Coins,
  CreditCard,
  Loader2,
  LogOut,
  Pencil,
  Tag,
} from "lucide-react";
import { AccountsSheet } from "@/components/settings/AccountsSheet";
import { CategoriesSheet } from "@/components/settings/CategoriesSheet";
import { CurrencySheet } from "@/components/settings/CurrencySheet";
import { useAuth } from "@/hooks/useAuth";
import { useAccounts, useCategories } from "@/hooks/useMetaQueries";
import { useUpdateProfile } from "@/hooks/useSettingsMutations";

export function SettingsPage() {
  const { user, logout } = useAuth();
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();
  const updateProfile = useUpdateProfile();

  const [editingName, setEditingName] = useState(false);
  const [fullname, setFullname] = useState(user?.fullname ?? "");
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const initials = (user?.fullname ?? "V")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  const handleSaveName = async () => {
    const trimmed = fullname.trim();
    if (trimmed.length < 2) return;
    await updateProfile.mutateAsync({ fullname: trimmed });
    setEditingName(false);
  };

  return (
    <section className="px-5 pt-7 pb-28">
      <h1 className="text-2xl font-bold tracking-tight text-neutral-950">
        Settings
      </h1>

      {/* Profile Card */}
      <div className="mt-6 rounded-3xl bg-[#F5F5F7] p-5">
        <div className="flex items-center gap-4">
          <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl bg-[#0A0A0A] text-base font-bold text-white">
            {initials || "V"}
          </div>
          <div className="min-w-0 flex-1">
            {editingName ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={fullname}
                  onChange={(e) => setFullname(e.target.value)}
                  className="h-9 w-full rounded-xl bg-white px-3 text-sm font-semibold text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
                <button
                  type="button"
                  disabled={updateProfile.isPending}
                  onClick={() => void handleSaveName()}
                  aria-label="Save name"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0A0A0A] text-white"
                >
                  {updateProfile.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <p className="truncate text-base font-bold text-neutral-950">
                  {user?.fullname}
                </p>
                <button
                  type="button"
                  aria-label="Edit full name"
                  onClick={() => {
                    setFullname(user?.fullname ?? "");
                    setEditingName(true);
                  }}
                  className="rounded-lg p-1 text-neutral-400 hover:text-neutral-900"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <p className="truncate text-xs text-neutral-500">
              @{user?.username} · {user?.email}
            </p>
            <p className="mt-0.5 text-[11px] text-neutral-400">
              {user?.mobile_number}
            </p>
          </div>
        </div>
      </div>

      {/* Preferences & Ledgers */}
      <div className="mt-6 space-y-2.5">
        <button
          type="button"
          onClick={() => setCurrencyOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl bg-[#F5F5F7] px-4 py-3.5 text-left transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-neutral-950">
              <Coins className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-neutral-950">
                Currencies
              </p>
              <p className="text-xs text-neutral-500">
                {user?.primary_currency} → {user?.secondary_currency}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-neutral-400" />
        </button>

        <button
          type="button"
          onClick={() => setAccountsOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl bg-[#F5F5F7] px-4 py-3.5 text-left transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-neutral-950">
              <CreditCard className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-neutral-950">
                Accounts
              </p>
              <p className="text-xs text-neutral-500">
                {accounts.length}{" "}
                {accounts.length === 1 ? "account" : "accounts"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-neutral-400" />
        </button>

        <button
          type="button"
          onClick={() => setCategoriesOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl bg-[#F5F5F7] px-4 py-3.5 text-left transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-neutral-950">
              <Tag className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-neutral-950">
                Categories
              </p>
              <p className="text-xs text-neutral-500">
                {categories.length} active categories
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-neutral-400" />
        </button>
      </div>

      {/* Sign Out */}
      <button
        type="button"
        onClick={() => void logout()}
        className="mt-8 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#F5F5F7] text-sm font-semibold text-red-600 transition active:scale-[0.99]"
      >
        <LogOut className="h-4 w-4" />
        Sign Out
      </button>

      <CurrencySheet open={currencyOpen} onOpenChange={setCurrencyOpen} />
      <AccountsSheet open={accountsOpen} onOpenChange={setAccountsOpen} />
      <CategoriesSheet
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
      />
    </section>
  );
}
