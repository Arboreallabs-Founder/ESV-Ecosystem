-- Website: edit the public site's events, careers and press from here.
--
-- The site's own content files (in its GitHub repo) stay the source of truth. What lives here is work
-- in progress: a draft holds one item as it will be, and what it looked like when editing started, so
-- a change made on the site in the meantime is noticed instead of overwritten. Publishing commits to
-- the repo, then records what changed so it can be undone.

-- This app holds more than one organisation, and there is one website.
ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS has_website BOOLEAN NOT NULL DEFAULT false;
UPDATE public.organizations SET has_website = true WHERE slug = 'esv';

-- HR prepares events and careers; press, and publishing anything, is for founders and admins.
CREATE OR REPLACE FUNCTION public.can_edit_website(p_org UUID, p_collection TEXT) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_org = public.get_user_org_id()
     AND EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = p_org AND o.has_website)
     AND (public.get_user_role() IN ('founder', 'admin')
          OR (public.get_user_role() = 'hr' AND p_collection IN ('upcoming', 'past', 'opening', 'story')))
$$;
CREATE OR REPLACE FUNCTION public.can_publish_website(p_org UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.get_user_role() IN ('founder', 'admin') AND public.can_edit_website(p_org, 'press')
$$;
REVOKE EXECUTE ON FUNCTION public.can_edit_website(UUID, TEXT), public.can_publish_website(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_website(UUID, TEXT), public.can_publish_website(UUID) TO authenticated;

CREATE TABLE public.website_drafts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  collection  TEXT NOT NULL CHECK (collection IN ('upcoming', 'past', 'opening', 'story', 'press')),
  item_id     TEXT NOT NULL CHECK (item_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  action      TEXT NOT NULL DEFAULT 'save' CHECK (action IN ('save', 'delete')),
  -- JSON, not JSONB: JSONB reorders keys, which would shuffle the site's files on every publish.
  data        JSON,
  base        JSON,          -- the item on the site when editing started; NULL for a new one
  created_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, collection, item_id),
  CONSTRAINT website_drafts_has_data CHECK (action = 'delete' OR data IS NOT NULL),
  CONSTRAINT website_drafts_delete_has_base CHECK (action = 'save' OR base IS NOT NULL)
);

CREATE TABLE public.website_publishes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  commit_sha   TEXT NOT NULL,
  summary      TEXT NOT NULL,
  changes      JSON NOT NULL,   -- [{collection, id, title, before, after, index}]
  undo_of      UUID REFERENCES public.website_publishes(id) ON DELETE SET NULL,
  undone_at    TIMESTAMPTZ,
  published_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_website_publishes_org ON public.website_publishes(org_id, published_at DESC);

ALTER TABLE public.website_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_publishes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_drafts, public.website_publishes FROM anon;

CREATE POLICY "Website editors manage drafts" ON public.website_drafts
  FOR ALL TO authenticated
  USING (public.can_edit_website(org_id, collection))
  WITH CHECK (public.can_edit_website(org_id, collection) AND updated_by = auth.uid());

CREATE POLICY "Website editors read publishes" ON public.website_publishes
  FOR SELECT TO authenticated USING (public.can_edit_website(org_id, 'upcoming'));
CREATE POLICY "Publishers record publishes" ON public.website_publishes
  FOR INSERT TO authenticated WITH CHECK (public.can_publish_website(org_id) AND published_by = auth.uid());
CREATE POLICY "Publishers mark publishes undone" ON public.website_publishes
  FOR UPDATE TO authenticated
  USING (public.can_publish_website(org_id)) WITH CHECK (public.can_publish_website(org_id));
-- What was published, by whom, cannot be rewritten: only undone_at can change.
REVOKE UPDATE, DELETE ON public.website_publishes FROM authenticated;
GRANT UPDATE (undone_at) ON public.website_publishes TO authenticated;

-- Photos for drafts. Private: nothing here is public until it is published to the site.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('website-media', 'website-media', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Paths are {org_id}/{uuid}.{ext}. Compared as text, so an odd path is refused rather than an error.
CREATE POLICY "Website editors read media" ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'website-media' AND (storage.foldername(name))[1] = public.get_user_org_id()::text
    AND public.can_edit_website(public.get_user_org_id(), 'upcoming')
  );
CREATE POLICY "Website editors add media" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'website-media' AND (storage.foldername(name))[1] = public.get_user_org_id()::text
    AND public.can_edit_website(public.get_user_org_id(), 'upcoming')
  );
CREATE POLICY "Website editors remove media" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'website-media' AND (storage.foldername(name))[1] = public.get_user_org_id()::text
    AND public.can_edit_website(public.get_user_org_id(), 'upcoming')
  );
