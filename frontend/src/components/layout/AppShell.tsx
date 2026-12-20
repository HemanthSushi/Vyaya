import { lazy, Suspense, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Loader from "@/components/ui/Loader";
import { HomePage } from "@/pages/HomePage";
import { SettingsPage } from "@/pages/SettingsPage";
import { BottomNav, type AppTab } from "./BottomNav";

const AnalyticsPage = lazy(() =>
  import("@/pages/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage }))
);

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

  const handleTabChange = (tab: AppTab) => {
    setActiveTab(tab);
    window.history.replaceState(null, "", `#${tab}`);
  };

  return (
    <div className="mx-auto min-h-dvh w-full max-w-md bg-transparent">
      <main>
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: "easeOut" }}
          >
            {activeTab === "home" && <HomePage />}
            {activeTab === "analytics" && (
              <Suspense fallback={<Loader className="h-64 w-full" />}>
                <AnalyticsPage />
              </Suspense>
            )}
            {activeTab === "settings" && <SettingsPage />}
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomNav activeTab={activeTab} onChangeTab={handleTabChange} />
    </div>
  );
}
