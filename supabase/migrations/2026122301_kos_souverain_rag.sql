-- KOS souverain: file requetes RAG + gel externe + search_path. Idempotent.
create table if not exists public.kos_rag_requests(
  id uuid primary key default gen_random_uuid(),
  question text not null,
  status text not null default 'pending'
    check(status in ('pending','processing','done','refused','error')),
  answer text, sources jsonb, top_similarity double precision,
  model_embed text, model_llm text, error_message text,
  created_at timestamptz not null default now(),
  processed_at timestamptz);
alter table public.kos_rag_requests enable row level security;
drop policy if exists kos_rag_requests_insert_anon on public.kos_rag_requests;
create policy kos_rag_requests_insert_anon on public.kos_rag_requests
  for insert to anon,authenticated with check(status='pending');
drop policy if exists kos_rag_requests_select_done on public.kos_rag_requests;
create policy kos_rag_requests_select_done on public.kos_rag_requests
  for select to anon,authenticated using(status in ('done','refused'));
grant insert,select on public.kos_rag_requests to anon,authenticated;
update public.ai_providers set enabled=false
 where lower(provider) in ('openai','anthropic','pinecone');
update public.kos_embedding_queue set status='pending',attempts=0
 where status='processing' and processed_at is null;
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in
    ('hybrid_search','kos_search_unified_v3','search_kos','match_chunks')
  loop
    execute format('alter function %s set search_path = public, extensions', r.sig);
  end loop;
end $$;
