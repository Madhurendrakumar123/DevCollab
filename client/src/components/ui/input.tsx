import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    ref={ref}
    className={cn(
      "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const Label = ({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
  <label className={cn("text-sm font-medium leading-none", className)} {...props} />
);

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";

/**
 * Label + control. The label is associated with the (single) child control via a generated id so
 * screen readers and `getByLabel` work; errors/hints are linked with aria-describedby.
 */
export function Field({ label, error, children, hint }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  const generated = React.useId();
  const only = React.isValidElement(children) ? (children as React.ReactElement<{ id?: string }>) : null;
  const id = only?.props.id ?? generated;
  const noteId = `${id}-note`;
  const control = only
    ? React.cloneElement(only as React.ReactElement<Record<string, unknown>>, { id, ...(error || hint ? { "aria-describedby": noteId } : {}), ...(error ? { "aria-invalid": true } : {}) })
    : children;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={only ? id : undefined}>{label}</Label>
      {control}
      {hint && !error && <p id={noteId} className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p id={noteId} className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
