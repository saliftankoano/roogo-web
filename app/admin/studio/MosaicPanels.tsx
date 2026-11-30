"use client";

// « Mosaïque animée » in the Studio editor (PRD approved by Salif, 2026-11-29):
// format picker, photos in expansion order with their room names, the three
// editable poster lines, and a preview drawn with the same markup as the render.

import { useEffect, useMemo, useRef, useState } from "react";
import localFont from "next/font/local";
import { ArrowDownIcon, ArrowUpIcon, LockSimpleIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import {
  MOSAIC_LAYOUTS,
  NAME_MAX,
  TEXT_MAX,
  frameStyleAt,
  mosaicCss,
  mosaicLayout,
  mosaicMarkup,
  mosaicStateAt,
  type MosaicLayoutId,
  type MosaicPhoto,
  type MosaicPlan,
  type MosaicText,
} from "@/lib/studio/mosaic";

const urbanist = localFont({ src: "../../fonts/urbanist-latin.woff2", weight: "100 900", display: "swap" });

const W = 1080;
const H = 1920;

/* ---------- saved settings, per project ---------- */

export type MosaicSettings = {
  layout: MosaicLayoutId;
  /** Room name per photo URL, so a name follows its photo when the order changes. */
  names: Record<string, string>;
  text: Partial<Pick<MosaicText, "kicker" | "title" | "facts">>;
};

export const EMPTY_MOSAIC: MosaicSettings = { layout: "bord-a-bord", names: {}, text: {} };
const KEY = (conversationId: string) => `roogo-studio-mosaic:${conversationId}`;

export function readMosaic(conversationId: string | null): MosaicSettings {
  if (!conversationId || typeof window === "undefined") return EMPTY_MOSAIC;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY(conversationId)) ?? "null") as Partial<MosaicSettings> | null;
    if (!raw) return EMPTY_MOSAIC;
    return {
      layout: MOSAIC_LAYOUTS.some((l) => l.id === raw.layout) ? (raw.layout as MosaicLayoutId) : EMPTY_MOSAIC.layout,
      names: raw.names && typeof raw.names === "object" ? raw.names : {},
      text: raw.text && typeof raw.text === "object" ? raw.text : {},
    };
  } catch {
    return EMPTY_MOSAIC;
  }
}

export function writeMosaic(conversationId: string | null, value: MosaicSettings) {
  if (!conversationId) return;
  try {
    window.localStorage.setItem(KEY(conversationId), JSON.stringify(value));
  } catch {
    // Private mode: the settings live for this visit only.
  }
}

/* ---------- format picker ---------- */

function Schematic({ id }: { id: MosaicLayoutId }) {
  const layout = mosaicLayout(id);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-full w-full" aria-hidden>
      <rect width={W} height={H} fill={layout.thumb.background} />
      {layout.slots.map((slot, i) => {
        const r = slot.rect;
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        return (
          <rect
            key={i}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            rx={slot.radius ?? 0}
            fill={layout.thumb.photo}
            transform={slot.rotate ? `rotate(${slot.rotate} ${slot.origin?.x ?? cx} ${slot.origin?.y ?? cy})` : undefined}
            stroke={id === "tirages" ? "#fff" : undefined}
            strokeWidth={id === "tirages" ? 28 : undefined}
          />
        );
      })}
      {layout.thumb.textRects.map((r, i) => (
        <rect key={`t${i}`} x={r.x} y={r.y} width={r.w} height={r.h} rx={12} fill={layout.thumb.text} />
      ))}
    </svg>
  );
}

