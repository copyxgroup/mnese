-- MVP schema. Apply only after reviewing retention and institution policies.
create extension if not exists pgcrypto;

create type public.consultation_status as enum (
  'aguardando', 'gravando', 'enviando', 'transcrevendo', 'organizando', 'pronto', 'erro'
);

create table public.consultations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  status public.consultation_status not null default 'aguardando',
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  note_json jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Audio deadline is set to finalized_at + 30 minutes by trusted server code.
  audio_expires_at timestamptz,
  -- Note/consultation expiry is independent; null means manual deletion only.
  expires_at timestamptz,
  error_code text check (error_code is null or error_code !~* '(audio|transcri|paciente|cpf|nome|conte[uú]do)')
);

create index consultations_owner_created_idx on public.consultations(owner_id, created_at desc);
create index consultations_audio_expires_idx on public.consultations(audio_expires_at);
create index consultations_expires_idx on public.consultations(expires_at);

create function public.set_consultation_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger consultations_updated_at before update on public.consultations
for each row execute function public.set_consultation_updated_at();

alter table public.consultations enable row level security;
create policy "read own consultations" on public.consultations
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "create own consultations" on public.consultations
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "update own consultations" on public.consultations
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "delete own consultations" on public.consultations
  for delete to authenticated using ((select auth.uid()) = owner_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('consultation-audio', 'consultation-audio', false, 52428800,
  array['audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav'])
on conflict (id) do update set public = false;

-- Object paths are owner UUID / consultation UUID / audio filename.
create policy "read own consultation audio" on storage.objects
for select to authenticated using (
  bucket_id = 'consultation-audio' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy "upload own consultation audio" on storage.objects
for insert to authenticated with check (
  bucket_id = 'consultation-audio' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy "delete own consultation audio" on storage.objects
for delete to authenticated using (
  bucket_id = 'consultation-audio' and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Retention cleanup must remove expired private objects and associated rows.
-- Configure a scheduled Edge Function/pg_cron job after checking plan support.
-- Do not assume expires_at itself deletes Storage objects.
