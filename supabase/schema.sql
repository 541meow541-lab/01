-- ============================================================================
-- 台灣中央行政架構互動式人員圖 (Phase 2) - Supabase PostgreSQL Schema
-- 包含四張關聯表：agencies、positions、people、terms
-- 以及前端組織圖查詢視圖：gov_org_chart_nodes 與公開讀寫 RLS 權限設定
-- ============================================================================

-- 通用 updated_at 觸發函式
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. agencies（機關階層表）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.agencies (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES public.agencies(id) ON DELETE SET NULL,
  gov_code TEXT UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT,
  level INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT '部會',
  official_url TEXT NOT NULL DEFAULT '',
  address TEXT,
  phone TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agencies_parent_id ON public.agencies(parent_id);
CREATE INDEX IF NOT EXISTS idx_agencies_level ON public.agencies(level);
CREATE INDEX IF NOT EXISTS idx_agencies_category ON public.agencies(category);

DROP TRIGGER IF EXISTS trg_agencies_updated_at ON public.agencies;
CREATE TRIGGER trg_agencies_updated_at
  BEFORE UPDATE ON public.agencies
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. positions（職位表）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.positions (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  parent_position_id TEXT REFERENCES public.positions(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  rank_tier TEXT NOT NULL DEFAULT '首長',
  level INTEGER NOT NULL DEFAULT 0,
  is_head BOOLEAN NOT NULL DEFAULT TRUE,
  constituency TEXT,
  committee TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_positions_agency_id ON public.positions(agency_id);
CREATE INDEX IF NOT EXISTS idx_positions_parent_position_id ON public.positions(parent_position_id);
CREATE INDEX IF NOT EXISTS idx_positions_level ON public.positions(level);

DROP TRIGGER IF EXISTS trg_positions_updated_at ON public.positions;
CREATE TRIGGER trg_positions_updated_at
  BEFORE UPDATE ON public.positions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. people（人物主檔含大頭照與學經歷）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  alias TEXT,
  party TEXT NOT NULL DEFAULT '無黨籍',
  gender TEXT,
  photo_url TEXT NOT NULL DEFAULT '',
  education JSONB NOT NULL DEFAULT '[]'::jsonb,
  experience JSONB NOT NULL DEFAULT '[]'::jsonb,
  bio_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_people_name ON public.people(name);
CREATE INDEX IF NOT EXISTS idx_people_party ON public.people(party);

DROP TRIGGER IF EXISTS trg_people_updated_at ON public.people;
CREATE TRIGGER trg_people_updated_at
  BEFORE UPDATE ON public.people
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. terms（任期與官方來源網址表）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.terms (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES public.positions(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
  term_label TEXT,
  start_date DATE,
  end_date DATE,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT '現任',
  official_source_url TEXT NOT NULL DEFAULT '',
  data_source TEXT NOT NULL DEFAULT 'official_api',
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_terms_position_id ON public.terms(position_id);
CREATE INDEX IF NOT EXISTS idx_terms_person_id ON public.terms(person_id);
CREATE INDEX IF NOT EXISTS idx_terms_is_current ON public.terms(is_current);

DROP TRIGGER IF EXISTS trg_terms_updated_at ON public.terms;
CREATE TRIGGER trg_terms_updated_at
  BEFORE UPDATE ON public.terms
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. 前端組織圖整合視圖（gov_org_chart_nodes）
-- ============================================================================
CREATE OR REPLACE VIEW public.gov_org_chart_nodes AS
SELECT
  p.id AS id,
  COALESCE(p.parent_position_id, '') AS parent_id,
  a.id AS agency_id,
  a.gov_code AS agency_code,
  a.name AS agency_name,
  COALESCE(a.short_name, a.name) AS short_name,
  a.category AS category,
  p.level AS level,
  p.rank_tier AS rank_tier,
  p.title AS title,
  p.constituency AS constituency,
  p.committee AS committee,
  p.sort_order AS sort_order,
  pe.id AS person_id,
  pe.name AS leader_name,
  pe.party AS party,
  pe.photo_url AS photo_url,
  pe.education AS education,
  pe.experience AS experience,
  pe.bio_note AS note,
  t.term_label AS term_label,
  t.status AS status,
  COALESCE(NULLIF(t.official_source_url, ''), a.official_url, '') AS official_source_url,
  t.data_source AS data_source,
  t.synced_at AS synced_at
FROM public.positions p
JOIN public.agencies a ON a.id = p.agency_id
JOIN public.terms t ON t.position_id = p.id AND t.is_current = TRUE
JOIN public.people pe ON pe.id = t.person_id
WHERE a.is_active = TRUE
ORDER BY p.level ASC, p.sort_order ASC, p.id ASC;

-- ============================================================================
-- 6. Row Level Security (RLS) 公開讀取與寫入權限設定
-- ============================================================================
ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terms ENABLE ROW LEVEL SECURITY;

-- agencies policies
DROP POLICY IF EXISTS "Public read agencies" ON public.agencies;
CREATE POLICY "Public read agencies"
  ON public.agencies FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Public insert agencies" ON public.agencies;
CREATE POLICY "Public insert agencies"
  ON public.agencies FOR INSERT
  TO anon, authenticated
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public update agencies" ON public.agencies;
CREATE POLICY "Public update agencies"
  ON public.agencies FOR UPDATE
  TO anon, authenticated
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public delete agencies" ON public.agencies;
CREATE POLICY "Public delete agencies"
  ON public.agencies FOR DELETE
  TO anon, authenticated
  USING (TRUE);

-- positions policies
DROP POLICY IF EXISTS "Public read positions" ON public.positions;
CREATE POLICY "Public read positions"
  ON public.positions FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Public insert positions" ON public.positions;
CREATE POLICY "Public insert positions"
  ON public.positions FOR INSERT
  TO anon, authenticated
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public update positions" ON public.positions;
CREATE POLICY "Public update positions"
  ON public.positions FOR UPDATE
  TO anon, authenticated
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public delete positions" ON public.positions;
CREATE POLICY "Public delete positions"
  ON public.positions FOR DELETE
  TO anon, authenticated
  USING (TRUE);

-- people policies
DROP POLICY IF EXISTS "Public read people" ON public.people;
CREATE POLICY "Public read people"
  ON public.people FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Public insert people" ON public.people;
CREATE POLICY "Public insert people"
  ON public.people FOR INSERT
  TO anon, authenticated
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public update people" ON public.people;
CREATE POLICY "Public update people"
  ON public.people FOR UPDATE
  TO anon, authenticated
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public delete people" ON public.people;
CREATE POLICY "Public delete people"
  ON public.people FOR DELETE
  TO anon, authenticated
  USING (TRUE);

-- terms policies
DROP POLICY IF EXISTS "Public read terms" ON public.terms;
CREATE POLICY "Public read terms"
  ON public.terms FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Public insert terms" ON public.terms;
CREATE POLICY "Public insert terms"
  ON public.terms FOR INSERT
  TO anon, authenticated
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public update terms" ON public.terms;
CREATE POLICY "Public update terms"
  ON public.terms FOR UPDATE
  TO anon, authenticated
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Public delete terms" ON public.terms;
CREATE POLICY "Public delete terms"
  ON public.terms FOR DELETE
  TO anon, authenticated
  USING (TRUE);

-- 開放視圖與資料表基礎權限給 anon / authenticated 角色
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agencies TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.positions TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.people TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.terms TO anon, authenticated;
GRANT SELECT ON public.gov_org_chart_nodes TO anon, authenticated;
