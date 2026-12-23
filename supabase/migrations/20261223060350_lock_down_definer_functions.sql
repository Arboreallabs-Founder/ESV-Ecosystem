-- SECURITY DEFINER functions run as their owner and skip RLS, and Supabase grants EXECUTE on every
-- new function to `anon`, whose key ships in the browser. Two gaps followed from that:
--
--   1. withdraw_partner_attribution, apply_partner_attribution, seed_angel_reachout,
--      sync_fundraise_from_investor_list and next_document_human_id never checked who was calling.
--      The server actions do, but the functions are reachable directly through the REST API, so
--      anyone holding a claim's id could strip a partner's credit without signing in.
--   2. Functions only signed-in people use were callable anonymously.
--
-- Each now checks the caller, matching its server action, and anonymous access stays only where a
-- public page needs it: /apply, /f, /fr, /il, /pr and /verify.

-- ─── 1. Check the caller ─────────────────────────────────────────────────────
-- auth.uid() is null only for the service role and the SQL editor once anon is revoked below.

CREATE OR REPLACE FUNCTION public.assert_caller(p_allowed BOOLEAN, p_org_id UUID)
RETURNS VOID LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN RETURN; END IF;
  IF NOT coalesce(p_allowed, false) OR p_org_id IS DISTINCT FROM public.get_user_org_id() THEN
    RAISE EXCEPTION 'You do not have access to do that.' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.assert_caller(BOOLEAN, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_caller(BOOLEAN, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.apply_partner_attribution(p_claim_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.partner_attribution_claims%ROWTYPE;
  v_root UUID;
BEGIN
  SELECT * INTO c FROM public.partner_attribution_claims WHERE id = p_claim_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'No such claim.'; END IF;
  PERFORM public.assert_caller(public.sgp_can_approve(), c.org_id);
  IF c.status <> 'approved' THEN
    RAISE EXCEPTION 'That claim has not been approved.';
  END IF;
  IF c.founder_by IS NULL THEN
    RAISE EXCEPTION 'A claim needs a founder signature before it can be applied.';
  END IF;
  IF c.coordinator_at IS NULL THEN
    RAISE EXCEPTION 'A claim needs a coordinator signature before it can be applied.';
  END IF;
  IF c.coordinator_by IS NOT NULL AND c.coordinator_by = c.founder_by THEN
    RAISE EXCEPTION 'The founder signature must come from someone other than the coordinator who approved it.';
  END IF;

  PERFORM set_config('app.applying_attribution', 'on', true);

  IF c.company_id IS NOT NULL THEN
    UPDATE public.companies SET referred_by_partner_id = c.partner_id WHERE id = c.company_id;

  ELSIF c.referrer_investor_id IS NOT NULL THEN
    -- Re-checked at the moment of writing, not trusted from when the claim was filed. The referrer
    -- may have been re-rooted, or detached entirely, between the two signatures — and this write is
    -- what starts the money moving.
    v_root := public.investor_root_partner(c.referrer_investor_id);
    IF v_root IS NULL THEN
      RAISE EXCEPTION 'The introducing investor no longer rolls up to any partner, so there is nobody to credit. Re-file the claim once their own chain is settled.';
    END IF;
    IF v_root IS DISTINCT FROM c.partner_id THEN
      RAISE EXCEPTION 'The introducing investor now roots to a different partner than this claim was approved for. Reject it and file it again against the current chain.';
    END IF;

    -- Placed under the referrer, NOT tagged with the partner. The root is what the chain resolves
    -- to; writing both would be the one state investors_one_referrer forbids, and the two could
    -- later disagree.
    UPDATE public.investors
       SET referred_by_investor_id = c.referrer_investor_id,
           referred_by_partner_id  = NULL
     WHERE id = c.investor_id;

  ELSE
    UPDATE public.investors
       SET referred_by_partner_id  = c.partner_id,
           referred_by_investor_id = NULL
     WHERE id = c.investor_id;
  END IF;

  PERFORM set_config('app.applying_attribution', 'off', true);
END $$;

CREATE OR REPLACE FUNCTION public.withdraw_partner_attribution(p_claim_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.partner_attribution_claims%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.partner_attribution_claims WHERE id = p_claim_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'No such claim.'; END IF;
  PERFORM public.assert_caller(public.sgp_can_approve(), c.org_id);
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Withdrawing credit needs a reason.';
  END IF;

  PERFORM set_config('app.applying_attribution', 'on', true);

  IF c.company_id IS NOT NULL THEN
    UPDATE public.companies SET referred_by_partner_id = NULL
     WHERE id = c.company_id AND referred_by_partner_id = c.partner_id;
  ELSIF c.referrer_investor_id IS NOT NULL THEN
    UPDATE public.investors SET referred_by_investor_id = NULL
     WHERE id = c.investor_id AND referred_by_investor_id = c.referrer_investor_id;
  ELSE
    UPDATE public.investors SET referred_by_partner_id = NULL
     WHERE id = c.investor_id AND referred_by_partner_id = c.partner_id;
  END IF;

  PERFORM set_config('app.applying_attribution', 'off', true);

  UPDATE public.partner_attribution_claims
     SET status = 'rejected', rejected_note = p_reason
   WHERE id = p_claim_id;
END $$;

CREATE OR REPLACE FUNCTION public.seed_angel_reachout(p_list_id UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org UUID;
  v_added INT;
BEGIN
  SELECT org_id INTO v_org FROM public.angel_reachout_lists WHERE id = p_list_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'That reachout list no longer exists.'; END IF;
  PERFORM public.assert_caller(public.get_user_role() IN ('founder', 'admin', 'associate'), v_org);

  WITH inserted AS (
    INSERT INTO public.angel_reachout_members (org_id, list_id, investor_id)
    SELECT v_org, p_list_id, i.id
      FROM public.investors i
     WHERE i.org_id = v_org
       AND i.service_type = 'angel_investor'
    ON CONFLICT (list_id, investor_id) DO NOTHING
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_added FROM inserted;
  RETURN v_added;
END $$;

CREATE OR REPLACE FUNCTION public.sync_fundraise_from_investor_list(p_list_id UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_deal UUID;
  v_org UUID;
  v_fund_list UUID;
  v_added INT;
BEGIN
  SELECT active_deal_id, org_id INTO v_deal, v_org
    FROM public.investor_lists WHERE id = p_list_id;
  IF v_deal IS NULL THEN
    RAISE EXCEPTION 'That investor list no longer exists.';
  END IF;
  PERFORM public.assert_caller(public.get_user_role() IN ('founder', 'admin', 'associate'), v_org);

  SELECT id INTO v_fund_list FROM public.fundraise_lists WHERE active_deal_id = v_deal;
  IF v_fund_list IS NULL THEN
    INSERT INTO public.fundraise_lists (org_id, active_deal_id, created_by)
    VALUES (v_org, v_deal, auth.uid())
    RETURNING id INTO v_fund_list;
  END IF;

  WITH inserted AS (
    INSERT INTO public.fundraise_entries (org_id, list_id, investor_id, sort_order)
    SELECT v_org, v_fund_list, i.investor_id, i.sort_order
      FROM public.investor_list_items i
     WHERE i.list_id = p_list_id
       AND i.approved
    ON CONFLICT (list_id, investor_id) DO NOTHING
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_added FROM inserted;

  RETURN v_added;
END $$;

CREATE OR REPLACE FUNCTION public.next_document_human_id(p_org_id UUID, p_code TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_segment TEXT;
  v_year    TEXT := to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY');
  v_next    INTEGER;
BEGIN
  PERFORM public.assert_caller(public.get_user_role() IN ('founder', 'admin', 'hr'), p_org_id);
  SELECT id_segment INTO v_segment FROM public.document_types WHERE code = p_code;
  IF v_segment IS NULL THEN
    RAISE EXCEPTION 'Unknown document type: %', p_code;
  END IF;

  -- Serialise allocation for this org+type. Released at transaction end.
  PERFORM pg_advisory_xact_lock(hashtext(p_org_id::text || p_code));

  SELECT COALESCE(MAX(split_part(human_id, '/', 4)::INTEGER), 0) + 1
    INTO v_next
    FROM public.issued_documents
   WHERE org_id = p_org_id
     AND document_code = p_code
     AND split_part(human_id, '/', 2) = v_year;

  RETURN 'ESV/' || v_year || '/' || v_segment || '/' || lpad(v_next::TEXT, 4, '0');
END $$;

-- ─── 2. No anonymous access unless a public page needs it ────────────────────
-- Keeps every trigger function out too: they fire without EXECUTE. handle_new_user is left alone
-- (it runs at sign-up, and a trigger function cannot be called through the API anyway).
-- get_user_role, get_user_org_id and is_super_admin stay: RLS policies evaluate them for anonymous
-- callers, and they return nothing without a session.
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.prosecdef
       AND has_function_privilege('anon', p.oid, 'EXECUTE')
       AND p.proname NOT IN (
         'get_user_role', 'get_user_org_id', 'is_super_admin', 'handle_new_user',
         -- /apply and /f
         'resolve_general_founder_link', 'resolve_referral_slug', 'get_public_form',
         'get_form_for_submission', 'get_form_link_status', 'submit_form_entry',
         -- /fr
         'get_fundraise_public', 'mark_fundraise_viewed', 'add_fundraise_founder_comment',
         -- /il
         'get_investor_list_public', 'get_investor_list_names', 'mark_investor_list_viewed',
         'submit_investor_list_response',
         -- /pr and /verify
         'get_project_public', 'verify_document')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.sig);
  END LOOP;
END $$;

-- ─── 3. Pin the search path ──────────────────────────────────────────────────
ALTER FUNCTION public.handle_new_user()                                  SET search_path = public;
ALTER FUNCTION public.set_updated_at()                                   SET search_path = public;
ALTER FUNCTION public.desk_set_updated_at()                              SET search_path = public;
ALTER FUNCTION public.investor_lists_check()                             SET search_path = public;
ALTER FUNCTION public.investor_list_items_check()                        SET search_path = public;
ALTER FUNCTION public.associate_form_pipeline_check()                    SET search_path = public;
ALTER FUNCTION public.partner_form_pipeline_check()                      SET search_path = public;
ALTER FUNCTION public.parse_inr_amount(TEXT)                             SET search_path = public;
ALTER FUNCTION public.is_fundraise_ghosted(TEXT, TIMESTAMPTZ)            SET search_path = public;
ALTER FUNCTION public.project_service_label(TEXT, TEXT)                  SET search_path = public;
