// Shown the moment a staff member clicks an admin link, while the server
// builds the page. Without it the click looks like it did nothing for the
// one to three seconds the page takes (measured 2026-11-28).
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-4xl px-1" aria-busy="true" aria-live="polite">
      <p className="sr-only">Chargement de la page</p>
      <div className="h-9 w-56 animate-pulse rounded-full bg-neutral-200/70" />
      <div className="mt-3 h-5 w-80 max-w-full animate-pulse rounded-full bg-neutral-200/50" />
      <div className="mt-8 grid gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-neutral-200/50" />
        ))}
      </div>
    </div>
  );
}
