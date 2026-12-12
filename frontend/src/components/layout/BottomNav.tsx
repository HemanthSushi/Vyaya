import { useId } from "react";

export type AppTab = "home" | "analytics" | "settings";

interface BottomNavProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
}

function InboxTrayIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      aria-hidden="true"
    >
      {active && (
        <path
          d="M3 12.2h4.7c.5 0 .9.3 1.1.7l.6 1.3c.3.6.8.9 1.4.9h2.4c.6 0 1.1-.3 1.4-.9l.6-1.3c.2-.4.6-.7 1.1-.7H21v3.3A5.5 5.5 0 0 1 15.5 21h-7A5.5 5.5 0 0 1 3 15.5v-3.3Z"
          fill="currentColor"
        />
      )}
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="5.5"
        stroke="currentColor"
        strokeWidth="1.85"
      />
      <path
        d="M3 12.2h4.7c.5 0 .9.3 1.1.7l.6 1.3c.3.6.8.9 1.4.9h2.4c.6 0 1.1-.3 1.4-.9l.6-1.3c.2-.4.6-.7 1.1-.7H21"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StatsSquircleIcon({ active }: { active: boolean }) {
  const maskId = useId();

  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        className="h-6 w-6"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <mask id={maskId}>
            <rect width="24" height="24" fill="white" />
            <rect x="7.4" y="13" width="2" height="3.8" rx="1" fill="black" />
            <rect x="11" y="7.6" width="2" height="9.2" rx="1" fill="black" />
            <rect x="14.6" y="10.2" width="2" height="6.6" rx="1" fill="black" />
          </mask>
        </defs>
        <rect
          x="2.2"
          y="2.2"
          width="19.6"
          height="19.6"
          rx="6"
          fill="currentColor"
          mask={`url(#${maskId})`}
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="5.5"
        stroke="currentColor"
        strokeWidth="1.85"
      />
      <path
        d="M8.4 16v-2.6M12 16V8.4M15.6 16v-5.2"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HexNutIcon({ active }: { active: boolean }) {
  const outerHex =
    "M12 2.4c.5 0 1 .13 1.45.4l5.85 3.38c.9.52 1.45 1.48 1.45 2.52v6.6c0 1.04-.55 2-1.45 2.52l-5.85 3.38a2.9 2.9 0 0 1-2.9 0L4.7 17.82a2.9 2.9 0 0 1-1.45-2.52V8.7c0-1.04.55-2 1.45-2.52L10.55 2.8c.45-.27.95-.4 1.45-.4Z";
  const innerCircleCutout =
    "M12 9.1a2.9 2.9 0 1 0 0 5.8 2.9 2.9 0 1 0 0-5.8Z";

  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        className="h-6 w-6"
        fill="none"
        aria-hidden="true"
      >
        <path
          d={`${outerHex} ${innerCircleCutout}`}
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={outerHex}
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinejoin="round"
      />
      <circle
        cx="12"
        cy="12"
        r="2.8"
        stroke="currentColor"
        strokeWidth="1.85"
      />
    </svg>
  );
}

const TABS: Array<{
  id: AppTab;
  label: string;
  renderIcon: (active: boolean) => JSX.Element;
}> = [
  {
    id: "home",
    label: "Home",
    renderIcon: (active) => <InboxTrayIcon active={active} />,
  },
  {
    id: "analytics",
    label: "Analytics",
    renderIcon: (active) => <StatsSquircleIcon active={active} />,
  },
  {
    id: "settings",
    label: "Settings",
    renderIcon: (active) => <HexNutIcon active={active} />,
  },
];

export function BottomNav({ activeTab, onChangeTab }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 left-1/2 z-30 w-full max-w-md -translate-x-1/2 border-t border-neutral-100 bg-white/95 px-8 pt-2.5 pb-safe backdrop-blur-md dark:border-zinc-800 dark:bg-[#09090B]/95"
    >
      <div className="grid grid-cols-3 items-center">
        {TABS.map(({ id, label, renderIcon }) => {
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
                  ? "text-[#18181B] dark:text-zinc-50"
                  : "text-neutral-300 hover:text-neutral-500 dark:text-zinc-600 dark:hover:text-zinc-400"
              }`}
            >
              {renderIcon(isActive)}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
