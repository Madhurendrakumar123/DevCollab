import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props { children: ReactNode; resetKey: string }
interface State { error: Error | null }

/** Catches render errors (and failed lazy-chunk loads) so one broken page doesn't blank the whole app. */
class Boundary extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("Unhandled UI error", error, info.componentStack); }
  componentDidUpdate(prev: Props) {
    // Navigating somewhere else gives the user a fresh attempt without a full reload.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="rounded-full bg-destructive/10 p-3 text-destructive"><AlertTriangle className="h-6 w-6" /></div>
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="max-w-md text-sm text-muted-foreground">An unexpected error stopped this page from loading. Reloading usually fixes it; your work on the server is safe.</p>
        <div className="mt-2 flex gap-2">
          <Button onClick={() => window.location.reload()}>Reload page</Button>
          <Button variant="outline" asChild><a href="/">Go to dashboard</a></Button>
        </div>
      </div>
    );
  }
}

/** Must render inside the router: it resets whenever the location changes. */
export function AppErrorBoundary({ children }: { children: ReactNode }) {
  const { key } = useLocation();
  return <Boundary resetKey={key}>{children}</Boundary>;
}
