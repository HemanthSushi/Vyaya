import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import type {
  Account,
  AccountType,
  Category,
  CurrencyItem,
  ExchangeRateResponse,
  TransactionType,
} from "@/types/api";

export const ACCOUNTS_QUERY_KEY = ["accounts"] as const;
export const CATEGORIES_QUERY_KEY = ["categories"] as const;
export const CURRENCIES_QUERY_KEY = ["currencies"] as const;

export function useAccounts() {
  return useQuery<Account[]>({
    queryKey: ACCOUNTS_QUERY_KEY,
    queryFn: () => apiRequest<Account[]>("/accounts"),
  });
}

export function useCreateAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      name: string;
      type: AccountType;
      icon: string;
      initial_balance?: string;
      is_default?: boolean;
    }) =>
      apiRequest<Account>("/accounts", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY });
    },
  });
}

export function useCategories(type?: TransactionType) {
  return useQuery<Category[]>({
    queryKey: CATEGORIES_QUERY_KEY,
    queryFn: () => apiRequest<Category[]>("/categories"),
    select: (items) =>
      type ? items.filter((item) => item.type === type) : items,
  });
}

export async function fetchCurrencies(): Promise<CurrencyItem[]> {
  const res = await apiRequest<{ currencies: CurrencyItem[] }>("/currencies");
  return res.currencies;
}

export function useCurrencies() {
  return useQuery<CurrencyItem[]>({
    queryKey: CURRENCIES_QUERY_KEY,
    queryFn: fetchCurrencies,
    staleTime: 24 * 60 * 60_000,
    gcTime: 24 * 60 * 60_000,
  });
}

export function useExchangeRate(fromCurrency: string, toCurrency: string) {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();

  return useQuery<ExchangeRateResponse>({
    queryKey: ["rate", from, to],
    queryFn: () =>
      apiRequest<ExchangeRateResponse>(
        `/currencies/rate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      ),
    enabled: Boolean(from && to),
    staleTime: 60 * 60_000,
  });
}
