"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/app/actions";

type Action = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

/** A form bound to a server action, with inline success/error feedback and optional reset on success. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess,
  render,
  id,
  revealTempPassword,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  render?: (state: ActionResult | null) => ReactNode;
  id?: string;
  /** Show a copyable temporary password returned in data.tempPassword (server pages can't pass functions). */
  revealTempPassword?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className} id={id}>
      {children}
      {state?.error && (
        <div className="flash bad" role="alert">
          {state.error}
          {typeof state.data?.duplicateId === "string" && (
            <>
              {" "}
              <a href={`/candidates/${state.data.duplicateId}`}>Open the existing profile →</a>
            </>
          )}
        </div>
      )}
      {state?.ok && state.message && (
        <div className="flash ok" role="status">
          {state.message}
        </div>
      )}
      {render?.(state)}
      {revealTempPassword && state?.ok && typeof state.data?.tempPassword === "string" && (
        <CopyBox value={state.data.tempPassword} label={`Temporary password${typeof state.data.email === "string" ? ` for ${state.data.email}` : ""} — share it securely`} />
      )}
    </form>
  );
}

export function Submit({ children, className = "btn primary", confirm, name, value, disabled }: { children: ReactNode; className?: string; confirm?: string; name?: string; value?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      name={name}
      value={value}
      disabled={pending || disabled}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? "Working…" : children}
    </button>
  );
}

export function CopyBox({ value, label }: { value: string; label?: string }) {
  return (
    <div className="eq" style={{ marginTop: 8 }}>
      {label && <div className="kicker">{label}</div>}
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <code style={{ wordBreak: "break-all" }}>{value}</code>
        <button type="button" className="btn sm" onClick={() => navigator.clipboard?.writeText(value)}>
          Copy
        </button>
      </div>
    </div>
  );
}
