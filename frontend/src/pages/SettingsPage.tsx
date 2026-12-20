import { useState } from "react";
import {
  Check,
  ChevronRight,
  Coins,
  CreditCard,
  LogOut,
  Tag,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { AnimatedThemeToggler } from "@/registry/magicui/animated-theme-toggler";
import { AccountsSheet } from "@/components/settings/AccountsSheet";
import { CategoriesSheet } from "@/components/settings/CategoriesSheet";
import { CurrencySheet } from "@/components/settings/CurrencySheet";
import { DeleteAccountSheet } from "@/components/settings/DeleteAccountSheet";
import { ProfileDetailsSheet } from "@/components/settings/ProfileDetailsSheet";
import { useAuth } from "@/hooks/useAuth";
import { useAccounts, useCategories } from "@/hooks/useMetaQueries";
import { formatMoney, sumDecimals } from "@/lib/currency";

function formatLastLogin(raw?: string | null): string {
  if (!raw) return "Today";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "Today";
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();

  const [profileOpen, setProfileOpen] = useState(false);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const totalAccountBalance = sumDecimals(
    accounts.map((acc) => acc.current_balance),
    2
  );

  const initials = (user?.fullname ?? "V")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <section className="px-5 pt-7 pb-28">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
          Settings
        </h1>
        <AnimatedThemeToggler variant="square" />
      </div>

      {/* Sleek Black Profile Banner Card */}
      <div className="mt-6 rounded-3xl bg-gradient-to-br from-[#18181B] to-[#09090B] px-6 py-6 text-white shadow-sm dark:border dark:border-zinc-800 dark:from-zinc-900 dark:to-zinc-950">
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-white/10 text-lg font-bold tracking-wide text-white backdrop-blur-xs">
              {initials || "V"}
            </div>
            {user?.is_verified && (
              <span
                role="img"
                aria-label="Verified account"
                className="absolute -right-0.5 -bottom-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#111113] bg-[#38BDF8] text-white"
              >
                <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-xl font-bold tracking-tight text-white">
              {user?.fullname}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Last Login:{" "}
              <span className="font-semibold text-white">
                {formatLastLogin(user?.last_login_at)}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Preferences & Ledgers */}
      <div className="mt-6">
        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          className="flex w-full items-center gap-3.5 text-left transition active:opacity-70"
        >
          <span className="flex w-7 shrink-0 items-center justify-center text-neutral-900 dark:text-zinc-100">
            <UserIcon className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div className="flex min-w-0 flex-1 items-center justify-between border-b border-neutral-100 py-3.5 dark:border-zinc-800/80">
            <div>
              <p className="text-[15px] font-medium text-neutral-950 dark:text-zinc-50">
                Profile details
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-zinc-400">
                Edit name &amp; password
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-neutral-300 dark:text-zinc-600" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCurrencyOpen(true)}
          className="flex w-full items-center gap-3.5 text-left transition active:opacity-70"
        >
          <span className="flex w-7 shrink-0 items-center justify-center text-neutral-900 dark:text-zinc-100">
            <Coins className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div className="flex min-w-0 flex-1 items-center justify-between border-b border-neutral-100 py-3.5 dark:border-zinc-800/80">
            <div>
              <p className="text-[15px] font-medium text-neutral-950 dark:text-zinc-50">
                Currencies
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-zinc-400">
                {user?.primary_currency} → {user?.secondary_currency}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-neutral-300 dark:text-zinc-600" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setAccountsOpen(true)}
          className="flex w-full items-center gap-3.5 text-left transition active:opacity-70"
        >
          <span className="flex w-7 shrink-0 items-center justify-center text-neutral-900 dark:text-zinc-100">
            <CreditCard className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div className="flex min-w-0 flex-1 items-center justify-between border-b border-neutral-100 py-3.5 dark:border-zinc-800/80">
            <div>
              <p className="text-[15px] font-medium text-neutral-950 dark:text-zinc-50">
                Accounts
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-zinc-400">
                {accounts.length}{" "}
                {accounts.length === 1 ? "account" : "accounts"}
                {accounts.length > 0 &&
                  ` · ${formatMoney(
                    totalAccountBalance,
                    user?.primary_currency ?? "INR"
                  )}`}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-neutral-300 dark:text-zinc-600" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCategoriesOpen(true)}
          className="flex w-full items-center gap-3.5 text-left transition active:opacity-70"
        >
          <span className="flex w-7 shrink-0 items-center justify-center text-neutral-900 dark:text-zinc-100">
            <Tag className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div className="flex min-w-0 flex-1 items-center justify-between py-3.5">
            <div>
              <p className="text-[15px] font-medium text-neutral-950 dark:text-zinc-50">
                Categories
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-zinc-400">
                {categories.length} active categories
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-neutral-300 dark:text-zinc-600" />
          </div>
        </button>
      </div>

      {/* Sign Out */}
      <button
        type="button"
        onClick={() => void logout()}
        className="mt-6 flex h-11 w-full items-center justify-center gap-2 bg-transparent text-sm font-semibold text-red-700 transition active:opacity-70 dark:text-red-400"
      >
        <LogOut className="h-4 w-4" />
        Sign Out
      </button>

      {/* Delete Account */}
      <button
        type="button"
        onClick={() => setDeleteOpen(true)}
        className="mt-1 flex h-9 w-full items-center justify-center gap-1.5 bg-transparent text-xs font-medium text-neutral-500 transition hover:text-red-700 active:opacity-70 dark:text-zinc-400 dark:hover:text-red-400"
      >
        <Trash2 className="h-3.5 w-3.5" />
        Delete Account
      </button>

      <footer className="mt-8 text-center">
        <p className="text-xs font-medium text-neutral-500 dark:text-zinc-400">
          Vyaya v{__APP_VERSION__}
        </p>
      </footer>

      <ProfileDetailsSheet open={profileOpen} onOpenChange={setProfileOpen} />
      <CurrencySheet open={currencyOpen} onOpenChange={setCurrencyOpen} />
      <AccountsSheet open={accountsOpen} onOpenChange={setAccountsOpen} />
      <CategoriesSheet
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
      />
      <DeleteAccountSheet open={deleteOpen} onOpenChange={setDeleteOpen} />
    </section>
  );
}
