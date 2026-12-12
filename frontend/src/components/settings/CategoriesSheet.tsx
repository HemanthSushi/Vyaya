import { useState } from "react";
import { Drawer } from "vaul";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useCategories } from "@/hooks/useMetaQueries";
import { useArchiveCategory, useCreateCategory } from "@/hooks/useSettingsMutations";
import type { TransactionType } from "@/types/api";

interface CategoriesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SUGGESTED_EMOJIS = ["☕", "🎮", "📚", "🏋️", "🚗", "🏠", "💊", "🎉"];

export function CategoriesSheet({ open, onOpenChange }: CategoriesSheetProps) {
  const [tab, setTab] = useState<TransactionType>("expense");
  const { data: categories = [] } = useCategories(tab);
  const createCategory = useCreateCategory();
  const archiveCategory = useArchiveCategory();

  const [emoji, setEmoji] = useState("☕");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    const cleanName = name.trim();
    const cleanEmoji = emoji.trim();
    if (!cleanEmoji || !cleanName) {
      setError("Pick an emoji and enter a category name.");
      return;
    }
    setError(null);
    try {
      await createCategory.mutateAsync({
        name: cleanName,
        emoji: cleanEmoji,
        type: tab,
      });
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add category.");
    }
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 flex max-h-[84dvh] w-full max-w-md -translate-x-1/2 flex-col rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none">
          <Drawer.Handle className="mx-auto mb-4 h-1 w-10 shrink-0 rounded-full bg-neutral-200" />
          <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950">
            Categories
          </Drawer.Title>

          {/* Expense / Income Toggle */}
          <div className="mt-3 grid grid-cols-2 rounded-2xl bg-[#F5F5F7] p-1">
            {(["expense", "income"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-xl py-1.5 text-xs font-semibold capitalize transition ${
                  tab === t ? "bg-white text-neutral-950 shadow-xs" : "text-neutral-500"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {/* Add Custom Category */}
          <div className="mt-4 space-y-2.5 rounded-3xl bg-[#F5F5F7] p-3.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {SUGGESTED_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setEmoji(em)}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-base transition ${
                    emoji === em ? "bg-white shadow-xs" : "opacity-70"
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={emoji}
                onChange={(e) => setEmoji(e.target.value)}
                maxLength={8}
                aria-label="Category emoji"
                className="h-11 w-14 shrink-0 rounded-2xl bg-white text-center text-lg focus:outline-none focus:ring-2 focus:ring-neutral-950"
              />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={`New ${tab} category`}
                className="h-11 flex-1 rounded-2xl bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950"
              />
              <button
                type="button"
                disabled={createCategory.isPending}
                onClick={() => void handleCreate()}
                className="inline-flex h-11 items-center gap-1 rounded-2xl bg-[#0A0A0A] px-4 text-xs font-semibold text-white disabled:opacity-50"
              >
                {createCategory.isPending ? (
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

          {/* Existing Categories */}
          <div className="mt-4 flex-1 space-y-2 overflow-y-auto pb-4">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-2xl bg-[#F5F5F7] px-4 py-2.5"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl">{cat.emoji}</span>
                  <span className="text-sm font-medium text-neutral-950">
                    {cat.name}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={`Archive ${cat.name}`}
                  onClick={() => archiveCategory.mutate(cat.id)}
                  className="rounded-xl p-2 text-neutral-400 hover:bg-white hover:text-red-600"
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
