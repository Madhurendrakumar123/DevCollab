import { Providers } from "./providers";
import { AppErrorBoundary } from "./ErrorBoundary";
import { AppRoutes } from "@/routes/AppRoutes";

export default function App() {
  return (
    <Providers>
      <AppErrorBoundary>
        <AppRoutes />
      </AppErrorBoundary>
    </Providers>
  );
}
