-- LOT S1 2026-12-25: close public read on kos_rag_requests
-- Before: anon SELECT policy kos_rag_requests_select_done exposed done/refused Q&A (22 rows)
-- After: anon INSERT pending kept, read only via RPC by UUID
create or replace function public.kos_get_rag_request(p_id uuid)
returns setof public.kos_rag_requests
language sql
security definer
set search_path = public
as $$
  select * from public.kos_rag_requests
  where id = p_id and status in ('done','refused');
$$;
revoke all on function public.kos_get_rag_request(uuid) from public;
grant execute on function public.kos_get_rag_request(uuid) to anon, authenticated;
drop policy if exists kos_rag_requests_select_done on public.kos_rag_requests;
-- ROLLBACK:
-- create policy kos_rag_requests_select_done on public.kos_rag_requests
--   for select to anon, authenticated
--   using (status = any (array['done'::text,'refused'::text]));
