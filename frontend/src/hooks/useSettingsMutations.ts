import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AUTH_USER_QUERY_KEY, writeUserHint } from "@/hooks/useAuth";
import { ACCOUNTS_QUERY_KEY, CATEGORIES_QUERY_KEY } from "@/hooks/useMetaQueries";
import { TRANSACTIONS_KEY_PREFIX } from "@/hooks/useTransactions";
import { apiRequest } from "@/lib/api";
import type { Account, AccountType, Category, TransactionType, User } from "@/types/api";

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      fullname?: string;
      primary_currency?: string;
      secondary_currency?: string;
    }) =>
      apiRequest<User>("/users/me", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: (updatedUser) => {
      writeUserHint(updatedUser);
      qc.setQueryData(AUTH_USER_QUERY_KEY, updatedUser);
      void qc.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
    },
  });
}

export function useSendPasswordOtp() {
  return useMutation({
    mutationFn: () =>
      apiRequest<{ message: string; expires_in_seconds: number }>(
        "/users/me/password/send-otp",
        {
          method: "POST",
        }
      ),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (payload: {
      current_password: string;
      new_password: string;
      otp: string;
    }) =>
      apiRequest<{ message: string }>("/users/me/password", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { current_password: string }) =>
      apiRequest<{ message: string }>("/users/me/delete", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      writeUserHint(null);
      qc.setQueryData(AUTH_USER_QUERY_KEY, null);
      qc.clear();
    },
  });
}

export function useUpdateAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      name?: string;
      type?: AccountType;
      icon?: string;
      initial_balance?: string;
      is_default?: boolean;
    }) =>
      apiRequest<Account>(`/accounts/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY });
    },
  });
}

export function useArchiveAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/accounts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
    },
  });
}

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      name: string;
      emoji: string;
      type: TransactionType;
    }) =>
      apiRequest<Category>("/categories", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY });
    },
  });
}

export function useArchiveCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/categories/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY });
    },
  });
}
