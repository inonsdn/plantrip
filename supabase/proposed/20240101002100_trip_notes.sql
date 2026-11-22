-- TripMate :: trip notes  —  PROPOSED, NOT APPLIED
--
-- This file is deliberately outside supabase/migrations/ so that `supabase db
-- push` cannot pick it up. Nothing has run it. Until somebody does, the notes
-- tab is read-only and says so: it never pretends to have saved anything.
--
-- To turn the tab on:
--     git mv supabase/proposed/20240101002100_trip_notes.sql supabase/migrations/
--     supabase db push          # or run this file against the project
--
-- Nothing in the application has to change afterwards. The tab asks PostgREST
-- for the table on every load and switches itself on when the answer stops
-- being PGRST205.
--
-- Why a table and not a column on `trips`: the document is edited far more
-- often than a trip's name or dates, and a write to `trips` touches the row
-- every tab of the app reads on every page. A separate row keeps notes out of
-- that path, and lets the notes carry their own updated_at and updated_by.

create table public.trip_notes (
  id uuid primary key default extensions.gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  -- One NoteDocument; see src/lib/notes/types.ts. Validated in the client and
  -- again in the server action before it is written.
  document jsonb not null default '{"version":1,"blocks":[]}'::jsonb,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One document per trip: the upsert in saveTripNotesAction conflicts on this.
  unique (trip_id),
  -- A document is an object with an array of blocks, and is not allowed to
  -- grow without bound. Everything finer is the application's business.
  constraint trip_notes_document_is_document check (
    jsonb_typeof(document) = 'object'
    and jsonb_typeof(document -> 'blocks') = 'array'
    and jsonb_array_length(document -> 'blocks') <= 2000
  ),
  constraint trip_notes_document_size check (pg_column_size(document) <= 1048576)
);

create index trip_notes_trip_id_idx on public.trip_notes (trip_id);

create trigger trip_notes_set_updated_at
  before update on public.trip_notes
  for each row execute function public.set_updated_at();

-- Same rule as every other trip-owned table: active members only, checked
-- through the same helper so there is one definition of who may read a trip.
alter table public.trip_notes enable row level security;

create policy trip_notes_select on public.trip_notes
  for select to authenticated using (public.is_active_trip_member(trip_id));
create policy trip_notes_insert on public.trip_notes
  for insert to authenticated with check (public.is_active_trip_member(trip_id));
create policy trip_notes_update on public.trip_notes
  for update to authenticated
  using (public.is_active_trip_member(trip_id))
  with check (public.is_active_trip_member(trip_id));
create policy trip_notes_delete on public.trip_notes
  for delete to authenticated using (public.is_active_trip_member(trip_id));

-- The anonymous role has no business here, as with every other trip table.
revoke all on public.trip_notes from anon;

notify pgrst, 'reload schema';
