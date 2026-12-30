-- ============================================================
-- Domácí Finance – schéma databáze
-- Spusť v Supabase SQL Editoru
-- ============================================================
--
-- ⚠️  POVINNÝ KROK V DASHBOARDU – bez něj je appka otevřená komukoli
--
--  1) Authentication → Sign In / Providers → Email
--       vypni „Allow new users to sign up"
--       (jinak se kdokoli zaregistruje a uvidí celou vaši evidenci)
--
--  2) Authentication → Users → Add user
--       zadej e-mail + heslo a zaškrtni „Auto Confirm User"
--       (takhle se vytvoří účty pro domácnost; registrace z appky není možná)
--
-- Model přístupu: data jsou společná pro celou domácnost – každý
-- přihlášený uživatel vidí a edituje všechno.
-- ============================================================
--
-- MODEL DAT (podle Google Sheetu „Utrata", list Odpovědi formuláře 1)
--
-- Skutečnost i plán leží ve stejné tabulce `zaznamy`, rozlišené
-- sloupcem `typ_polozky`. Plánovaná položka je plnohodnotná budoucí
-- transakce – má datum, částku, protistranu i podkategorii. Díky
-- tomu jde dělat projekce cashflow na konkrétní dny a plánovat
-- na úrovni podkategorií.
--
-- ============================================================

-- ============================================================
-- 1. Osnova (dvouúrovňové kategorie)
-- ============================================================
CREATE TABLE IF NOT EXISTS osnova (
  id           BIGSERIAL PRIMARY KEY,
  nazev        TEXT NOT NULL,
  parent_id    BIGINT REFERENCES osnova(id) ON DELETE CASCADE,
  -- 'obe' je pro kategorie, kam patří obojí — Spoření (vklad i výběr),
  -- Půjčka (splátka i čerpání). Rozhoduje jen o tom, kdy se kategorie nabídne
  -- při zápisu; směr záznamu nese `zaznamy.typ`. NULL je pro podkategorie,
  -- ty typ dědí z nadřazené.
  typ          TEXT,
  kod          TEXT,                                     -- kód ze sheetu: 1.1, 10.8
  poradi       INTEGER DEFAULT 0,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- kód je unikátní, ale jen tam, kde je vyplněný
CREATE UNIQUE INDEX IF NOT EXISTS osnova_kod_uniq ON osnova(kod) WHERE kod IS NOT NULL;

-- ============================================================
-- 2. Peněženky
--    Odpovídají sloupci „Typ placeni" ve zdrojovém sheetu.
--    „Penezenka" z listu Pivot = „Hotovost" z deníku (totéž).
--    „Budouci" z listu Pivot NENÍ peněženka – je to dopočítaný
--    zůstatek po zahrnutí plánovaných položek.
-- ============================================================
CREATE TABLE IF NOT EXISTS penezenky (
  id                  BIGSERIAL PRIMARY KEY,
  nazev               TEXT NOT NULL,
  pocatecni_zustatek  NUMERIC(12,2) DEFAULT 0,
  barva               TEXT DEFAULT '#c8f060',
  -- Peněženka, která se přestala používat (zrušená kreditka, stravenky).
  -- Mizí z nabídek a z přehledu, ale záznamy ani zůstatek jí nikdo nebere —
  -- v tabulce zůstatků se v letech, kdy na ní něco bylo, pořád vypisuje,
  -- jinak by se z celkového součtu ztratily peníze.
  skryta              BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 3. Záznamy – skutečnost i plán
-- ============================================================
CREATE TABLE IF NOT EXISTS zaznamy (
  id              BIGSERIAL PRIMARY KEY,
  datum           DATE NOT NULL,              -- kdy se to stalo
  castka          NUMERIC(12,2) NOT NULL,     -- vždy kladná, směr určuje `typ`
  typ             TEXT CHECK (typ IN ('prijem', 'vydaj')) NOT NULL,
  typ_polozky     TEXT NOT NULL DEFAULT 'skutecnost',
  kategorie_id    BIGINT REFERENCES osnova(id),
  kde             TEXT,
  poznamka        TEXT,
  penezenka_id    BIGINT REFERENCES penezenky(id),
  zapsano_dne     TIMESTAMPTZ,                -- „Časová značka" ze sheetu;
                                              -- liší se od `datum` i o měsíce
                                              -- (zpětné zápisy), proto ne created_at
  potvrzeno       BOOLEAN NOT NULL DEFAULT FALSE,
  prevod_skupina  TEXT,                       -- páruje obě nohy převodu mezi
                                              -- peněženkami (#11): vyloučeno
                                              -- ze součtů příjmů a výdajů,
                                              -- započítáno v zůstatcích.
                                              -- Skupina s jednou nohou = druhá
                                              -- se nenašla, viz
                                              -- tools/najdi-prevody.sql
  pravidelna      BOOLEAN NOT NULL DEFAULT FALSE,  -- mandatorní pravidelná
                                              -- platba (hypotéka, zálohy,
                                              -- pojistky, investice) – výdaj,
                                              -- kterého se nejde zbavit
  zdroj_radek     INTEGER,                    -- číslo řádku ve zdrojovém
                                              -- sheetu; klíč importu historie,
                                              -- viz unikátní index níž
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- `zdroj_radek` drží číslo řádku ve zdrojovém sheetu „Utrata". Je to klíč
-- importu historie (`on conflict (zdroj_radek) do update`), takže import jde
-- pustit opakovaně, aniž by se řádky zduplikovaly. Záznamy zadané v appce ho
-- nemají, proto je unikátní index částečný.
ALTER TABLE zaznamy ADD COLUMN IF NOT EXISTS zdroj_radek INTEGER;

-- Pravidelné (mandatorní) platby se neodvozují z pravidla, ale označují přímo
-- na pohybu. Nastavují se hromadně podle dvojice „kde + hlavní kategorie“;
-- appka je u nového záznamu navrhne, když stejnou dvojici v historii najde.
ALTER TABLE zaznamy ADD COLUMN IF NOT EXISTS pravidelna BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE penezenky ADD COLUMN IF NOT EXISTS skryta BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE osnova  DROP CONSTRAINT IF EXISTS osnova_typ_check;
ALTER TABLE osnova  DROP CONSTRAINT IF EXISTS osnova_typ_chk;
ALTER TABLE osnova  ADD  CONSTRAINT osnova_typ_chk
  CHECK (typ IN ('prijem', 'vydaj', 'obe'));

ALTER TABLE zaznamy DROP CONSTRAINT IF EXISTS zaznamy_typ_polozky_chk;
ALTER TABLE zaznamy ADD  CONSTRAINT zaznamy_typ_polozky_chk
  CHECK (typ_polozky IN ('skutecnost', 'plan'));

-- ============================================================
-- Indexy
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_zaznamy_datum       ON zaznamy(datum);
CREATE INDEX IF NOT EXISTS idx_zaznamy_kategorie   ON zaznamy(kategorie_id);
CREATE INDEX IF NOT EXISTS idx_zaznamy_penezenka   ON zaznamy(penezenka_id);
CREATE INDEX IF NOT EXISTS idx_zaznamy_typ_polozky ON zaznamy(typ_polozky);
CREATE INDEX IF NOT EXISTS idx_zaznamy_prevod      ON zaznamy(prevod_skupina)
  WHERE prevod_skupina IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_osnova_parent       ON osnova(parent_id);

-- Na tomhle indexu stojí idempotence importu deníku. Je částečný záměrně:
-- unikátnost se vynucuje jen u importovaných řádků. Důsledek, na který je
-- potřeba myslet — `ON CONFLICT` musí predikát zopakovat
-- (`on conflict (zdroj_radek) where zdroj_radek is not null`), jinak ho
-- Postgres neodvodí; a PostgREST z částečného indexu konflikt odvodit neumí
-- vůbec, takže `Prefer: resolution=merge-duplicates` tady nefunguje.
CREATE UNIQUE INDEX IF NOT EXISTS zaznamy_zdroj_radek_uniq ON zaznamy(zdroj_radek)
  WHERE zdroj_radek IS NOT NULL;

-- ============================================================
-- ENERGIE (#9) – odečty měřidel a ceník. Zdroj je list „Energie" ze
-- sheetu; `zdroj_radek` drží číslo řádku, aby šel import pustit znovu.
-- ============================================================
CREATE TABLE IF NOT EXISTS energie_odecty (
  id                BIGSERIAL PRIMARY KEY,
  datum             DATE NOT NULL,
  voda              NUMERIC(12,2),      -- stav vodoměru v m³
  t1                NUMERIC(12,2),      -- stav elektroměru VT (kWh)
  t2                NUMERIC(12,2),      -- stav elektroměru NT (kWh)
  -- Příznak „tímhle odečtem začíná nové měřidlo". Spotřebu za daný řádek
  -- nelze spočítat — stav starého měřidla v okamžiku výměny nikdo nezapsal
  -- — a naivní odčítání by vyrobilo nesmysl (skok ze 767 na 10 m³).
  vymena_vodomer    BOOLEAN NOT NULL DEFAULT FALSE,
  vymena_elektromer BOOLEAN NOT NULL DEFAULT FALSE,
  poznamka          TEXT,
  zdroj_radek       INTEGER,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS energie_cenik (
  id               BIGSERIAL PRIMARY KEY,
  platnost_od      DATE NOT NULL,
  platnost_do      DATE,               -- NULL = platí dosud
  vt               NUMERIC(10,4) NOT NULL,   -- Kč/kWh ve vysokém tarifu
  nt               NUMERIC(10,4) NOT NULL,   -- Kč/kWh v nízkém tarifu
  mesicni_fix      NUMERIC(10,2) NOT NULL DEFAULT 0,
  -- Cena vody a zálohy nejsou v sheetu rozlišené podle období; jsou
  -- převzaté z jediné buňky a ve všech obdobích stejné.
  voda             NUMERIC(10,2),
  zaloha_elektrina NUMERIC(10,2),
  zaloha_voda      NUMERIC(10,2),
  poznamka         TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_energie_odecty_datum ON energie_odecty(datum);
CREATE INDEX IF NOT EXISTS idx_energie_cenik_od     ON energie_cenik(platnost_od);

-- Stejná logika jako u zaznamy_zdroj_radek_uniq: idempotence importu.
CREATE UNIQUE INDEX IF NOT EXISTS energie_odecty_zdroj_uniq ON energie_odecty(zdroj_radek)
  WHERE zdroj_radek IS NOT NULL;

-- ============================================================
-- SPOŘENÍ (#10) – měsíční snímek majetku a závazků z listu „Sporeni".
-- Jiná agenda než deník: ten sleduje tok, tohle stav k prvnímu dni měsíce.
-- Uloženy jsou jen vstupy; čisté jmění, změna a cashflow se dopočítávají
-- v appce, stejně jako v sheetu, kde to jsou taky jen vzorce.
-- ============================================================
CREATE TABLE IF NOT EXISTS sporeni (
  id          BIGSERIAL PRIMARY KEY,
  datum       DATE NOT NULL UNIQUE,     -- snímek k prvnímu dni měsíce
  -- aktiva
  penzijko    NUMERIC(14,2) NOT NULL DEFAULT 0,
  uniqua      NUMERIC(14,2) NOT NULL DEFAULT 0,
  amundi      NUMERIC(14,2) NOT NULL DEFAULT 0,
  -- závazky, ukládají se záporně (tak jsou i v sheetu)
  garant      NUMERIC(14,2) NOT NULL DEFAULT 0,
  hypoteka    NUMERIC(14,2) NOT NULL DEFAULT 0,
  pujcky      NUMERIC(14,2) NOT NULL DEFAULT 0,
  -- zůstatky; NULL = v daném snímku se ještě nesledovaly (před 1/2023)
  akarta      NUMERIC(14,2),
  ucet        NUMERIC(14,2),
  -- Rezerva, kterou si sheet drží bokem: cashflow = akarta + ucet − rezerva.
  -- V sheetu není sloupcem, je dopočtená z „Available balance" a „Cashflow";
  -- její výše se v čase měnila (70 000 → 10 000 → 50 000 Kč).
  rezerva     NUMERIC(14,2),
  projekce    BOOLEAN NOT NULL DEFAULT FALSE,   -- dopředný odhad, ne skutečnost
  poznamka    TEXT,
  zdroj_radek INTEGER,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sporeni_datum ON sporeni(datum);

-- ============================================================
-- PLÁN PO POLOŽKÁCH – „Benzín 5 500 měsíčně", „Servis 12 000 jednou
-- v dubnu", „Pergola 150 000, termín neznámý". Z položky se rozpisují
-- obyčejné záznamy typu plán (jeden na měsíc, kdy se platí), propojené přes
-- zaznamy.plan_polozka_id. Úprava položky je smaže a rozepíše znovu.
-- `castka` je částka za jednu platbu: za měsíc, za kvartál, jednorázově;
-- u „rozpustit" a „neznamy" za celý rok.
-- ============================================================
CREATE TABLE IF NOT EXISTS plan_polozky (
  id            BIGSERIAL PRIMARY KEY,
  rok           INTEGER NOT NULL,
  nazev         TEXT NOT NULL,
  typ           TEXT NOT NULL CHECK (typ IN ('prijem', 'vydaj')),
  kategorie_id  BIGINT REFERENCES osnova(id) ON DELETE SET NULL,
  castka        NUMERIC(12,2) NOT NULL CHECK (castka >= 0),
  perioda       TEXT NOT NULL CHECK (perioda IN
                  ('mesicne', 'kvartalne', 'jednou', 'rozpustit', 'neznamy')),
  mesic_od      INTEGER NOT NULL DEFAULT 1  CHECK (mesic_od BETWEEN 1 AND 12),
  mesic_do      INTEGER NOT NULL DEFAULT 12 CHECK (mesic_do BETWEEN 1 AND 12),
  penezenka_id  BIGINT REFERENCES penezenky(id) ON DELETE SET NULL,
  poznamka      TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
-- Plánovač je pracovní verze: změna položky se do záznamů propíše až
-- tlačítkem „Aktualizovat plán". Do té doby nese položka příznak.
ALTER TABLE plan_polozky ADD COLUMN IF NOT EXISTS ceka    BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE plan_polozky ADD COLUMN IF NOT EXISTS smazana BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_plan_polozky_rok ON plan_polozky(rok);

ALTER TABLE zaznamy ADD COLUMN IF NOT EXISTS plan_polozka_id BIGINT
  REFERENCES plan_polozky(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_zaznamy_plan_polozka ON zaznamy(plan_polozka_id)
  WHERE plan_polozka_id IS NOT NULL;

ALTER TABLE plan_polozky ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "auth_all" ON plan_polozky;
CREATE POLICY "auth_all" ON plan_polozky FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================
-- RLS – přístup má jen přihlášený uživatel (role `authenticated`).
-- Role `anon` (klíč zapečený v index.html) nemá k datům nic.
-- ============================================================
ALTER TABLE osnova    ENABLE ROW LEVEL SECURITY;
ALTER TABLE penezenky ENABLE ROW LEVEL SECURITY;
ALTER TABLE zaznamy   ENABLE ROW LEVEL SECURITY;
ALTER TABLE energie_odecty ENABLE ROW LEVEL SECURITY;
ALTER TABLE energie_cenik  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sporeni        ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_all" ON osnova;
DROP POLICY IF EXISTS "anon_all" ON penezenky;
DROP POLICY IF EXISTS "anon_all" ON zaznamy;

DROP POLICY IF EXISTS "auth_all" ON osnova;
DROP POLICY IF EXISTS "auth_all" ON penezenky;
DROP POLICY IF EXISTS "auth_all" ON zaznamy;
DROP POLICY IF EXISTS "auth_all" ON energie_odecty;
DROP POLICY IF EXISTS "auth_all" ON energie_cenik;
DROP POLICY IF EXISTS "auth_all" ON sporeni;

CREATE POLICY "auth_all" ON osnova    FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "auth_all" ON penezenky FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "auth_all" ON zaznamy   FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "auth_all" ON energie_odecty FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "auth_all" ON energie_cenik  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "auth_all" ON sporeni        FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================
-- Výchozí peněženky (podle hodnot „Typ placeni" v deníku).
-- Počáteční zůstatky nastaví import historie.
-- ============================================================
INSERT INTO penezenky (nazev, pocatecni_zustatek, barva)
SELECT * FROM (VALUES
  ('Ucet',      0, '#c8f060'),
  ('Hotovost',  0, '#60c8f0'),
  ('Kreditka',  0, '#f0a860'),
  ('Stravenka', 0, '#a860f0'),
  ('SkipPay',   0, '#60f0a8'),
  ('Unicredit', 0, '#f0d060')
) AS v(nazev, pocatecni_zustatek, barva)
WHERE NOT EXISTS (SELECT 1 FROM penezenky);

-- ============================================================
-- POZNÁMKA K MIGRACI ZE STARÉHO SCHÉMATU
--
-- Tabulka `plan` (měsíční částka na kategorii) byla nahrazena
-- sloupcem `zaznamy.typ_polozky` a v databázi je přejmenovaná na
-- `_archiv_plan`. Až si ověříš, že nic nechybí, smaž ji ručně
-- v SQL editoru:
--     DROP TABLE _archiv_plan;
-- ============================================================

-- ============================================================
-- ÚČTENKY – jednotlivé položky nákupu a třetí úroveň kategorií
--
-- Účtenka se do deníku propíše jako jeden záznam za každou podkategorii
-- (stejně jako „Rozdělit do dalších kategorií"), takže Přehled, Rok ani
-- zůstatky o účtenkách nic nevědí. Třetí úroveň (`druhy`) záměrně NENÍ
-- v `osnova`: appka tam počítá s přesně dvěma úrovněmi.
--
-- Přístup mají jen členové domácnosti v homie_private.finance_members.
-- V živé databázi tak hlídají i ostatní tabulky; politiky „auth_all" výš
-- v tomhle souboru jsou starší stav.
-- ============================================================
CREATE SCHEMA IF NOT EXISTS homie_private;
GRANT USAGE ON SCHEMA homie_private TO authenticated;
CREATE TABLE IF NOT EXISTS homie_private.finance_members (user_id UUID PRIMARY KEY);
GRANT SELECT ON homie_private.finance_members TO authenticated;

-- Třetí úroveň: Strava › Nakupy › Sladkosti
CREATE TABLE IF NOT EXISTS druhy (
  id            BIGSERIAL PRIMARY KEY,
  nazev         TEXT NOT NULL,
  kategorie_id  BIGINT NOT NULL REFERENCES osnova(id),
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (kategorie_id, nazev)
);

-- Slovník: co znamená zkratka na účtence. Druh se určuje tady, ne na
-- položce, takže oprava zařazení platí i zpětně pro všechny nákupy.
CREATE TABLE IF NOT EXISTS zbozi (
  id               BIGSERIAL PRIMARY KEY,
  obchod           TEXT NOT NULL,
  text_uctenky     TEXT NOT NULL,             -- velkými písmeny bez háčků, viz uloz_uctenku
  nazev            TEXT NOT NULL,
  kod              TEXT,                      -- číslo zboží, když ho obchod tiskne
  druh_id          BIGINT REFERENCES druhy(id) ON DELETE SET NULL,
  baleni           NUMERIC(10,3) CHECK (baleni > 0),   -- 500 (g), 45 (ks)…
  baleni_jednotka  TEXT CHECK (baleni_jednotka IN ('g', 'ml', 'ks')),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (obchod, text_uctenky)
);

CREATE TABLE IF NOT EXISTS uctenky (
  id          BIGSERIAL PRIMARY KEY,
  obchod      TEXT NOT NULL,
  pobocka     TEXT,
  datum       DATE NOT NULL,
  cas         TIME,
  celkem      NUMERIC(12,2) NOT NULL,         -- zaplaceno, po slevách
  sleva       NUMERIC(12,2) NOT NULL DEFAULT 0,
  doklad      TEXT NOT NULL,                  -- číslo dokladu, brání dvojímu zápisu
  foto        TEXT,                           -- cesta v úložišti `uctenky`
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (obchod, datum, doklad)
);

CREATE TABLE IF NOT EXISTS uctenky_polozky (
  id            BIGSERIAL PRIMARY KEY,
  uctenka_id    BIGINT NOT NULL REFERENCES uctenky(id) ON DELETE CASCADE,
  poradi        INTEGER NOT NULL,
  zbozi_id      BIGINT NOT NULL REFERENCES zbozi(id),
  kategorie_id  BIGINT NOT NULL REFERENCES osnova(id),  -- kam se zaúčtovala
  mnozstvi      NUMERIC(10,3) NOT NULL DEFAULT 1 CHECK (mnozstvi > 0),
  jednotka      TEXT NOT NULL DEFAULT 'ks' CHECK (jednotka IN ('ks', 'kg')),
  cena          NUMERIC(12,2) NOT NULL,       -- celý řádek před slevou
  sleva         NUMERIC(12,2) NOT NULL DEFAULT 0,       -- kladně
  zaplaceno     NUMERIC(12,2) GENERATED ALWAYS AS (cena - sleva) STORED,
  dph           NUMERIC(4,1),
  UNIQUE (uctenka_id, poradi)
);

-- Smazání účtenky smaže i její záznamy v deníku: je to tentýž nákup.
ALTER TABLE zaznamy ADD COLUMN IF NOT EXISTS uctenka_id BIGINT
  REFERENCES uctenky(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_zaznamy_uctenka ON zaznamy(uctenka_id)
  WHERE uctenka_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_uctenky_datum             ON uctenky(datum);
CREATE INDEX IF NOT EXISTS idx_uctenky_polozky_zbozi     ON uctenky_polozky(zbozi_id);
CREATE INDEX IF NOT EXISTS idx_uctenky_polozky_kategorie ON uctenky_polozky(kategorie_id);
CREATE INDEX IF NOT EXISTS idx_zbozi_druh                ON zbozi(druh_id);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['druhy', 'zbozi', 'uctenky', 'uctenky_polozky'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon', t || '_id_seq');
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT USAGE ON SEQUENCE public.%I TO authenticated', t || '_id_seq');
    EXECUTE format('DROP POLICY IF EXISTS finance_member_access ON public.%I', t);
    EXECUTE format('CREATE POLICY finance_member_access ON public.%I FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM homie_private.finance_members WHERE user_id = (SELECT auth.uid())))
      WITH CHECK (EXISTS (SELECT 1 FROM homie_private.finance_members WHERE user_id = (SELECT auth.uid())))', t);
  END LOOP;
END $$;

-- Zapíše účtenku, položky, slovník i záznamy v deníku. Buď všechno, nebo nic.
-- Součet položek musí sedět na haléř, jinak skončí chybou.
CREATE OR REPLACE FUNCTION uloz_uctenku(p JSONB) RETURNS BIGINT
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  u BIGINT; z BIGINT; d BIGINT; kat BIGINT; r JSONB; i INTEGER := 0; soucet NUMERIC; txt TEXT;
  obch TEXT := btrim(p->>'obchod');
BEGIN
  INSERT INTO public.uctenky (obchod, pobocka, datum, cas, celkem, doklad)
  VALUES (obch, p->>'pobocka', (p->>'datum')::date, (p->>'cas')::time,
          (p->>'celkem')::numeric, p->>'doklad')
  RETURNING id INTO u;

  FOR r IN SELECT value FROM jsonb_array_elements(p->'polozky') LOOP
    -- Háčky a mezery účtenky tisknou (a fotky ukazují) pokaždé jinak.
    txt := regexp_replace(translate(upper(btrim(r->>'text')),
      'ÁÄČĎÉĚÍĽĹŇÓÖÔŘŠŤÚŮÜÝŽ', 'AACDEEILLNOOORSTUUUYZ'), '\s+', ' ', 'g');
    i := i + 1; d := NULL; kat := (r->>'kategorie_id')::bigint;
    IF kat IS NOT NULL AND r->>'druh' IS NOT NULL THEN
      INSERT INTO public.druhy (nazev, kategorie_id) VALUES (r->>'druh', kat)
      ON CONFLICT (kategorie_id, nazev) DO UPDATE SET nazev = EXCLUDED.nazev
      RETURNING id INTO d;
    END IF;
    -- Co už ve slovníku je, zůstává: mohlo se to mezitím ručně opravit.
    INSERT INTO public.zbozi AS s (obchod, text_uctenky, nazev, kod, druh_id, baleni, baleni_jednotka)
    VALUES (obch, txt, coalesce(r->>'nazev', r->>'text'), r->>'kod', d,
            (r->>'baleni')::numeric, r->>'baleni_jednotka')
    ON CONFLICT (obchod, text_uctenky) DO UPDATE SET druh_id = coalesce(s.druh_id, EXCLUDED.druh_id)
    RETURNING id, druh_id INTO z, d;
    IF kat IS NULL THEN
      SELECT kategorie_id INTO kat FROM public.druhy WHERE id = d;
    END IF;
    IF kat IS NULL THEN
      RAISE EXCEPTION 'Položka „%" nemá podkategorii', r->>'text';
    END IF;
    INSERT INTO public.uctenky_polozky
      (uctenka_id, poradi, zbozi_id, kategorie_id, mnozstvi, jednotka, cena, sleva, dph)
    VALUES (u, i, z, kat, coalesce((r->>'mnozstvi')::numeric, 1), coalesce(r->>'jednotka', 'ks'),
            (r->>'cena')::numeric, coalesce((r->>'sleva')::numeric, 0), (r->>'dph')::numeric);
  END LOOP;

  SELECT sum(zaplaceno) INTO soucet FROM public.uctenky_polozky WHERE uctenka_id = u;
  IF soucet IS DISTINCT FROM (p->>'celkem')::numeric THEN
    RAISE EXCEPTION 'Položky dávají %, na účtence je %', soucet, p->>'celkem';
  END IF;
  UPDATE public.uctenky SET sleva =
    (SELECT sum(q.sleva) FROM public.uctenky_polozky q WHERE q.uctenka_id = u) WHERE id = u;

  INSERT INTO public.zaznamy (datum, castka, typ, typ_polozky, kategorie_id, kde, poznamka,
                              penezenka_id, zapsano_dne, uctenka_id)
  SELECT (p->>'datum')::date, abs(sum(q.zaplaceno)),
         CASE WHEN sum(q.zaplaceno) < 0 THEN 'prijem' ELSE 'vydaj' END, 'skutecnost',
         q.kategorie_id, obch,
         CASE WHEN count(*) <= 3 THEN string_agg(s.nazev, ', ' ORDER BY q.poradi) ELSE 'Nakup' END,
         (p->>'penezenka_id')::bigint, now(), u
  FROM public.uctenky_polozky q JOIN public.zbozi s ON s.id = q.zbozi_id
  WHERE q.uctenka_id = u GROUP BY q.kategorie_id HAVING sum(q.zaplaceno) <> 0;
  RETURN u;
END $$;
REVOKE ALL ON FUNCTION uloz_uctenku(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION uloz_uctenku(JSONB) TO authenticated;

-- Fotky: soukromé úložiště, čtou a zapisují jen členové domácnosti.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('uctenky', 'uctenky', FALSE, 10485760, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS uctenky_foto_clenove ON storage.objects;
CREATE POLICY uctenky_foto_clenove ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'uctenky' AND EXISTS
    (SELECT 1 FROM homie_private.finance_members WHERE user_id = (SELECT auth.uid())))
  WITH CHECK (bucket_id = 'uctenky' AND EXISTS
    (SELECT 1 FROM homie_private.finance_members WHERE user_id = (SELECT auth.uid())));
