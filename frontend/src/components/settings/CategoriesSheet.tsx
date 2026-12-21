import { useState } from "react";
import { Drawer } from "vaul";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useCategories } from "@/hooks/useMetaQueries";
import {
  useArchiveCategory,
  useCreateCategory,
} from "@/hooks/useSettingsMutations";
import { dismissKeyboard } from "@/lib/keyboard";
import type { TransactionType } from "@/types/api";

interface CategoriesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CategoriesSheet({ open, onOpenChange }: CategoriesSheetProps) {
  const [tab, setTab] = useState<TransactionType>("expense");
  const { data: categories = [] } = useCategories(tab);
  const createCategory = useCreateCategory();
  const archiveCategory = useArchiveCategory();

  const [emoji, setEmoji] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    const cleanEmoji = emoji.trim();
    const cleanName = name.trim();
    if (!cleanEmoji || !cleanName) {
      setError("Both emoji and category name are required.");
      return;
    }
    dismissKeyboard();
    setError(null);
    try {
      await createCategory.mutateAsync({
        name: cleanName,
        emoji: cleanEmoji,
        type: tab,
      });
      setEmoji("");
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add category.");
    }
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] dark:bg-black/60" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 flex max-h-[84dvh] w-full max-w-md -translate-x-1/2 flex-col rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none dark:bg-zinc-950">
          <Drawer.Handle className="mx-auto mb-4 h-1 w-10 shrink-0 rounded-full bg-neutral-200 dark:bg-zinc-800" />
          <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
            Categories
          </Drawer.Title>

          {/* Expense / Income Toggle */}
          <div className="mt-3 grid grid-cols-2 rounded-2xl bg-[#F5F5F7] p-1 dark:bg-zinc-900">
            {(["expense", "income"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-xl py-1.5 text-xs font-semibold capitalize transition ${
                  tab === t
                    ? "bg-white text-neutral-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-neutral-500 dark:text-zinc-400"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {/* Add Custom Category */}
          <div className="mt-4 space-y-2.5 rounded-3xl bg-[#F5F5F7] p-3.5 dark:bg-zinc-900">
            <div className="flex gap-2">
              <input
                type="text"
                value={emoji}
                onChange={(e) => setEmoji(e.target.value)}
                maxLength={8}
                placeholder="😊"
                aria-label="Category emoji"
                className="h-11 w-14 shrink-0 rounded-2xl bg-white text-center text-lg placeholder:opacity-45 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:focus:ring-zinc-100"
              />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={`New ${tab} category`}
                className="h-11 min-w-0 flex-1 rounded-2xl bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
              />
            </div>

            <button
              type="button"
              disabled={createCategory.isPending}
              onClick={() => void handleCreate()}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-2xl bg-[#0A0A0A] text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
            >
              {createCategory.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  Add Category
                </>
              )}
            </button>

            {error && (
              <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
          </div>

          {/* Existing Categories */}
          <div className="mt-4 flex-1 space-y-2 overflow-y-auto pb-4">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-2xl bg-[#F5F5F7] px-4 py-2.5 dark:bg-zinc-900"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl">{cat.emoji}</span>
                  <span className="text-sm font-medium text-neutral-950 dark:text-zinc-50">
                    {cat.name}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={`Archive ${cat.name}`}
                  onClick={() => archiveCategory.mutate(cat.id)}
                  className="rounded-xl p-2 text-neutral-400 hover:bg-white hover:text-red-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
