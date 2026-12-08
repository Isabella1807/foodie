-- foodie database-skema
-- Indsættes i Supabase: SQL Editor -> New query -> kør det hele på én gang

create table public.foods (
  id           uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null,
  kcal         integer not null check (kcal >= 0),
  per_unit     text check (per_unit in ('g', 'ml')), -- sat = kcal er pr. 100 g/ml; tom = kcal er pr. portion
  piece_size   numeric check (piece_size > 0), -- valgfri: hvad ét stk vejer/fylder (fx én kiks = 13 g)
  last_used_at timestamptz,
  created_at   timestamptz not null default now()
);

-- Kørte du en ældre udgave af dette skema, så tilføj kolonnerne med:
-- alter table public.foods add column per_unit text check (per_unit in ('g', 'ml'));
-- alter table public.foods add column piece_size numeric check (piece_size > 0);

create table public.entries (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  food_name  text not null,          -- kopi af navnet på log-tidspunktet
  kcal       integer not null check (kcal >= 0),
  eaten_on   date not null,          -- LOKAL kalenderdag, beregnet på telefonen
  created_at timestamptz not null default now()
);

alter table public.foods   enable row level security;
alter table public.entries enable row level security;

create policy "own foods" on public.foods
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "own entries" on public.entries
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create index entries_user_eaten_idx on public.entries (user_id, eaten_on desc);
create index foods_user_idx on public.foods (user_id);

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.

create table public.weights (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kg          numeric not null check (kg > 0),
  measured_on date not null,          -- LOKAL kalenderdag, beregnet på telefonen
  created_at  timestamptz not null default now()
);

-- Mål: én række pr. bruger — dagligt kalorie-mål og målvægt
create table public.goals (
  user_id   uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  kcal_goal integer check (kcal_goal > 0),
  goal_kg   numeric check (goal_kg > 0)
);

-- Hygge-/festdage: dage brugeren selv markerer, så en planlagt festdag ikke
-- vises som en fejl. Én række pr. markeret dag.
create table public.celebrations (
  id      uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date    date not null,
  unique (user_id, date)
);

alter table public.weights      enable row level security;
alter table public.goals        enable row level security;
alter table public.celebrations enable row level security;

create policy "own weights" on public.weights
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "own goals" on public.goals
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "own celebrations" on public.celebrations
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create index weights_user_measured_idx on public.weights (user_id, measured_on desc);
create index celebrations_user_date_idx on public.celebrations (user_id, date);

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.
-- Det tilføjer krops-tal og aktivitet pr. dag, så de matcher på alle enheder.

-- Krops-tal: én række pr. bruger (højde, alder, køn, generelt aktivitetsniveau)
create table public.profiles (
  user_id   uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  height_cm integer check (height_cm > 0),
  age       integer check (age > 0),
  sex       text check (sex in ('kvinde', 'mand')),
  activity  text check (activity in ('stille', 'let', 'moderat', 'aktiv'))
);

-- Aktivitet pr. dag: én række for hver dag, der er sat til et niveau
create table public.day_activity (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date    date not null,
  level   text not null check (level in ('stille', 'let', 'moderat', 'aktiv')),
  primary key (user_id, date)
);

alter table public.profiles     enable row level security;
alter table public.day_activity enable row level security;

create policy "own profile" on public.profiles
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "own day_activity" on public.day_activity
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.
-- Det tilføjer protein, kulhydrat og fedt (gram) på madvarer og måltider, og
-- en stregkode på madvaren, så en skannet vare genkendes næste gang.
-- Tallene på en madvare følger kalorierne: pr. 100 g/ml hvis per_unit er sat,
-- ellers pr. portion. På et måltid er det de gram, der faktisk blev spist.

alter table public.foods   add column protein numeric check (protein >= 0);
alter table public.foods   add column carbs   numeric check (carbs >= 0);
alter table public.foods   add column fat     numeric check (fat >= 0);
alter table public.foods   add column barcode text;
alter table public.entries add column protein numeric check (protein >= 0);
alter table public.entries add column carbs   numeric check (carbs >= 0);
alter table public.entries add column fat     numeric check (fat >= 0);

create index foods_user_barcode_idx on public.foods (user_id, barcode);

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.
-- Det tilføjer daglige mål for protein, kulhydrat og fedt (gram), og plads til
-- ingredienserne på en ret, så en ret bygget af flere varer kan ses og rettes.

alter table public.goals add column protein_goal integer check (protein_goal > 0);
alter table public.goals add column carbs_goal   integer check (carbs_goal > 0);
alter table public.goals add column fat_goal     integer check (fat_goal > 0);
alter table public.foods add column ingredients jsonb;

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.
-- Det giver plads til et automatisk dagsmål: hvor mange kg om ugen du vil
-- tabe — så regner appen selv dagsmålet ud fra dit målte forbrug.

alter table public.goals add column loss_per_week numeric check (loss_per_week > 0);

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.
-- Det tilføjer fibre (gram) på madvarer og måltider — samme grundlag som
-- protein, kulhydrat og fedt — og et dagligt fiber-mål (tomt = appen regner
-- et udgangspunkt ud fra dine krops-tal).

