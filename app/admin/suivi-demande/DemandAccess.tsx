"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";

// Founder and Director: turn « Suivi de la demande » on or off for one person.

type Person = { id: string; name: string; level: string; byLevel: boolean; granted: boolean; canChange: boolean };

export function DemandAccess() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/suivi-demande/acces", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Chargement impossible (${res.status}).`);
        setPeople(body.people);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Chargement impossible."));
  }, []);

  async function toggle(person: Person, enabled: boolean) {
    setSaving(person.id);
    setError("");
    try {
      const res = await fetch("/api/admin/suivi-demande/acces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: person.id, enabled }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Enregistrement impossible (${res.status}).`);
      setPeople((list) => list?.map((p) => (p.id === person.id ? { ...p, granted: enabled } : p)) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="max-w-xl">
      <h2 className="text-lg font-black">Qui voit le suivi de la demande</h2>
      <p className="mt-1 text-sm text-neutral-500">
        Le Fondateur et le Directeur le voient toujours. Pour les autres, activez l&apos;accès une personne à la fois. Il prend effet à leur prochaine page.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm font-bold text-red-600">
          {error}
        </p>
      )}
      {!people && !error && <p className="mt-4 text-sm text-neutral-500">Chargement…</p>}
      <ul className="mt-5 space-y-4">
        {people?.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-4">
            <span>
              <span className="block text-sm font-bold text-neutral-900">{p.name}</span>
              <span className="block text-xs text-neutral-500">
                {p.level}
                {p.byLevel ? " · par son niveau" : ""}
              </span>
            </span>
            <Switch
              checked={p.granted}
              disabled={!p.canChange || saving === p.id}
              onCheckedChange={(v) => toggle(p, v)}
              aria-label={`Accès au suivi de la demande pour ${p.name}`}
            />
          </li>
        ))}
        {people && !people.length && <li className="text-sm text-neutral-500">Aucun membre de l&apos;équipe à afficher.</li>}
      </ul>
    </div>
  );
}
