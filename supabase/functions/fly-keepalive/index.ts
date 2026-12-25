// Neutralized 2026-12-25: dead DNS targets api/kos.khepraexperts.com eliminated.
// Original implementation preserved in evidence/backup-functions-20261225 (local).
Deno.serve(() =>
  new Response(JSON.stringify({ error: "gone", reason: "eliminated_dead_endpoint" }), {
    status: 410,
    headers: { "Content-Type": "application/json" },
  })
);
