import {
  createContext,
  useCallback,
  useContext,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import type { User } from "@/types/api";

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  setAuthenticatedUser: (user: User) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AUTH_USER_QUERY_KEY = ["auth", "me"] as const;
export const USER_HINT_STORAGE_KEY = "vyaya_user_hint";

function readUserHint(): User | undefined {
  try {
    const raw = localStorage.getItem(USER_HINT_STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as User;
    return parsed && typeof parsed.id === "string" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function writeUserHint(user: User | null): void {
  try {
    if (user) {
      localStorage.setItem(USER_HINT_STORAGE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_HINT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();

  const { data: user, isLoading } = useQuery<User | null>({
    queryKey: AUTH_USER_QUERY_KEY,
    initialData: readUserHint,
    initialDataUpdatedAt: 0,
    queryFn: async () => {
      try {
        const current = await apiRequest<User>("/auth/me");
        writeUserHint(current);
        return current;
      } catch {
        writeUserHint(null);
        return null;
      }
    },
    staleTime: 2 * 60_000,
    retry: false,
  });

  const setAuthenticatedUser = useCallback(
    (nextUser: User) => {
      writeUserHint(nextUser);
      qc.setQueryData(AUTH_USER_QUERY_KEY, nextUser);
    },
    [qc]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      writeUserHint(null);
      qc.setQueryData(AUTH_USER_QUERY_KEY, null);
      qc.clear();
    }
  }, [qc]);

  return (
    <AuthContext.Provider
      value={{
        user: user ?? null,
        isLoading,
        setAuthenticatedUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
