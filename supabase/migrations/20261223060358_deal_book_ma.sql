-- deal_book_ma was created directly in the live database and existed in no migration, so a database
-- rebuilt from this repo lacked it. This records it exactly as it stands; on the live database it
-- changes nothing. Nothing in the app reads it yet: it looks like an M&A section for the Deal Book.

CREATE TABLE IF NOT EXISTS public.deal_book_ma (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  named_path  TEXT,
  noname_path TEXT,
  position    INT NOT NULL DEFAULT 0,
  updated_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deal_book_ma_order ON public.deal_book_ma(org_id, position);

ALTER TABLE public.deal_book_ma ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Internal read deal_book_ma" ON public.deal_book_ma;
CREATE POLICY "Internal read deal_book_ma" ON public.deal_book_ma FOR SELECT TO authenticated
  USING (org_id = public.get_user_org_id()
         AND public.get_user_role() IN ('founder', 'admin', 'associate', 'general', 'hr'));

DROP POLICY IF EXISTS "Leads manage deal_book_ma" ON public.deal_book_ma;
CREATE POLICY "Leads manage deal_book_ma" ON public.deal_book_ma FOR ALL TO authenticated
  USING (org_id = public.get_user_org_id() AND public.get_user_role() IN ('founder', 'admin'))
  WITH CHECK (org_id = public.get_user_org_id() AND public.get_user_role() IN ('founder', 'admin'));