alter table public.foods   add column fiber      numeric check (fiber >= 0);
alter table public.entries add column fiber      numeric check (fiber >= 0);
alter table public.goals   add column fiber_goal integer check (fiber_goal > 0);

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.
-- Det tilføjer bevægelse pr. dag: et kryds med minutter og evt. hvad det var
-- (gåtur, VR-spil, cykel …). Én række pr. dag. Bevægelsen ændrer ikke dagens
-- kalorie-mål — den viser sig i det målte forbrug, når vægten følger med.

create table public.movement (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date    date not null,
  minutes integer not null check (minutes > 0),
  kind    text, -- en fast slags (gang, vr, cykel, badminton, andet) eller fri tekst (fx svømning)
  primary key (user_id, date)
);

alter table public.movement enable row level security;

create policy "own movement" on public.movement
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Kørte du en ældre udgave af dette skema, så kør kun alt herfra og ned.
-- Bevægelsen må være hvad som helst (badminton, svømning, dans …), ikke kun
-- de fire faste slags — så den faste liste i databasen fjernes. Uden dette
-- afviser databasen en selvskrevet slags, og den går tabt ved næste hentning.

alter table public.movement drop constraint if exists movement_kind_check;

-- ---------------------------------------------------------------------------
-- Min plan (kør kun dette, hvis du allerede har kørt alt ovenfor)
--
-- Planen mod målvægten skal vide, hvornår den blev sat i gang, og hvad man
-- vejede den dag. Ellers kan appen ikke sige, om man er foran eller bagud.
-- Selve kurven regnes ud i appen af de tal, der allerede står her:
-- goal_kg (målvægten), loss_per_week (hvor hurtigt) og det målte forbrug.

alter table public.goals add column if not exists plan_start_on date;
alter table public.goals add column if not exists plan_start_kg numeric check (plan_start_kg > 0);

-- ---------------------------------------------------------------------------
-- Din egen bund under dagsmålet (kør kun dette, hvis du har kørt alt ovenfor)
--
-- Det automatiske dagsmål er forbruget minus underskuddet. Falder forbruget,
-- falder målet — også når det falder, fordi der blev sprunget en træning over.
-- Så ville mindre motion betyde mindre mad, og det er en dårlig handel. Med en
-- bund her rykker måldatoen i stedet, og maden bliver stående.

alter table public.goals add column if not exists min_kcal integer check (min_kcal >= 1200);

-- ---------------------------------------------------------------------------
-- Hvad planen regner med, at du træner (kør kun dette, hvis du har kørt alt ovenfor)
--
-- Før stod der fast "en time, seks dage om ugen" i koden. Laver man i
-- virkeligheden 45 minutter, passer måldatoen ikke. Nu sættes begge dele under
-- "Mine mål", så planen regner på det, der faktisk sker.

alter table public.goals add column if not exists plan_minutes integer check (plan_minutes between 10 and 240);
alter table public.goals add column if not exists plan_days    integer check (plan_days between 1 and 7);

-- ---------------------------------------------------------------------------
-- Km på gåture (kør kun dette, hvis du har kørt alt ovenfor)
--
-- En gåtur koster næsten det samme pr. km, uanset tempoet. Minutter gange én
-- sats giver for meget for en rolig tur og for lidt for en rask. Med km regnes
-- en ren gå-dag ud fra distancen i stedet. Kør dette FØR appen med km-feltet
-- kommer ud — ellers afviser databasen hver gemt dag, og den går tabt.

alter table public.movement add column if not exists km numeric check (km > 0);

-- ---------------------------------------------------------------------------
-- Krop: målebånd og fedtprocent (kør kun dette, hvis du har kørt alt ovenfor)
--
-- Når man styrketræner, kan vægten stå stille, mens taljen bliver mindre. Mål
-- med målebånd viser det. Én række pr. dag, og hvert sted kan være tomt.
--
-- Fedtprocenten fra et kropstjek gemmes sammen med vægten og datoen for
-- tjekket: sammen giver de vægten uden fedt, som protein-målet regnes ud fra.
-- waist_spot bruges ikke længere (appen siger selv "to fingre under navlen"),
-- men kolonnen bliver stående: en ældre profil på telefonen kan stadig sende den.

create table if not exists public.body_measurements (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_on date not null,          -- LOKAL kalenderdag, beregnet på telefonen
  waist_cm    numeric check (waist_cm > 0),
  hip_cm      numeric check (hip_cm > 0),
  thigh_cm    numeric check (thigh_cm > 0),
  arm_cm      numeric check (arm_cm > 0),
  primary key (user_id, measured_on)
);

alter table public.body_measurements enable row level security;

create policy "own body_measurements" on public.body_measurements
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table public.profiles add column if not exists body_fat_pct  numeric check (body_fat_pct > 0 and body_fat_pct < 100);
alter table public.profiles add column if not exists body_check_kg numeric check (body_check_kg > 0);
alter table public.profiles add column if not exists body_check_on date;
alter table public.profiles add column if not exists waist_spot    text;

-- ---------------------------------------------------------------------------
-- Urets kcal på en træning (kør kun dette, hvis du har kørt alt ovenfor)
--
-- Appen gætter ellers på, hvad en træning kostede: minutter gange én sats. Har
-- uret målt det, kan de aktive kcal skrives ind, og så er det dét tal,
-- hygge-kontoen bruger for den dag. Planen selv ændrer sig ikke af det.
-- Kør dette FØR du skriver det første tal ind — ellers afviser databasen den
-- dag, og tallet står kun på den telefon, det blev tastet på.

alter table public.movement add column if not exists kcal integer check (kcal > 0);
