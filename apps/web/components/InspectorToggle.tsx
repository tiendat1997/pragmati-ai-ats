"use client";
import { useState } from "react";
import { Inspector } from "./Inspector";

export function InspectorToggle({ canControl }: { canControl: boolean; tenantId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn sm" onClick={() => setOpen(!open)} aria-pressed={open}>
        ⚙ Inspector
      </button>
      {open && <Inspector onClose={() => setOpen(false)} canControl={canControl} />}
    </>
  );
}
