"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Shows a one-time message passed as ?flash=… (used when the form that acted disappears) and strips it. */
export function FlashFromUrl() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [msg, setMsg] = useState<{ text: string; tone: string } | null>(null);
  useEffect(() => {
    const f = sp.get("flash");
    if (!f) return;
    setMsg({ text: f, tone: sp.get("tone") ?? "ok" });
    const next = new URLSearchParams(sp.toString());
    next.delete("flash");
    next.delete("tone");
    router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false });
  }, [sp, router, path]);
  if (!msg) return null;
  return (
    <div className={`flash ${msg.tone}`} role="status" style={{ marginTop: 0 }}>
      {msg.text}
    </div>
  );
}
