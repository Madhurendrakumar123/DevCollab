import { QueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => {
        const status = (err as AxiosError).response?.status;
        if (status && status >= 400 && status < 500) return false; // do not retry client errors
        return count < 2;
      },
    },
  },
});
