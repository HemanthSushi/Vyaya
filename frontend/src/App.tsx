import { QueryClientProvider } from "@tanstack/react-query";
import { AuthScreen } from "@/components/auth/AuthScreen";
import { AppShell } from "@/components/layout/AppShell";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { ThemeProvider, useTheme } from "@/hooks/useTheme";
import { queryClient } from "@/lib/queryClient";
import { Particles } from "@/registry/magicui/particles";
import Loader from "@/components/ui/Loader";

function RootView() {
  const { user, isLoading } = useAuth();
  const { theme } = useTheme();
  const particleColor = theme === "dark" ? "#ffffff" : "#000000";
  const particleQuantity =
    typeof window !== "undefined" && window.innerWidth < 640 ? 24 : 75;

  return (
    <div className="relative min-h-dvh w-full bg-white dark:bg-[#09090B]">
      <Particles
        className="pointer-events-none fixed inset-0 z-[35]"
        quantity={particleQuantity}
        size={0.9}
        ease={80}
        color={particleColor}
        refresh
      />
      <div className="relative z-10">
        {isLoading ? (
          <main className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center">
            <Loader className="h-56 w-full" />
          </main>
        ) : user ? (
          <AppShell />
        ) : (
          <AuthScreen />
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <RootView />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