export function MosaicFormatPicker({
  value,
  disabled,
  onChange,
}: {
  value: MosaicLayoutId;
  disabled: boolean;
  onChange: (id: MosaicLayoutId) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Format de la mosaïque" className="grid grid-cols-5 gap-1.5">
      {MOSAIC_LAYOUTS.map((layout) => {
        const active = layout.id === value;
        return (
          <button
            key={layout.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(layout.id)}
            title={`${layout.label} · ${layout.slots.length} photos`}
            className={cn(
              "group flex cursor-pointer flex-col items-center gap-1 rounded-lg p-1 transition-colors disabled:cursor-not-allowed",
              active ? "bg-primary/10" : "hover:bg-neutral-100",
            )}
          >
            <span
              className={cn(
                "block aspect-[9/16] w-full overflow-hidden rounded-[5px] ring-1 transition-shadow",
                active ? "ring-2 ring-primary" : "ring-neutral-200",
              )}
            >
              <Schematic id={layout.id} />
            </span>
            <span className={cn("text-[10px] font-semibold tabular-nums", active ? "text-[#b45a22]" : "text-neutral-500")}>
              {layout.slots.length} photos
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- photos in expansion order ---------- */

export function MosaicPhotoList({
  photos,
  count,
  names,
  activeIndex,
  canWrite,
  onMove,
  onName,
}: {
  photos: string[];
  count: number;
  names: Record<string, string>;
  activeIndex: number;
  canWrite: boolean;
  onMove: (from: number, to: number) => void;
  onName: (src: string, name: string) => void;
}) {
  return (
    <ol className="space-y-1">
      {photos.map((src, i) => {
        const inMosaic = i < count;
        return (
          <li key={src}>
            {i === count && (
              <p className="px-1 pb-1 pt-2 text-[11px] font-semibold text-neutral-400">Hors mosaïque</p>
            )}
            <div
              className={cn(
                "flex items-center gap-2 rounded-lg p-1 transition-colors",
                activeIndex === i ? "bg-primary/10" : inMosaic ? "" : "opacity-45",
              )}
            >
              <span
                className={cn(
                  "w-4 shrink-0 text-center text-[11px] font-bold tabular-nums",
                  inMosaic ? "text-[#b45a22]" : "text-neutral-400",
                )}
              >
                {inMosaic ? i + 1 : ""}
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" className="size-10 shrink-0 rounded-md object-cover" />
              {inMosaic ? (
                <input
                  value={names[src] ?? ""}
                  onChange={(event) => onName(src, event.target.value.slice(0, NAME_MAX))}
                  disabled={!canWrite}
                  maxLength={NAME_MAX}
                  placeholder="Nom de la pièce"
                  aria-label={`Nom de la photo ${i + 1}`}
                  className="h-8 min-w-0 flex-1 rounded-md border border-neutral-200 bg-white px-2 text-xs text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-primary/50 disabled:bg-neutral-50"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate text-xs text-neutral-400">Pas dans la vidéo</span>
              )}
              {canWrite && (
                <span className="flex shrink-0 flex-col">
                  <button
                    type="button"
                    onClick={() => onMove(i, i - 1)}
                    disabled={i === 0}
                    aria-label="Monter"
                    className="cursor-pointer rounded p-0.5 text-neutral-400 hover:text-primary disabled:cursor-default disabled:opacity-30"
                  >
                    <ArrowUpIcon size={12} weight="bold" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMove(i, i + 1)}
                    disabled={i === photos.length - 1}
                    aria-label="Descendre"
                    className="cursor-pointer rounded p-0.5 text-neutral-400 hover:text-primary disabled:cursor-default disabled:opacity-30"
                  >
                    <ArrowDownIcon size={12} weight="bold" />
                  </button>
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- poster lines ---------- */

const LINES: { key: "kicker" | "title" | "facts"; label: string }[] = [
  { key: "kicker", label: "Petite ligne" },
  { key: "title", label: "Titre" },
  { key: "facts", label: "Détails" },
];

export function MosaicTextEditor({
  text,
  canWrite,
  onChange,
  onReset,
  edited,
}: {
  text: MosaicText;
  canWrite: boolean;
  onChange: (key: "kicker" | "title" | "facts", value: string) => void;
  onReset: () => void;
  edited: boolean;
}) {
  return (
    <div className="space-y-1.5">
      {LINES.map(({ key, label }) => (
        <label key={key} className="block">
          <span className="px-1 text-[11px] font-medium text-neutral-500">{label}</span>
          <input
            value={text[key]}
            onChange={(event) => onChange(key, event.target.value.slice(0, TEXT_MAX))}
            disabled={!canWrite}
            maxLength={TEXT_MAX}
            className="mt-0.5 h-8 w-full rounded-md border border-neutral-200 bg-white px-2 text-xs text-neutral-800 outline-none focus:border-primary/50 disabled:bg-neutral-50"
          />
        </label>
      ))}
      <p className="flex items-center gap-1.5 px-1 pt-1 text-[11px] text-neutral-500">
        <LockSimpleIcon size={11} weight="bold" className="shrink-0" />
        <span className="min-w-0 truncate">
          {text.price ? `${text.price} ${text.unit}` : "Prix"} et le numéro viennent de l&apos;annonce.
        </span>
      </p>
      {edited && canWrite && (
        <button type="button" onClick={onReset} className="cursor-pointer px-1 text-[11px] font-semibold text-primary">
          Reprendre le texte de l&apos;annonce
        </button>
      )}
    </div>
  );
}

/* ---------- preview, on the shared clock ---------- */

export function MosaicPreview({
  layout,
  photos,
  text,
  plan,
  time,
}: {
  layout: MosaicLayoutId;
  photos: MosaicPhoto[];
  text: MosaicText;
  plan: MosaicPlan;
  time: number;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.27);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / W));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Same badge place as the render (top right, above the growing photo).
  const poster = useMemo(() => mosaicMarkup(layout, photos, text, "/logo.png?v=2"), [layout, photos, text]);
  const css = useMemo(() => mosaicCss(".m-preview"), []);
  const state = mosaicStateAt(plan, time);
  const slot = state.focus >= 0 ? mosaicLayout(layout).slots[state.focus] : null;
  const photo = state.focus >= 0 ? photos[state.focus] : null;
  const frame = slot ? frameStyleAt(slot, state.morph) : null;

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      <style>{css}</style>
      <div
        className={cn("m-preview absolute left-0 top-0 origin-top-left", urbanist.className)}
        style={{ width: W, height: H, transform: `scale(${scale})` }}
      >
        <div className="absolute inset-0" dangerouslySetInnerHTML={{ __html: poster }} />
        {frame && photo && (
          <div className="absolute inset-0">
            <div className="m-dim" style={{ opacity: state.dim }} />
            <div
              className="m-frame"
              style={{ top: frame.top, height: frame.height, transform: frame.transform, clipPath: frame.clipPath }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.src} alt="" style={{ transform: `scale(${state.push})` }} />
              {photo.name && (
                <div className="m-frame-label" style={{ opacity: state.label }}>
                  {photo.name}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="m-badge" style={{ top: 200, right: 48 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png?v=2" alt="" />
        </div>
      </div>
    </div>
  );
}
