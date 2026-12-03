-- OPTIONAL as of 2026-12-02: the website no longer uses Supabase at all. Its content now
-- lives in the site's own Netlify storage and is edited in the Shoreworks Portal
-- (console "WPT Website"). The old Supabase project still accepts writes from its
-- public anon key, but nothing on the site reads it any more. Pause or delete the
-- project in Supabase, or run this once in its SQL Editor to make it read-only.

do $$
declare t text; p record;
begin
  foreach t in array array['wpt_events','wpt_staff','wpt_gallery','wpt_hours'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Events: the public only sees active ones.
drop policy if exists "public read" on public.wpt_events;
create policy "public read" on public.wpt_events for select to anon, authenticated using (active = true);

-- Storage bucket wpt-images: keep public reads, block anonymous uploads/deletes.
do $$
declare p record;
begin
  for p in select policyname from pg_policies
           where schemaname = 'storage' and tablename = 'objects'
             and (coalesce(qual,'') || coalesce(with_check,'')) like '%wpt-images%'
             and cmd in ('INSERT','UPDATE','DELETE','ALL') loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

-- Edits from now on: Supabase dashboard (Table Editor / Storage), or a
-- server-side function that uses the service_role key kept in Netlify env vars.
