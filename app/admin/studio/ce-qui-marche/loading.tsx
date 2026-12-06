import { CabaneRoogo } from "@/components/admin/argent/CabaneRoogo";

export default function Loading() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-4 px-1 pt-16" aria-busy="true" aria-live="polite">
      <div className="flex items-center gap-5">
        <CabaneRoogo state="attente" size={112} />
        <div className="flex flex-col gap-1">
          <strong className="text-[22px] font-extrabold text-[#1F1A16]">Lecture des réseaux</strong>
          <span className="text-[15px] text-[#4A4540]">TikTok, Facebook, Instagram, YouTube.</span>
        </div>
      </div>
    </div>
  );
}
