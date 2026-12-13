import { QueryClient } from "@tanstack/react-query";
import { ApiClientError } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60_000,
      gcTime: 10 * 60_000,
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
