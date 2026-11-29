import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { DemandeForm } from "@/components/demande/DemandeForm";
import { SITE_URL } from "@/lib/schemas";

// roogobf.com/demande: the one link the team shares for « demandes
// spécifiques » (from 2026-11-29, no more requests by phone). No account.

export const metadata: Metadata = {
  title: "Demande spécifique : dites-nous ce que vous cherchez",
  description:
    "Maison, chambre-salon, studio, local commercial ou parcelle à Ouagadougou et ailleurs au Burkina : décrivez votre recherche, l'équipe Roogo cherche pour vous. Sans créer de compte.",
  openGraph: {
    type: "website",
    url: `${SITE_URL}/demande`,
    title: "Dites-nous ce que vous cherchez | Roogo",
    description: "Louer ou acheter au Burkina : décrivez votre recherche, l'équipe Roogo cherche pour vous.",
  },
  alternates: { canonical: "/demande" },
};

export default function DemandePage() {
  return (
    <div className="min-h-screen bg-cream">
      <main className="mx-auto max-w-xl px-4 pb-16 pt-28 sm:pt-32">
        <DemandeForm />
      </main>
      <Footer />
    </div>
  );
}
