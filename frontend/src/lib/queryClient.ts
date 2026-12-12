import { QueryClient } from "@tanstack/react-query";
import { ApiClientError } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (
          error instanceof ApiClientError &&
          [400, 401, 403, 404, 409].includes(error.status)
        ) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});
