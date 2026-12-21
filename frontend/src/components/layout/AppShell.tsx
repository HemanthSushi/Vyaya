import { lazy, Suspense, useEffect, useState } from "react";
import Loader from "@/components/ui/Loader";
import { CURRENCIES_QUERY_KEY, fetchCurrencies } from "@/hooks/useMetaQueries";
import { queryClient } from "@/lib/queryClient";
import { HomePage } from "@/pages/HomePage";
import { SettingsPage } from "@/pages/SettingsPage";
import { BottomNav, type AppTab } from "./BottomNav";

const loadAnalyticsPage = () =>
  import("@/pages/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage }));

const AnalyticsPage = lazy(loadAnalyticsPage);

function readInitialTab(): AppTab {
  const hash = window.location.hash.replace("#", "");
  if (hash === "analytics" || hash === "settings" || hash === "home") {
    return hash;
  }
  return "home";
}

export function AppShell() {
  const [activeTab, setActiveTab] = useState<AppTab>(readInitialTab);

  useEffect(() => {
    const onHashChange = () => setActiveTab(readInitialTab());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    const prefetch = () => {
      void loadAnalyticsPage();
      void queryClient.prefetchQuery({
        queryKey: CURRENCIES_QUERY_KEY,
        queryFn: fetchCurrencies,
        staleTime: 24 * 60 * 60_000,
      });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (win.requestIdleCallback) {
      const idleId = win.requestIdleCallback(prefetch, { timeout: 1500 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(prefetch, 800);
    return () => window.clearTimeout(timer);
  }, []);

  const handleTabChange = (tab: AppTab) => {
    setActiveTab(tab);
    window.history.replaceState(null, "", `#${tab}`);
  };

  return (
    <div className="mx-auto min-h-dvh w-full max-w-md bg-transparent">
      <main>
        {activeTab === "home" && <HomePage />}
        {activeTab === "analytics" && (
          <Suspense fallback={<Loader className="h-64 w-full" />}>
            <AnalyticsPage />
          </Suspense>
        )}
        {activeTab === "settings" && <SettingsPage />}
      </main>

      <BottomNav activeTab={activeTab} onChangeTab={handleTabChange} />
    </div>
  );
}
