import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { QuestionnaireFlow } from "@/components/carrieres/QuestionnaireFlow";
import { urbanist } from "@/components/admin/team/font";
import { getQuestionnaireRole } from "@/lib/job-applications";

// The link the team sends on WhatsApp: roogobf.com/carrieres/postuler
// (?poste=<slug> preselects a role). Role and questions live in
// QUESTIONNAIRE_ROLES (lib/job-applications.ts).

export const metadata: Metadata = {
  title: "Postuler chez Roogo à Ouagadougou",
  description: "Commercial(e) immobilier ou prospection visites 3D : choisissez le poste et répondez à quelques questions.",
  alternates: { canonical: "/carrieres/postuler" },
};

type PageProps = { searchParams: Promise<{ poste?: string }> };

export default async function PostulerPage({ searchParams }: PageProps) {
  const { poste } = await searchParams;
  const initialRole = getQuestionnaireRole(poste)?.slug ?? null;

  return (
    <div className={`${urbanist.className} min-h-screen bg-[#faf6f0] text-neutral-900`}>
      <main className="mx-auto w-full max-w-xl px-4 pb-20 pt-24 sm:px-6 md:pt-32">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#c96a2e]">Roogo recrute</p>
        <h1 className="mt-3 text-[2rem] font-extrabold leading-tight tracking-tight sm:text-5xl">Postuler chez Roogo</h1>
        <p className="mt-3 text-base leading-7 text-neutral-600">
          Quelques questions, environ 5 minutes. Pas de vidéo à envoyer.
        </p>
        <section aria-label="Formulaire de candidature" className="mt-10">
          <QuestionnaireFlow initialRole={initialRole} />
        </section>
      </main>
      <Footer />
    </div>
  );
}
