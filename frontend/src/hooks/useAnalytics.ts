import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { getLocalTimezone } from "@/lib/currency";
import type { AnalyticsPeriod, AnalyticsResponse } from "@/types/api";

export function useAnalytics(period: AnalyticsPeriod) {
  const tz = getLocalTimezone();
  return useQuery<AnalyticsResponse>({
    queryKey: ["analytics", period, tz],
    queryFn: () =>
      apiRequest<AnalyticsResponse>(
        `/analytics?period=${period}&type=expense&tz=${encodeURIComponent(tz)}`
      ),
  });
}
