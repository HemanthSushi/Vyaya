import { QueryClientProvider } from "@tanstack/react-query";
import { AuthScreen } from "@/components/auth/AuthScreen";
import { AppShell } from "@/components/layout/AppShell";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { queryClient } from "@/lib/queryClient";

function RootView() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center bg-white">
        <div className="h-9 w-9 animate-pulse rounded-2xl bg-[#0A0A0A]" />
      </main>
    );
  }

  return user ? <AppShell /> : <AuthScreen />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RootView />
      </AuthProvider>
    </QueryClientProvider>
  );
}
