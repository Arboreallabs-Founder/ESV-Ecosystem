-- A partner's fee as an agreed amount, and TDS on a ledger line.
--
-- Robin's reconciliation (9 Dec 2026) is the case that needs both. His fees are not a clean share of
-- ESV's fee on each deal:
--   FWDA      3% of a 1.35 Cr transaction base + 1% of a 75 L success base  = 4,80,000
--   Electriq  40% of ESV's 11% on the 28 L his investors put in            = 1,23,200
--   Kyoora    no basis given; the invoiced amount is what is due            =     9,723
-- None of those is a split percentage of the deal's fee rows, and Kyoora has no formula at all. So a
-- share can now carry the amount itself, with the basis written beside it so the number can still be
-- checked.
--
-- And ESV deducts 10% TDS from what it pays him. A payout of 2,25,000 + 40,500 GST leaves the bank
-- as 2,43,000, not 2,65,500. Without the TDS figure the ledger matches neither the invoice nor the
-- bank statement.
--
-- ─── The agreed amount replaces the computed share ────────────────────────────────────────────
-- When agreed_amount is set it IS the share; split percentages are ignored for that deal. Excluding
-- the deal still zeroes it. A deal with an agreed amount appears on the partner's page even if they
-- neither sourced it nor referred an investor onto it, because someone has said what they are owed.
--
-- ─── TDS, like GST, does not move a balance ──────────────────────────────────────────────────
-- amount stays the base that settles earnings. TDS is withheld from the cash and paid to the
-- government on the partner's behalf, so the partner is still settled for the full base.
-- Cash out of the bank = amount + gst_amount - tds_amount.

ALTER TABLE public.active_deal_partner_shares
  ADD COLUMN IF NOT EXISTS agreed_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS agreed_basis  TEXT;

