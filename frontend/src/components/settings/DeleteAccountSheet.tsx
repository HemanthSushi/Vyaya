import { useEffect, useState, type FormEvent } from "react";
import { Drawer } from "vaul";
import { AlertTriangle, Eye, EyeOff, Loader2 } from "lucide-react";
import { useDeleteAccount } from "@/hooks/useSettingsMutations";

interface DeleteAccountSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DeleteAccountSheet({
  open,
  onOpenChange,
}: DeleteAccountSheetProps) {
  const deleteAccount = useDeleteAccount();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPassword("");
      setShowPassword(false);
      setError(null);
    }
  }, [open]);

  const handleConfirmDelete = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError("Enter your current password to confirm.");
      return;
    }
    if (deleteAccount.isPending) return;
    setError(null);
    try {
      await deleteAccount.mutateAsync({ current_password: password });
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete account."
      );
    }
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] dark:bg-black/60" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none dark:bg-zinc-950">
          <Drawer.Handle className="mx-auto mb-4 h-1 w-10 rounded-full bg-neutral-200 dark:bg-zinc-800" />

          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
              Delete account
            </Drawer.Title>
          </div>

          <Drawer.Description className="mt-2.5 text-xs leading-relaxed text-neutral-500 dark:text-zinc-400">
            This permanently deletes your Vyaya profile, wallets, categories,
            and all transactions. This action cannot be undone.
          </Drawer.Description>

          <form onSubmit={(e) => void handleConfirmDelete(e)} className="mt-4 space-y-3 pb-2">
            <div className="rounded-3xl bg-[#F5F5F7] p-4 dark:bg-zinc-900">
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-neutral-400 dark:text-zinc-500">
                Confirm with current password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter your current password"
                  className="h-11 w-full rounded-2xl bg-white pl-3.5 pr-11 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700 dark:text-zinc-500 dark:hover:text-zinc-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {error && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={!password || deleteAccount.isPending}
              className="flex h-11 w-full items-center justify-center rounded-2xl bg-red-600 text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-45 dark:bg-red-600"
            >
              {deleteAccount.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Permanently Delete Account"
              )}
            </button>

            <button
              type="button"
              disabled={deleteAccount.isPending}
              onClick={() => onOpenChange(false)}
              className="flex h-11 w-full items-center justify-center rounded-2xl bg-[#F5F5F7] text-xs font-semibold text-neutral-700 transition active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-300"
            >
              Cancel
            </button>
          </form>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
