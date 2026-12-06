"use client";

// The Roogo hut, animated the way the mobile splash does it: a slow breathing
// pulse while we wait, a hop with a check when it worked, a puff of smoke
// from the chimney, and a greyed hut when we are offline. Respects
// prefers-reduced-motion (the hut then stays still).

import gsap from "gsap";
import Image from "next/image";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type CabaneState = "attente" | "succes" | "fumee" | "hors-ligne" | "calme";

function reduced() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function CabaneRoogo({ state = "calme", size = 96, label, className }: { state?: CabaneState; size?: number; label?: string; className?: string }) {
  const hut = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const check = useRef<SVGSVGElement>(null);
  const smoke = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced() || !hut.current) return;
    const ctx = gsap.context(() => {
      if (state === "attente") {
        gsap.to(hut.current, { scale: 1.04, duration: 0.5, ease: "sine.inOut", repeatDelay: 0.15, yoyo: true, repeat: -1 });
        gsap.to(shadow.current, { scaleX: 0.9, opacity: 0.25, duration: 0.5, ease: "sine.inOut", repeatDelay: 0.15, yoyo: true, repeat: -1 });
      }
      if (state === "succes") {
        const tl = gsap.timeline();
        tl.fromTo(hut.current, { y: 0 }, { y: -size * 0.22, duration: 0.22, ease: "power2.out" })
          .to(hut.current, { y: 0, duration: 0.34, ease: "bounce.out" })
          .fromTo(shadow.current, { scaleX: 0.7 }, { scaleX: 1, duration: 0.34, ease: "power2.out" }, "<")
          .fromTo(check.current, { scale: 0.98, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.3, ease: "power2.out" }, "-=0.2");
      }
      if (state === "fumee" || state === "succes") {
        const puffs = smoke.current?.querySelectorAll("span");
        if (puffs?.length) {
          gsap.fromTo(
            puffs,
            { y: 0, x: 0, scale: 0.98, autoAlpha: 0 },
            { y: -size * 0.4, x: (i) => (i % 2 ? 6 : -4), scale: 1.2, autoAlpha: 0.7, duration: 0.5, ease: "sine.out", stagger: 0.2, repeat: state === "fumee" ? -1 : 0, repeatDelay: 0.6, onComplete: () => { gsap.to(puffs, { autoAlpha: 0, duration: 0.4 }); } },
          );
        }
      }
    });
    return () => ctx.revert();
  }, [state, size]);

  return (
    <div className={cn("inline-flex flex-col items-center", className)} role={label ? "status" : undefined} aria-live={label ? "polite" : undefined}>
      <div className="relative" style={{ width: size, height: size }}>
        <div ref={smoke} aria-hidden="true" className="pointer-events-none absolute" style={{ left: size * 0.62, top: size * 0.08 }}>
          {[0, 1, 2].map((i) => (
            <span key={i} className="absolute block rounded-full bg-[#D6CBBE] opacity-0" style={{ width: size * 0.12, height: size * 0.12 }} />
          ))}
        </div>
        <div ref={hut} className={cn("relative h-full w-full", state === "hors-ligne" && "opacity-50 grayscale")}>
          <Image src="/images/cabane/cabane-roogo-360.png" alt="" fill sizes={`${size}px`} className="object-contain" priority={false} />
        </div>
        <div ref={shadow} aria-hidden="true" className="absolute left-1/2 -translate-x-1/2 rounded-[50%] bg-[#1F1A16] opacity-15" style={{ bottom: -size * 0.04, width: size * 0.6, height: size * 0.06 }} />
        {state === "succes" && (
          <svg ref={check} aria-hidden="true" viewBox="0 0 32 32" className="absolute -right-1 -top-1" style={{ width: size * 0.34, height: size * 0.34 }}>
            <circle cx="16" cy="16" r="15" fill="#2F7D4A" />
            <path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      {label && <p className="mt-3 text-center text-sm font-semibold text-[#4A4540]">{label}</p>}
    </div>
  );
}