DO $$ BEGIN
  ALTER TABLE public.active_deal_partner_shares
    ADD CONSTRAINT adps_agreed_amount_nonneg CHECK (agreed_amount IS NULL OR agreed_amount >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMENT ON COLUMN public.active_deal_partner_shares.agreed_amount IS
  'The partner''s fee on this deal as a fixed amount (before GST). When set it replaces the split-based share. NULL uses the splits.';
COMMENT ON COLUMN public.active_deal_partner_shares.agreed_basis IS
  'How agreed_amount was arrived at, e.g. "3% of 1.35 Cr TRX + 1% of 75 L success".';

ALTER TABLE public.partner_ledger_entries
  ADD COLUMN IF NOT EXISTS tds_amount NUMERIC;

DO $$ BEGIN
  ALTER TABLE public.partner_ledger_entries
    ADD CONSTRAINT partner_ledger_tds_nonneg CHECK (tds_amount IS NULL OR tds_amount >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMENT ON COLUMN public.partner_ledger_entries.tds_amount IS
  'Tax deducted at source from the cash, as the payment states it. Never part of a balance. Cash moved = amount + gst_amount - tds_amount.';

-- ─── Earnings: the agreed amount wins ────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.get_partner_earnings(uuid);

CREATE FUNCTION public.get_partner_earnings(p_partner_id uuid)
RETURNS TABLE (
  active_deal_id             uuid,
  deal_title                 text,
  accepted_at                timestamptz,
  org_total_earning          numeric,
  referred_earning           numeric,
  base_type                  text,
  split_pct                  numeric,
  share_amount               numeric,
  is_sourced                 boolean,
  transaction_base           numeric,
  success_base               numeric,
  carry_base                 numeric,
  other_base                 numeric,
  split_transaction_pct      numeric,
  split_success_pct          numeric,
  split_carry_pct            numeric,
  is_excluded                boolean,
  agreed_amount              numeric,
  agreed_basis               text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role           user_role;
  v_org            uuid;
  v_partner_org    uuid;
  v_standard       numeric;
  v_caller_partner uuid;
BEGIN
  v_role := get_user_role();
  v_org  := get_user_org_id();

  SELECT fp.org_id, fp.success_fee_split_pct INTO v_partner_org, v_standard
  FROM public.franchise_partners fp WHERE fp.id = p_partner_id;
  IF v_partner_org IS NULL THEN RAISE EXCEPTION 'Partner not found'; END IF;

  IF NOT is_super_admin() AND v_partner_org IS DISTINCT FROM v_org THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF v_role = 'franchise_partner' THEN
    SELECT u.franchise_partner_id INTO v_caller_partner FROM public.users u WHERE u.id = auth.uid();
    IF v_caller_partner IS DISTINCT FROM p_partner_id THEN RAISE EXCEPTION 'Forbidden'; END IF;
  ELSIF v_role NOT IN ('founder','admin','associate') AND NOT is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  WITH fee_earn AS (
    SELECT
      adi.active_deal_id,
      COALESCE(r.root_partner_id, i.referred_by_partner_id) AS root_partner_id,
      COALESCE(f.fee_kind, 'other') AS fee_kind,
      CASE WHEN f.is_enabled AND adi.investment_amount IS NOT NULL THEN
        COALESCE(f.rate, NULLIF(regexp_replace(COALESCE(fv.value,''), '[^0-9.]', '', 'g'), '')::numeric, 0)
          / 100.0 * adi.investment_amount
      ELSE 0 END AS earning
    FROM public.active_deal_investors adi
    JOIN public.investors i ON i.id = adi.investor_id
    LEFT JOIN public.investor_referral_roots r ON r.investor_id = i.id
    LEFT JOIN public.active_deal_investor_fees f ON f.active_deal_investor_id = adi.id
    LEFT JOIN public.active_deal_field_values fv
      ON fv.active_deal_id = adi.active_deal_id AND fv.field_id = f.source_field_id
  ),
  deal_earn AS (
    SELECT
      fe.active_deal_id,
      SUM(fe.earning)                                                              AS org_total,
      SUM(fe.earning) FILTER (WHERE fe.fee_kind = 'transaction')                   AS org_trx,
      SUM(fe.earning) FILTER (WHERE fe.fee_kind = 'success')                       AS org_succ,
      SUM(fe.earning) FILTER (WHERE fe.fee_kind = 'carry')                         AS org_carry,
      SUM(fe.earning) FILTER (WHERE fe.fee_kind = 'other')                         AS org_other,
      SUM(fe.earning) FILTER (WHERE fe.root_partner_id = p_partner_id)             AS ref_total,
      SUM(fe.earning) FILTER (WHERE fe.root_partner_id = p_partner_id AND fe.fee_kind = 'transaction') AS ref_trx,
      SUM(fe.earning) FILTER (WHERE fe.root_partner_id = p_partner_id AND fe.fee_kind = 'success')     AS ref_succ,
      SUM(fe.earning) FILTER (WHERE fe.root_partner_id = p_partner_id AND fe.fee_kind = 'carry')       AS ref_carry,
      SUM(fe.earning) FILTER (WHERE fe.root_partner_id = p_partner_id AND fe.fee_kind = 'other')       AS ref_other,
      BOOL_OR(fe.root_partner_id = p_partner_id)                                   AS has_referred
    FROM fee_earn fe
    GROUP BY fe.active_deal_id
  ),
  sourced AS (
    SELECT ad.id AS active_deal_id
    FROM public.active_deals ad
    JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.form_links fl ON fl.id = pe.form_link_id
    JOIN public.users u ON u.id = fl.created_by
    WHERE u.franchise_partner_id = p_partner_id
  ),
  shaped AS (
    SELECT
      ad.id AS deal_id,
      pe.title AS title,
      ad.created_at AS created_at,
      COALESCE(de.org_total, 0)                                   AS org_total,
      COALESCE(de.ref_total, 0)                                   AS ref_total,
      COALESCE(s.base_type, 'referred')                           AS base_type,
      COALESCE(s.split_pct, v_standard)                           AS base_split,
      (src.active_deal_id IS NOT NULL)                            AS is_sourced,
      COALESCE(s.excluded, false)                                 AS excluded,
      s.agreed_amount                                             AS agreed,
      s.agreed_basis                                              AS basis,
      CASE WHEN COALESCE(s.base_type,'referred') = 'total'
           THEN COALESCE(de.org_trx, 0)   ELSE COALESCE(de.ref_trx, 0)   END AS b_trx,
      CASE WHEN COALESCE(s.base_type,'referred') = 'total'
           THEN COALESCE(de.org_succ, 0)  ELSE COALESCE(de.ref_succ, 0)  END AS b_succ,
      CASE WHEN COALESCE(s.base_type,'referred') = 'total'
           THEN COALESCE(de.org_carry, 0) ELSE COALESCE(de.ref_carry, 0) END AS b_carry,
      CASE WHEN COALESCE(s.base_type,'referred') = 'total'
           THEN COALESCE(de.org_other, 0) ELSE COALESCE(de.ref_other, 0) END AS b_other,
      COALESCE(s.split_transaction_pct, s.split_pct, v_standard)  AS p_trx,
      COALESCE(s.split_success_pct,     s.split_pct, v_standard)  AS p_succ,
      COALESCE(s.split_carry_pct,       s.split_pct, v_standard)  AS p_carry,
      COALESCE(s.split_pct, v_standard)                           AS p_other
    FROM public.active_deals ad
    JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.pipelines p ON p.id = pe.pipeline_id
    LEFT JOIN deal_earn de ON de.active_deal_id = ad.id
    LEFT JOIN sourced src ON src.active_deal_id = ad.id
    LEFT JOIN public.active_deal_partner_shares s
      ON s.active_deal_id = ad.id AND s.partner_id = p_partner_id
    WHERE p.org_id = v_partner_org
      AND (src.active_deal_id IS NOT NULL
           OR COALESCE(de.has_referred, false)
           OR s.agreed_amount IS NOT NULL)
  )
  SELECT
    sh.deal_id,
    sh.title,
    sh.created_at,
    sh.org_total::numeric,
    sh.ref_total::numeric,
    sh.base_type,
    sh.base_split::numeric,
    CASE WHEN sh.excluded THEN 0
         WHEN sh.agreed IS NOT NULL THEN sh.agreed
         ELSE
      (  sh.p_trx   / 100.0 * sh.b_trx
       + sh.p_succ  / 100.0 * sh.b_succ
       + sh.p_carry / 100.0 * sh.b_carry
       + sh.p_other / 100.0 * sh.b_other )
    END::numeric,
    sh.is_sourced,
    sh.b_trx::numeric,
    sh.b_succ::numeric,
    sh.b_carry::numeric,
    sh.b_other::numeric,
    sh.p_trx::numeric,
    sh.p_succ::numeric,
    sh.p_carry::numeric,
    sh.excluded,
    sh.agreed::numeric,
    sh.basis
  FROM shaped sh
  ORDER BY sh.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_partner_earnings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_partner_earnings(uuid) TO authenticated;

-- ─── Ledger summary: TDS beside GST ──────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.get_partner_ledger_summary(uuid);

CREATE FUNCTION public.get_partner_ledger_summary(p_partner_id uuid)
RETURNS TABLE (
  buy_in_total        numeric,
  paid_total          numeric,
  adjusted_total      numeric,
  payout_total        numeric,
  buy_in_outstanding  numeric,
  earnings_settled    numeric,
  gst_total           numeric,
  payout_gst_total    numeric,
  payout_with_gst     numeric,
  payout_tds_total    numeric,
  payout_cash         numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role           user_role;
  v_org            uuid;
  v_partner_org    uuid;
  v_caller_partner uuid;
BEGIN
  v_role := get_user_role();
  v_org  := get_user_org_id();

  SELECT fp.org_id INTO v_partner_org
  FROM public.franchise_partners fp WHERE fp.id = p_partner_id;
  IF v_partner_org IS NULL THEN RAISE EXCEPTION 'Partner not found'; END IF;

  IF NOT is_super_admin() AND v_partner_org IS DISTINCT FROM v_org THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF v_role = 'franchise_partner' THEN
    SELECT u.franchise_partner_id INTO v_caller_partner FROM public.users u WHERE u.id = auth.uid();
    IF v_caller_partner IS DISTINCT FROM p_partner_id THEN RAISE EXCEPTION 'Forbidden'; END IF;
  ELSIF v_role NOT IN ('founder','admin','associate') AND NOT is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  WITH t AS (
    SELECT
      COALESCE(SUM(amount) FILTER (WHERE entry_type = 'buy_in'), 0)      AS buy_in,
      COALESCE(SUM(amount) FILTER (WHERE entry_type = 'payment'), 0)     AS paid,
      COALESCE(SUM(amount) FILTER (WHERE entry_type = 'adjustment'), 0)  AS adjusted,
      COALESCE(SUM(amount) FILTER (WHERE entry_type = 'payout'), 0)      AS payout,
      COALESCE(SUM(gst_amount), 0)                                       AS gst_all,
      COALESCE(SUM(gst_amount) FILTER (WHERE entry_type = 'payout'), 0)  AS gst_payout,
      COALESCE(SUM(tds_amount) FILTER (WHERE entry_type = 'payout'), 0)  AS tds_payout
    FROM public.partner_ledger_entries
    WHERE partner_id = p_partner_id
  )
  SELECT
    t.buy_in, t.paid, t.adjusted, t.payout,
    (t.buy_in - t.paid - t.adjusted),
    (t.payout + t.adjusted),
    t.gst_all,
    t.gst_payout,
    (t.payout + t.gst_payout),
    t.tds_payout,
    -- What actually left the bank: base plus GST, less the TDS withheld.
    (t.payout + t.gst_payout - t.tds_payout)
  FROM t;
END;
$$;

REVOKE ALL ON FUNCTION public.get_partner_ledger_summary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_partner_ledger_summary(uuid) TO authenticated;
