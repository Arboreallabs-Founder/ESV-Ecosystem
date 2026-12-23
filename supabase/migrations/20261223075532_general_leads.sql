-- General leads: a partner types what they have into one box, and we decide what it becomes.
--
-- A lead is a ticket, not a record. It stays here as what was said and what happened to it; the
-- company, investor referral, project or task it turns into lives where those already live.

-- An associate who coordinates cannot read franchise_partners, which also holds fee terms. These give
-- a coordinator the names, and the policies below a yes or no, without opening the table.
CREATE OR REPLACE FUNCTION public.sgp_partner_names() RETURNS TABLE (id UUID, name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.name FROM public.franchise_partners p
   WHERE p.org_id = public.get_user_org_id() AND public.sgp_can_coordinate()
   ORDER BY p.name
$$;
CREATE OR REPLACE FUNCTION public.partner_in_my_org(p_partner UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.franchise_partners p WHERE p.id = p_partner AND p.org_id = public.get_user_org_id())
$$;
REVOKE EXECUTE ON FUNCTION public.sgp_partner_names(), public.partner_in_my_org(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sgp_partner_names(), public.partner_in_my_org(UUID) TO authenticated;

CREATE TABLE public.general_leads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  partner_id      UUID NOT NULL REFERENCES public.franchise_partners(id) ON DELETE CASCADE,
  raised_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  body            TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'converted', 'closed')),
  converted_to    TEXT CHECK (converted_to IN ('company', 'investor', 'project', 'task')),
  converted_name  TEXT,
  converted_link  TEXT,
  -- What we told the partner when we closed it without taking it forward.
  reply           TEXT,
  handled_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  handled_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT general_leads_converted_has_kind CHECK ((status = 'converted') = (converted_to IS NOT NULL)),
  CONSTRAINT general_leads_closed_has_reply CHECK (status <> 'closed' OR btrim(coalesce(reply, '')) <> '')
);

CREATE INDEX idx_general_leads_org_status ON public.general_leads(org_id, status, created_at DESC);
CREATE INDEX idx_general_leads_partner ON public.general_leads(partner_id, created_at DESC);

ALTER TABLE public.general_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.general_leads FROM anon;

CREATE POLICY "Partners read own general leads" ON public.general_leads
  FOR SELECT TO authenticated USING (
    public.get_user_role() = 'franchise_partner'
    AND partner_id = (SELECT u.franchise_partner_id FROM public.users u WHERE u.id = auth.uid())
  );

CREATE POLICY "Partners raise general leads" ON public.general_leads
  FOR INSERT TO authenticated WITH CHECK (
    public.get_user_role() = 'franchise_partner'
    AND org_id = public.get_user_org_id()
    AND raised_by = auth.uid()
    AND partner_id = (SELECT u.franchise_partner_id FROM public.users u WHERE u.id = auth.uid())
    AND status = 'open' AND reply IS NULL AND handled_by IS NULL AND handled_at IS NULL
    AND converted_name IS NULL AND converted_link IS NULL
  );

CREATE POLICY "Coordinators read general leads" ON public.general_leads
  FOR SELECT TO authenticated USING (
    org_id = public.get_user_org_id() AND public.sgp_can_coordinate()
  );

-- On a partner's behalf, for a lead that came by phone or WhatsApp.
CREATE POLICY "Coordinators raise general leads" ON public.general_leads
  FOR INSERT TO authenticated WITH CHECK (
    org_id = public.get_user_org_id() AND public.sgp_can_coordinate()
    AND raised_by = auth.uid() AND status = 'open'
    AND public.partner_in_my_org(partner_id)
  );

CREATE POLICY "Coordinators handle general leads" ON public.general_leads
  FOR UPDATE TO authenticated
  USING (org_id = public.get_user_org_id() AND public.sgp_can_coordinate())
  WITH CHECK (org_id = public.get_user_org_id() AND public.sgp_can_coordinate());

-- Converting a lead to an investor files the referral the partner would have filed, so it goes
-- through the same check against funds we already hold.
CREATE POLICY "Coordinators file investor referrals for partners" ON public.partner_investor_referrals
  FOR INSERT TO authenticated WITH CHECK (
    org_id = public.get_user_org_id() AND public.sgp_can_coordinate()
    AND submitted_by = auth.uid() AND status = 'pending' AND investor_id IS NULL
    AND public.partner_in_my_org(partner_id)
  );

-- What was said, and by whom, cannot be rewritten afterwards.
CREATE OR REPLACE FUNCTION public.guard_general_lead() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.org_id, NEW.partner_id, NEW.body, NEW.created_at)
     IS DISTINCT FROM (OLD.org_id, OLD.partner_id, OLD.body, OLD.created_at) THEN
    RAISE EXCEPTION 'A lead cannot be edited once it is raised.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER general_leads_guard BEFORE UPDATE ON public.general_leads
  FOR EACH ROW EXECUTE FUNCTION public.guard_general_lead();

-- Partners cannot write notifications, so the database tells the coordinators (founders and admins
-- if nobody holds the flag).
CREATE OR REPLACE FUNCTION public.notify_general_lead() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_partner TEXT;
BEGIN
  SELECT name INTO v_partner FROM public.franchise_partners WHERE id = NEW.partner_id;
  INSERT INTO public.notifications (org_id, user_id, actor_id, kind, title, body, link)
  SELECT NEW.org_id, u.id, NEW.raised_by, 'form_submitted',
         'New lead from ' || coalesce(v_partner, 'a partner'), left(NEW.body, 140), '/general-leads'
    FROM public.users u
   WHERE u.org_id = NEW.org_id AND u.id IS DISTINCT FROM NEW.raised_by
     AND CASE WHEN EXISTS (SELECT 1 FROM public.users c WHERE c.org_id = NEW.org_id AND c.is_sgp_coordinator)
              THEN u.is_sgp_coordinator ELSE u.role IN ('founder', 'admin') END;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.notify_general_lead() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER general_leads_notify AFTER INSERT ON public.general_leads
  FOR EACH ROW EXECUTE FUNCTION public.notify_general_lead();
