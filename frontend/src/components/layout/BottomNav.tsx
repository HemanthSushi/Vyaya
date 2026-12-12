import { BarChart2, Home, Settings } from "lucide-react";

export type AppTab = "home" | "analytics" | "settings";

interface BottomNavProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
}

const TABS: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "analytics", label: "Analytics", icon: BarChart2 },
  { id: "settings", label: "Settings", icon: Settings },
];

export function BottomNav({ activeTab, onChangeTab }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 left-1/2 z-30 w-full max-w-md -translate-x-1/2 border-t border-neutral-100 bg-white/95 px-8 pt-2.5 pb-safe backdrop-blur-md"
    >
      <div className="grid grid-cols-3 items-center">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              aria-label={label}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center justify-center py-1.5 transition-colors ${
                isActive
                  ? "text-[#18181B]"
                  : "text-neutral-300 hover:text-neutral-500"
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={isActive ? 2.2 : 1.75} />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
