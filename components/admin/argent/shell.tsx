import Link from "next/link";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { urbanist } from "@/components/admin/team/font";
import { cn } from "@/lib/utils";

// Page frame for the money pages: cream canvas, Urbanist, a back link and a
// big title. No card chrome: space, a small label and the text.

export function MoneyPage({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn(urbanist.className, "mx-auto w-full max-w-5xl pb-24 text-[#1F1A16]", className)}>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 bg-[#F6F1EA]" />
      {children}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="mb-4 inline-flex h-10 items-center gap-1.5 text-sm font-bold text-[#6B625B] hover:text-[#1F1A16]">
      <ArrowLeftIcon size={16} weight="bold" /> {children}
    </Link>
  );
}

export function NotInstalled() {
  return (
    <p role="alert" className="rounded-2xl bg-[#FCEFD4] px-4 py-3 text-sm font-semibold text-[#6E4300]">
      Les ventes 3D ne sont pas encore installées : la migration 119 est à lancer dans Supabase.
    </p>
  );
}

export function LoadFailed({ what }: { what: string }) {
  return (
    <p role="alert" className="rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E]">
      {what} n’a pas pu se charger. Rechargez la page dans un instant.
    </p>
  );
}

export const inputClass =
  "h-11 w-full rounded-xl bg-white px-3 text-[15px] font-semibold text-[#1F1A16] outline-none ring-1 ring-[#E4DBD0] placeholder:text-[#A59A8F] focus:ring-2 focus:ring-[#C96A2E]";

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[12px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs font-medium text-[#8A7F75]">{hint}</span>}
    </label>
  );
}

export const primaryButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#C96A2E] px-5 text-sm font-extrabold text-white transition-colors hover:bg-[#A8521D] disabled:opacity-50";
export const secondaryButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#EEE6DC] px-5 text-sm font-extrabold text-[#1F1A16] transition-colors hover:bg-[#E4DBD0] disabled:opacity-50";
