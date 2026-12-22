import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import {
  addDecimals,
  clampNonNegativeDecimal,
  getLocalTimezone,
  multiplyDecimalRate,
  normalizeDecimal,
  parseMinorUnits,
  formatMinorUnits,
  subtractDecimals,
} from "@/lib/currency";
import type {
  Account,
  Category,
  TransactionDayGroup,
  TransactionFeedResponse,
  TransactionItem,
  TransactionType,
  User,
} from "@/types/api";

export const TRANSACTIONS_KEY_PREFIX = ["transactions"] as const;

export interface CreateTransactionInput {
  type: TransactionType;
  category_id: string | null;
  account_id: string | null;
  to_account_id?: string | null;
  base_amount: string;
  base_currency: string;
  secondary_currency: string;
  note: string | null;
  transacted_at: string;
  // Metadata for optimistic UI rendering
  _meta: {
    user: User;
    category: Category | null;
    account: Account | null;
    toAccount?: Account | null;
    rate: number | string;
  };
}

export interface UpdateTransactionInput {
  id: string;
  type?: TransactionType;
  category_id?: string | null;
  account_id?: string | null;
  to_account_id?: string | null;
  clear_account?: boolean;
  base_amount?: string;
  base_currency?: string;
  secondary_currency?: string;
  note?: string | null;
  transacted_at?: string;
  _meta?: {
    user: User;
    category: Category | null;
    account: Account | null;
    toAccount?: Account | null;
    rate: number | string;
  };
}

