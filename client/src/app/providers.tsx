import { useEffect, type ReactNode } from "react";
import { Provider } from "react-redux";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { store } from "./store";
import { queryClient } from "@/lib/queryClient";
import { onSessionChange } from "@/lib/axios";
import { bootstrapAuth, clearSession } from "@/features/auth/authSlice";
import { Toaster } from "@/components/ui/toast";

// If a background token refresh fails (expired / revoked session) drop back to the login screen.
onSessionChange((session) => { if (!session) { queryClient.clear(); store.dispatch(clearSession()); } });

let bootstrapped = false;
function AuthBootstrap({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (bootstrapped) return; // StrictMode runs effects twice in dev
    bootstrapped = true;
    store.dispatch(bootstrapAuth());
  }, []);
  return <>{children}</>;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthBootstrap>{children}</AuthBootstrap>
          <Toaster />
        </BrowserRouter>
      </QueryClientProvider>
    </Provider>
  );
}
