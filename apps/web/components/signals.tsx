import type { Candidate, PodLock } from "@pragmati/core/client";

/** Tier-2 domain badges (Pragmati DS v2 + Silico DS v1). Server-safe, no client JS. */

export function IngestBadge({ c }: { c: Pick<Candidate, "extraction" | "pages"> }) {
  const x = c.extraction;
  if (!x) return <span className="ingest full">Parsed: {c.pages.length}/{c.pages.length} pages</span>;
  if (x.status === "full") return <span className="ingest full" title="CV-INGEST-BADGE: every page extracted, no truncation">Parsed: {x.pagesWithText}/{x.pagesTotal} pages ({x.chars.toLocaleString("en-US")} chars)</span>;
  if (x.status === "partial_scanned")
    return <span className="ingest partial_scanned" title={`Pages ${x.blankPages.join(", ")} are scanned images with no text layer — routed to OCR / manual review`}>Partial: {x.pagesWithText}/{x.pagesTotal} pages · p.{x.blankPages.join(",")} scanned → OCR queue</span>;
  return <span className="ingest needs_ocr" title="Image-only PDF: AI ranking bypassed, mandatory human review">Scanned PDF · 0/{x.pagesTotal} text pages → OCR queue / manual review</span>;
}

export function SupplyTag({ c }: { c: Pick<Candidate, "supply"> }) {
  const s = c.supply;
  if (!s) return null;
  if (s.type === "internal_bench") {
    const days = s.rolloffDate ? Math.ceil((new Date(s.rolloffDate).getTime() - Date.now()) / 86400000) : null;
    return <span className="chip bench" title="Rolling off a client assignment (synced from Bench-Allocation ERP)">Internal Bench · {days == null ? "available" : days <= 0 ? "rolled off" : `rolling off in ${days}d`}{s.rolloffDate ? ` (${s.rolloffDate.slice(0, 10)})` : ""}</span>;
  }
  if (s.type === "external_agency" && s.agency) {
    const active = new Date(s.agency.ownedUntil) > new Date();
    return <span className="chip agency" title="First-submittal ownership (180-day fee clock)">Agency: {s.agency.name} · {active ? `owned until ${s.agency.ownedUntil.slice(0, 10)}` : "ownership expired"}</span>;
  }
  return <span className="chip">External direct</span>;
}

export function QualityStrip({ c }: { c: Pick<Candidate, "quality"> }) {
  const q = c.quality;
  if (!q?.codility && !q?.english) return null;
  const ago = q.codility ? Math.max(0, Math.round((Date.now() - new Date(q.codility.at).getTime()) / 86400000)) : 0;
  return (
    <span className="qstrip">
      {q.codility && <span className={`chip ${q.codility.pass ? "ok" : "bad"}`}>Codility: {q.codility.score}/100 ({q.codility.pass ? "PASS" : `FAIL — ${ago}d ago`})</span>}
      {q.english && <span className="chip brand">English: {q.english}{q.english === "C1" || q.english === "C2" ? " client-ready" : ""}</span>}
    </span>
  );
}

export function PodLockBadge({ lock }: { lock: PodLock | null }) {
  if (!lock) return null;
  const map = { AVAILABLE: ["ok", "Available"], SOFT_LOCKED: ["soft", "Soft-locked"], HARD_LOCKED: ["hard", "Hard-locked"], PLACED: ["", "Placed"] } as const;
  const [tone, label] = map[lock.status];
  return <span className={`chip ${tone}`} title={lock.message ?? "Open for submittal to any pod"}>{label}{lock.status !== "AVAILABLE" ? (lock.elsewhere ? " · other pod" : " · your pod") : ""}</span>;
}

export function CollisionBanner({ lock }: { lock: PodLock | null }) {
  if (!lock || !lock.elsewhere || lock.status === "AVAILABLE") return null;
  return <div className={`lockbanner ${lock.status === "SOFT_LOCKED" ? "soft" : ""}`}><strong>{lock.status === "SOFT_LOCKED" ? "Collision guard" : "Submittal blocked"}:</strong> {lock.message}</div>;
}
