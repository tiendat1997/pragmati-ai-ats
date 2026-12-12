"use client";
import { useActionState, useRef } from "react";
import { loginAction } from "@/app/actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <form action={action} className="stack" id="login-form">
      <input type="hidden" name="next" value={next} />
      <label className="field">
        <span>Work email</span>
        <input name="email" type="email" autoComplete="username" required placeholder="name@company.vn" id="login-email" />
      </label>
      <label className="field">
        <span>Password</span>
        <input name="password" type="password" autoComplete="current-password" required id="login-password" />
      </label>
      {state?.error && <div className="flash bad" role="alert">{state.error}</div>}
      <button className="btn primary lg" type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export function DemoAccounts({ accounts, password }: { accounts: { email: string; name: string; org: string; role: string }[]; password: string | null }) {
  const filled = useRef(false);
  return (
    <div className="stack" style={{ gap: 6 }}>
      {accounts.map((a) => (
        <button
          key={a.email}
          type="button"
          className="acct"
          onClick={() => {
            const e = document.getElementById("login-email") as HTMLInputElement | null;
            const p = document.getElementById("login-password") as HTMLInputElement | null;
            if (e) e.value = a.email;
            if (p && password) p.value = password;
            filled.current = true;
            p?.focus();
          }}
        >
          <span>
            <strong>{a.name}</strong> <span className="muted">· {a.org}</span>
            <br />
            <span className="muted">{a.email}</span>
          </span>
          <span className="chip">{a.role}</span>
        </button>
      ))}
    </div>
  );
}


