import { useEffect, useState } from "react";
import { Drawer } from "vaul";
import { ArrowLeftRight, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useCurrencies } from "@/hooks/useMetaQueries";
import { useUpdateProfile } from "@/hooks/useSettingsMutations";

interface CurrencySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const QUICK_FALLBACK_CURRENCIES = [
  { code: "INR", name: "Indian Rupee" },
  { code: "USD", name: "United States Dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British Pound" },
  { code: "AED", name: "UAE Dirham" },
  { code: "SGD", name: "Singapore Dollar" },
  { code: "JPY", name: "Japanese Yen" },
];

export function CurrencySheet({ open, onOpenChange }: CurrencySheetProps) {
  const { user } = useAuth();
  const { data: currencies } = useCurrencies();
  const updateProfile = useUpdateProfile();

  const [primary, setPrimary] = useState(user?.primary_currency ?? "INR");
  const [secondary, setSecondary] = useState(user?.secondary_currency ?? "USD");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && user) {
      setPrimary(user.primary_currency);
      setSecondary(user.secondary_currency);
      setError(null);
    }
  }, [open, user]);

  const options =
    currencies && currencies.length > 0 ? currencies : QUICK_FALLBACK_CURRENCIES;

  const handleSwap = () => {
    setPrimary(secondary);
    setSecondary(primary);
    setError(null);
  };

  const handleSave = async () => {
    if (primary === secondary) {
      setError("Primary and secondary currencies must be different.");
      return;
    }
    setError(null);
    try {
      await updateProfile.mutateAsync({
        primary_currency: primary,
        secondary_currency: secondary,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update currencies.");
    }
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] dark:bg-black/60" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none dark:bg-zinc-950">
          <Drawer.Handle className="mx-auto mb-4 h-1 w-10 rounded-full bg-neutral-200 dark:bg-zinc-800" />
          <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
            Currency Preferences
          </Drawer.Title>
          <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-400">
            Historical entries keep their locked exchange rate snapshot.
          </p>

          <div className="mt-5 space-y-4 pb-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-neutral-500 dark:text-zinc-400">
                Primary currency
              </label>
              <select
                value={primary}
                onChange={(e) => setPrimary(e.target.value)}
                className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-sm font-medium text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-900 dark:text-zinc-50 dark:focus:ring-zinc-100"
              >
                {options.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-center">
              <button
                type="button"
                onClick={handleSwap}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-3.5 py-1.5 text-xs font-semibold text-neutral-700 transition active:scale-95 dark:bg-zinc-900 dark:text-zinc-300"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Swap pair
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-neutral-500 dark:text-zinc-400">
                Secondary currency
              </label>
              <select
                value={secondary}
                onChange={(e) => setSecondary(e.target.value)}
                className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-sm font-medium text-neutral-950 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-900 dark:text-zinc-50 dark:focus:ring-zinc-100"
              >
                {options.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            {error && (
              <p className="rounded-2xl bg-red-50 px-4 py-2.5 text-xs font-medium text-red-600 dark:bg-red-950/50 dark:text-red-400">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={updateProfile.isPending}
              onClick={() => void handleSave()}
              className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
            >
              {updateProfile.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Save Currencies"
              )}
            </button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
