-- Curated, versioned guideline excerpts for grounded clinical suggestions.
-- No source is active until an administrator has verified its provenance.
create table public.clinical_guideline_sources (
  id uuid primary key default gen_random_uuid(),
  specialty_code text not null,
  society_name text not null,
  title text not null,
  publication_year integer,
  source_url text not null,
  citation text not null,
  excerpt text not null,
  verified_at timestamptz,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  check (length(excerpt) <= 20000)
);

create index clinical_guideline_sources_active_specialty_idx
  on public.clinical_guideline_sources(specialty_code) where active = true;

alter table public.clinical_guideline_sources enable row level security;
create policy "authenticated users can read active guideline sources"
  on public.clinical_guideline_sources for select to authenticated using (active = true);

-- There is intentionally no client write policy. Curated sources are loaded
-- only through an administrator-reviewed migration or server-side process.
