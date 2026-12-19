import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { getLocalTimezone } from "@/lib/currency";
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
  category_id: string;
  account_id: string | null;
  base_amount: string;
  base_currency: string;
  secondary_currency: string;
  note: string | null;
  transacted_at: string;
  // Metadata for optimistic UI rendering
  _meta: {
    user: User;
    category: Category;
    account: Account | null;
    rate: number;
  };
}

export interface UpdateTransactionInput {
  id: string;
  type?: TransactionType;
  category_id?: string;
  account_id?: string | null;
  clear_account?: boolean;
  base_amount?: string;
  base_currency?: string;
  secondary_currency?: string;
  note?: string | null;
  transacted_at?: string;
  _meta?: {
    user: User;
    category: Category;
    account: Account | null;
    rate: number;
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
  let exp = 0;
  let inc = 0;
  for (const tx of day.transactions) {
    const val = Number(tx.display_amount) || 0;
    if (tx.type === "expense") exp += val;
    else inc += val;
  }
  return {
    ...day,
    expense_total_primary: exp.toFixed(2),
    income_total_primary: inc.toFixed(2),
  };
}

function buildOptimisticTx(
  id: string,
  input: CreateTransactionInput
): TransactionItem {
  const { user, category, account, rate } = input._meta;
  const baseAmt = Number(input.base_amount);
  const convertedAmt = baseAmt * rate;

  const isPrimaryInput = input.base_currency === user.primary_currency;
  const displayAmt = isPrimaryInput ? baseAmt : convertedAmt;
  const displayCurr = user.primary_currency;
  const displaySecAmt = isPrimaryInput ? convertedAmt : baseAmt;
  const displaySecCurr = isPrimaryInput
    ? input.secondary_currency
    : input.base_currency;

  return {
    id,
    type: input.type,
    account_id: account?.id ?? null,
    account_name: account?.name ?? null,
    account_icon: account?.icon ?? null,
    category_id: category.id,
    category_name: category.name,
    category_emoji: category.emoji,
    base_amount: baseAmt.toFixed(2),
    base_currency: input.base_currency,
    converted_amount: convertedAmt.toFixed(4),
    secondary_currency: input.secondary_currency,
    exchange_rate_used: rate.toFixed(8),
    display_amount: displayAmt.toFixed(2),
    display_currency: displayCurr,
    display_secondary_amount: displaySecAmt.toFixed(2),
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

      let nextWeeklySpent = Number(previous.weekly_spent) || 0;
      let nextWeeklySec = Number(previous.weekly_spent_secondary) || 0;
      let nextWeeklyIncome = Number(previous.weekly_income) || 0;
      if (isInCurrentLocalWeek(optimistic.transacted_at)) {
        if (optimistic.type === "expense") {
          nextWeeklySpent += Number(optimistic.display_amount) || 0;
          nextWeeklySec += Number(optimistic.display_secondary_amount) || 0;
        } else {
          nextWeeklyIncome += Number(optimistic.display_amount) || 0;
        }
      }

      qc.setQueryData<TransactionFeedResponse>(feedKey, {
        ...previous,
        weekly_spent: nextWeeklySpent.toFixed(2),
        weekly_spent_secondary: nextWeeklySec.toFixed(2),
        weekly_income: nextWeeklyIncome.toFixed(2),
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
        category_id: variables.category_id ?? existingTx.category_id,
        account_id: variables.clear_account
          ? null
          : variables.account_id !== undefined
            ? variables.account_id
            : existingTx.account_id,
        base_amount: variables.base_amount ?? existingTx.base_amount,
        base_currency: variables.base_currency ?? existingTx.base_currency,
        secondary_currency:
          variables.secondary_currency ?? existingTx.secondary_currency,
        note: variables.note !== undefined ? variables.note : existingTx.note,
        transacted_at: variables.transacted_at ?? existingTx.transacted_at,
        _meta: variables._meta,
      };
      const updatedTx = buildOptimisticTx(variables.id, merged);

      let nextWeeklySpent = Number(previous.weekly_spent) || 0;
      let nextWeeklySec = Number(previous.weekly_spent_secondary) || 0;
      let nextWeeklyIncome = Number(previous.weekly_income) || 0;
      if (isInCurrentLocalWeek(existingTx.transacted_at)) {
        if (existingTx.type === "expense") {
          nextWeeklySpent -= Number(existingTx.display_amount) || 0;
          nextWeeklySec -= Number(existingTx.display_secondary_amount) || 0;
        } else {
          nextWeeklyIncome -= Number(existingTx.display_amount) || 0;
        }
      }
      if (isInCurrentLocalWeek(updatedTx.transacted_at)) {
        if (updatedTx.type === "expense") {
          nextWeeklySpent += Number(updatedTx.display_amount) || 0;
          nextWeeklySec += Number(updatedTx.display_secondary_amount) || 0;
        } else {
          nextWeeklyIncome += Number(updatedTx.display_amount) || 0;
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
        weekly_spent: Math.max(0, nextWeeklySpent).toFixed(2),
        weekly_spent_secondary: Math.max(0, nextWeeklySec).toFixed(2),
        weekly_income: Math.max(0, nextWeeklyIncome).toFixed(2),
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

      let nextWeeklySpent = Number(previous.weekly_spent) || 0;
      let nextWeeklySec = Number(previous.weekly_spent_secondary) || 0;
      let nextWeeklyIncome = Number(previous.weekly_income) || 0;
      if (targetTx && isInCurrentLocalWeek(targetTx.transacted_at)) {
        if (targetTx.type === "expense") {
          nextWeeklySpent -= Number(targetTx.display_amount) || 0;
          nextWeeklySec -= Number(targetTx.display_secondary_amount) || 0;
        } else {
          nextWeeklyIncome -= Number(targetTx.display_amount) || 0;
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
        weekly_spent: Math.max(0, nextWeeklySpent).toFixed(2),
        weekly_spent_secondary: Math.max(0, nextWeeklySec).toFixed(2),
        weekly_income: Math.max(0, nextWeeklyIncome).toFixed(2),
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