function getLocalDateKey(isoDate: string): string {
  const d = new Date(isoDate);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatOptimisticDayLabel(dateKey: string): string {
  const now = new Date();
  const todayKey = getLocalDateKey(now.toISOString());
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = getLocalDateKey(yesterday.toISOString());

  if (dateKey === todayKey) return "Today";
  if (dateKey === yesterdayKey) return "Yesterday";
  const [y, m, d] = dateKey.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  return target.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function isInCurrentLocalWeek(isoDate: string): boolean {
  const now = new Date();
  const dayOfWeek = (now.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 7);
  const target = new Date(isoDate);
  return target >= weekStart && target < weekEnd;
}

function recomputeDayTotals(day: TransactionDayGroup): TransactionDayGroup {
  let exp = 0n;
  let inc = 0n;
  for (const tx of day.transactions) {
    const val = parseMinorUnits(tx.display_amount, 2) ?? 0n;
    if (tx.type === "expense") exp += val;
    else if (tx.type === "income") inc += val;
  }
  return {
    ...day,
    expense_total_primary: formatMinorUnits(exp, 2),
    income_total_primary: formatMinorUnits(inc, 2),
  };
}

function buildOptimisticTx(
  id: string,
  input: CreateTransactionInput
): TransactionItem {
  const { user, category, account, toAccount = null, rate } = input._meta;
  const baseAmtStr = normalizeDecimal(input.base_amount, 2);
  const convertedAmtStr = multiplyDecimalRate(baseAmtStr, rate, 4);
  const rateStr = normalizeDecimal(rate, 8);

  const isPrimaryInput = input.base_currency === user.primary_currency;
  const displayAmtStr = isPrimaryInput
    ? baseAmtStr
    : multiplyDecimalRate(baseAmtStr, rate, 2);
  const displayCurr = user.primary_currency;
  const displaySecAmtStr = isPrimaryInput
    ? multiplyDecimalRate(baseAmtStr, rate, 2)
    : baseAmtStr;
  const displaySecCurr = isPrimaryInput
    ? input.secondary_currency
    : input.base_currency;

  const isTransfer = input.type === "transfer";
  const categoryName = isTransfer
    ? `${account?.name ?? "Account"} → ${toAccount?.name ?? "Account"}`
    : (category?.name ?? "Category");
  const categoryEmoji = isTransfer ? "⇄" : (category?.emoji ?? "🏷️");

  return {
    id,
    type: input.type,
    account_id: account?.id ?? null,
    account_name: account?.name ?? null,
    account_icon: account?.icon ?? null,
    to_account_id: isTransfer ? (toAccount?.id ?? null) : null,
    to_account_name: isTransfer ? (toAccount?.name ?? null) : null,
    to_account_icon: isTransfer ? (toAccount?.icon ?? null) : null,
    category_id: isTransfer ? null : (category?.id ?? null),
    category_name: categoryName,
    category_emoji: categoryEmoji,
    base_amount: baseAmtStr,
    base_currency: input.base_currency,
    converted_amount: convertedAmtStr,
    secondary_currency: input.secondary_currency,
    exchange_rate_used: rateStr,
    display_amount: displayAmtStr,
    display_currency: displayCurr,
    display_secondary_amount: displaySecAmtStr,
    display_secondary_currency: displaySecCurr,
    note: input.note,
    transacted_at: input.transacted_at,
    created_at: new Date().toISOString(),
  };
}

export function useTransactionFeed() {
  const qc = useQueryClient();
  const tz = getLocalTimezone();
  const feedKey = [...TRANSACTIONS_KEY_PREFIX, "feed", tz] as const;
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const query = useQuery<TransactionFeedResponse>({
    queryKey: feedKey,
    queryFn: () =>
      apiRequest<TransactionFeedResponse>(
        `/transactions?tz=${encodeURIComponent(tz)}&limit=60`
      ),
  });

  const loadMore = async () => {
    const current = qc.getQueryData<TransactionFeedResponse>(feedKey);
    if (!current || !current.has_more || isLoadingMore) return;
    const offset = current.days.reduce(
      (sum, day) => sum + day.transactions.length,
      0
    );
    setIsLoadingMore(true);
    try {
      const nextPage = await apiRequest<TransactionFeedResponse>(
        `/transactions?tz=${encodeURIComponent(tz)}&limit=60&offset=${offset}`
      );
      qc.setQueryData<TransactionFeedResponse>(feedKey, (prev) => {
        if (!prev) return nextPage;
        const mergedDays = prev.days.map((d) => ({
          ...d,
          transactions: [...d.transactions],
        }));
        for (const incomingDay of nextPage.days) {
          const existingIdx = mergedDays.findIndex(
            (d) => d.date === incomingDay.date
          );
          if (existingIdx >= 0) {
            const seenIds = new Set(
              mergedDays[existingIdx].transactions.map((tx) => tx.id)
            );
            for (const tx of incomingDay.transactions) {
              if (!seenIds.has(tx.id)) {
                mergedDays[existingIdx].transactions.push(tx);
              }
            }
            mergedDays[existingIdx] = recomputeDayTotals(
              mergedDays[existingIdx]
            );
          } else {
            mergedDays.push(incomingDay);
          }
        }
        return {
          ...prev,
          has_more: nextPage.has_more,
          total_count: nextPage.total_count,
          days: mergedDays,
        };
      });
    } finally {
      setIsLoadingMore(false);
    }
  };

  return {
    ...query,
    isLoadingMore,
    loadMore,
  };
}

export function useCreateTransaction() {
  const qc = useQueryClient();
  const tz = getLocalTimezone();
  const feedKey = [...TRANSACTIONS_KEY_PREFIX, "feed", tz] as const;

  return useMutation({
    mutationFn: ({ _meta: _, ...body }: CreateTransactionInput) =>
      apiRequest<TransactionItem>("/transactions", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onMutate: async (variables) => {
      await qc.cancelQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
      const previous = qc.getQueryData<TransactionFeedResponse>(feedKey);
      if (!previous) return { previous };

      const optimistic = buildOptimisticTx(`temp-${Date.now()}`, variables);
      const dateKey = getLocalDateKey(optimistic.transacted_at);

      const nextDays = previous.days.map((d) => ({
        ...d,
        transactions: [...d.transactions],
      }));

      const existingDayIdx = nextDays.findIndex((d) => d.date === dateKey);
      if (existingDayIdx >= 0) {
        nextDays[existingDayIdx].transactions = [
          optimistic,
          ...nextDays[existingDayIdx].transactions,
        ].sort(
          (a, b) =>
            new Date(b.transacted_at).getTime() -
            new Date(a.transacted_at).getTime()
        );
        nextDays[existingDayIdx] = recomputeDayTotals(nextDays[existingDayIdx]);
      } else {
        const createdGroup = recomputeDayTotals({
          date: dateKey,
          label: formatOptimisticDayLabel(dateKey),
          expense_total_primary: "0.00",
          income_total_primary: "0.00",
          transactions: [optimistic],
        });
        nextDays.push(createdGroup);
        nextDays.sort((a, b) => b.date.localeCompare(a.date));
      }

      let nextWeeklySpent = normalizeDecimal(previous.weekly_spent, 2);
      let nextWeeklySec = normalizeDecimal(previous.weekly_spent_secondary, 2);
      let nextWeeklyIncome = normalizeDecimal(previous.weekly_income, 2);
      if (isInCurrentLocalWeek(optimistic.transacted_at)) {
        if (optimistic.type === "expense") {
          nextWeeklySpent = addDecimals(nextWeeklySpent, optimistic.display_amount, 2);
          nextWeeklySec = addDecimals(nextWeeklySec, optimistic.display_secondary_amount, 2);
        } else if (optimistic.type === "income") {
          nextWeeklyIncome = addDecimals(nextWeeklyIncome, optimistic.display_amount, 2);
        }
      }

      qc.setQueryData<TransactionFeedResponse>(feedKey, {
        ...previous,
        weekly_spent: nextWeeklySpent,
        weekly_spent_secondary: nextWeeklySec,
        weekly_income: nextWeeklyIncome,
        total_count: previous.total_count + 1,
        days: nextDays,
      });

      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(feedKey, context.previous);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
      void qc.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
}

export function useUpdateTransaction() {
  const qc = useQueryClient();
  const tz = getLocalTimezone();
  const feedKey = [...TRANSACTIONS_KEY_PREFIX, "feed", tz] as const;

  return useMutation({
    mutationFn: ({ id, _meta: _, ...body }: UpdateTransactionInput) =>
      apiRequest<TransactionItem>(`/transactions/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onMutate: async (variables) => {
      await qc.cancelQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
      const previous = qc.getQueryData<TransactionFeedResponse>(feedKey);
      if (!previous || !variables._meta) return { previous };

      const existingTx = previous.days
        .flatMap((d) => d.transactions)
        .find((tx) => tx.id === variables.id);
      if (!existingTx) return { previous };

      const merged: CreateTransactionInput = {
        type: variables.type ?? existingTx.type,
        category_id:
          variables.category_id !== undefined
            ? variables.category_id
            : existingTx.category_id,
        account_id: variables.clear_account
          ? null
          : variables.account_id !== undefined
            ? variables.account_id
            : existingTx.account_id,
        to_account_id:
          variables.to_account_id !== undefined
            ? variables.to_account_id
            : existingTx.to_account_id,
        base_amount: variables.base_amount ?? existingTx.base_amount,
        base_currency: variables.base_currency ?? existingTx.base_currency,
        secondary_currency:
          variables.secondary_currency ?? existingTx.secondary_currency,
        note: variables.note !== undefined ? variables.note : existingTx.note,
        transacted_at: variables.transacted_at ?? existingTx.transacted_at,
        _meta: variables._meta,
      };
      const updatedTx = buildOptimisticTx(variables.id, merged);

      let nextWeeklySpent = normalizeDecimal(previous.weekly_spent, 2);
      let nextWeeklySec = normalizeDecimal(previous.weekly_spent_secondary, 2);
      let nextWeeklyIncome = normalizeDecimal(previous.weekly_income, 2);
      if (isInCurrentLocalWeek(existingTx.transacted_at)) {
        if (existingTx.type === "expense") {
          nextWeeklySpent = subtractDecimals(nextWeeklySpent, existingTx.display_amount, 2);
          nextWeeklySec = subtractDecimals(nextWeeklySec, existingTx.display_secondary_amount, 2);
        } else if (existingTx.type === "income") {
          nextWeeklyIncome = subtractDecimals(nextWeeklyIncome, existingTx.display_amount, 2);
        }
      }
      if (isInCurrentLocalWeek(updatedTx.transacted_at)) {
        if (updatedTx.type === "expense") {
          nextWeeklySpent = addDecimals(nextWeeklySpent, updatedTx.display_amount, 2);
          nextWeeklySec = addDecimals(nextWeeklySec, updatedTx.display_secondary_amount, 2);
        } else if (updatedTx.type === "income") {
          nextWeeklyIncome = addDecimals(nextWeeklyIncome, updatedTx.display_amount, 2);
        }
      }

      const strippedDays = previous.days
        .map((d) => ({
          ...d,
          transactions: d.transactions.filter((tx) => tx.id !== variables.id),
        }))
        .filter((d) => d.transactions.length > 0);

      const targetDateKey = getLocalDateKey(updatedTx.transacted_at);
      const dayIdx = strippedDays.findIndex((d) => d.date === targetDateKey);
      if (dayIdx >= 0) {
        strippedDays[dayIdx].transactions = [
          updatedTx,
          ...strippedDays[dayIdx].transactions,
        ].sort(
          (a, b) =>
            new Date(b.transacted_at).getTime() -
            new Date(a.transacted_at).getTime()
        );
      } else {
        strippedDays.push({
          date: targetDateKey,
          label: formatOptimisticDayLabel(targetDateKey),
          expense_total_primary: "0.00",
          income_total_primary: "0.00",
          transactions: [updatedTx],
        });
        strippedDays.sort((a, b) => b.date.localeCompare(a.date));
      }

      qc.setQueryData<TransactionFeedResponse>(feedKey, {
        ...previous,
        weekly_spent: clampNonNegativeDecimal(nextWeeklySpent, 2),
        weekly_spent_secondary: clampNonNegativeDecimal(nextWeeklySec, 2),
        weekly_income: clampNonNegativeDecimal(nextWeeklyIncome, 2),
        days: strippedDays.map(recomputeDayTotals),
      });

      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(feedKey, context.previous);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
      void qc.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  const tz = getLocalTimezone();
  const feedKey = [...TRANSACTIONS_KEY_PREFIX, "feed", tz] as const;

  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/transactions/${id}`, { method: "DELETE" }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
      const previous = qc.getQueryData<TransactionFeedResponse>(feedKey);
      if (!previous) return { previous };

      const targetTx = previous.days
        .flatMap((d) => d.transactions)
        .find((tx) => tx.id === id);

      let nextWeeklySpent = normalizeDecimal(previous.weekly_spent, 2);
      let nextWeeklySec = normalizeDecimal(previous.weekly_spent_secondary, 2);
      let nextWeeklyIncome = normalizeDecimal(previous.weekly_income, 2);
      if (targetTx && isInCurrentLocalWeek(targetTx.transacted_at)) {
        if (targetTx.type === "expense") {
          nextWeeklySpent = subtractDecimals(nextWeeklySpent, targetTx.display_amount, 2);
          nextWeeklySec = subtractDecimals(nextWeeklySec, targetTx.display_secondary_amount, 2);
        } else if (targetTx.type === "income") {
          nextWeeklyIncome = subtractDecimals(nextWeeklyIncome, targetTx.display_amount, 2);
        }
      }

      const nextDays = previous.days
        .map((d) => ({
          ...d,
          transactions: d.transactions.filter((tx) => tx.id !== id),
        }))
        .filter((d) => d.transactions.length > 0)
        .map(recomputeDayTotals);

      qc.setQueryData<TransactionFeedResponse>(feedKey, {
        ...previous,
        weekly_spent: clampNonNegativeDecimal(nextWeeklySpent, 2),
        weekly_spent_secondary: clampNonNegativeDecimal(nextWeeklySec, 2),
        weekly_income: clampNonNegativeDecimal(nextWeeklyIncome, 2),
        total_count: Math.max(0, previous.total_count - 1),
        days: nextDays,
      });

      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(feedKey, context.previous);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: TRANSACTIONS_KEY_PREFIX });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
      void qc.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
}
