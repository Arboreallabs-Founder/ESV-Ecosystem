-- =========================================================================
-- Robin (Kautilya Consultancy / Iraka India): fee share and ledger, replaced
-- Source: 'Robin Fee Reconciliation (1).xlsx', terms as confirmed 9 Dec 2026.
--
-- Run AFTER supabase/migrations/20261209000000_partner_agreed_fee_and_tds.sql.
-- Run once, in the Supabase SQL editor. Re-runnable: it clears Robin's ledger and
-- deal shares first and writes them again from the workbook.
--
-- What it does
--   1. Deletes every line on Robin's ledger.
--   2. Deletes every deal-share row for Robin (splits, exclusions).
--   3. Sets an agreed fee on the three engagements in the workbook:
--        FWDA      4,80,000  3% of 1.35 Cr TRX + 1% of 75 L success
--        Electriq  1,23,200  40% of ESV's 11% on 28 L raised
--        Kyoora        9,723  no basis provided; invoiced amount taken as due
--   4. Excludes every OTHER deal he would otherwise appear on (through a referred
--      investor or a link), so his total is the workbook's 6,12,923. Each can be
--      put back with "Include" on /admin/partners/<id>.
--   5. Writes the ledger: six invoices paid (fee + GST − TDS), the 10,00,000 SGP
--      fee as his buy-in, and the 63,200 Electriq set-off against it.
--
-- Result on his page
--   Earned 6,12,923 · settled 5,49,723 paid + 63,200 adjusted = 6,12,923 · owed 0
--   Buy-in 10,00,000 − 63,200 adjusted = 9,36,800 outstanding
--   Cash paid out 5,49,723 + 98,950.14 GST − 54,972.30 TDS = 5,93,700.84
--   (bank shows 5,93,700; the 0.84 is Kyoora's rounding, noted on that line)
--
-- Stops with an error, changing nothing, if a deal name matches no deal or more
-- than one. Edit the patterns below if so.
-- =========================================================================
DO $$
DECLARE
  v_org      UUID := '00000000-0000-0000-0000-000000000001';
  v_robin    UUID := 'c7487bcc-fccf-4954-8b1b-04649e3195e9';
  v_user     UUID;
  v_fwda     UUID;
  v_electriq UUID;
  v_kyoora   UUID;
  v_n        INT;
  v_names    TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.franchise_partners WHERE id = v_robin AND org_id = v_org) THEN
    RAISE EXCEPTION 'Robin''s partner record (%) was not found.', v_robin;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'partner_ledger_entries'
                   AND column_name = 'tds_amount') THEN
    RAISE EXCEPTION 'Run migration 20261209000000_partner_agreed_fee_and_tds.sql first.';
  END IF;

  SELECT id INTO v_user FROM public.users
   WHERE org_id = v_org AND role IN ('founder','admin') ORDER BY created_at LIMIT 1;

  -- ── Find the three deals ──
  SELECT COUNT(*), string_agg(pe.title, ' | ') INTO v_n, v_names
    FROM public.active_deals ad JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.pipelines p ON p.id = pe.pipeline_id
   WHERE p.org_id = v_org AND pe.title ILIKE 'FWDA%';
  IF v_n <> 1 THEN RAISE EXCEPTION 'FWDA: expected one deal, found %: %', v_n, v_names; END IF;
  SELECT ad.id INTO v_fwda
    FROM public.active_deals ad JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.pipelines p ON p.id = pe.pipeline_id
   WHERE p.org_id = v_org AND pe.title ILIKE 'FWDA%';

  SELECT COUNT(*), string_agg(pe.title, ' | ') INTO v_n, v_names
    FROM public.active_deals ad JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.pipelines p ON p.id = pe.pipeline_id
   WHERE p.org_id = v_org AND pe.title ILIKE '%electriq%';
  IF v_n <> 1 THEN RAISE EXCEPTION 'Electriq: expected one deal, found %: %', v_n, v_names; END IF;
  SELECT ad.id INTO v_electriq
    FROM public.active_deals ad JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.pipelines p ON p.id = pe.pipeline_id
   WHERE p.org_id = v_org AND pe.title ILIKE '%electriq%';

  SELECT COUNT(*), string_agg(pe.title, ' | ') INTO v_n, v_names
    FROM public.active_deals ad JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.pipelines p ON p.id = pe.pipeline_id
   WHERE p.org_id = v_org AND pe.title ILIKE '%kyoora%';
  IF v_n <> 1 THEN RAISE EXCEPTION 'Kyoora: expected one deal, found %: %', v_n, v_names; END IF;
  SELECT ad.id INTO v_kyoora
    FROM public.active_deals ad JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
    JOIN public.pipelines p ON p.id = pe.pipeline_id
   WHERE p.org_id = v_org AND pe.title ILIKE '%kyoora%';

  -- ── 1–2. Clear what is there ──
  DELETE FROM public.partner_ledger_entries WHERE partner_id = v_robin;
  DELETE FROM public.active_deal_partner_shares WHERE partner_id = v_robin;

  -- ── 3. Agreed fees ──
  INSERT INTO public.active_deal_partner_shares
         (active_deal_id, partner_id, org_id, base_type, agreed_amount, agreed_basis)
  VALUES
    (v_fwda,     v_robin, v_org, 'referred', 480000, '3% of ₹1.35 Cr TRX + 1% of ₹75 L success (Sivabalan & investors)'),
    (v_electriq, v_robin, v_org, 'referred', 123200, '40% of ESV''s 11% on ₹28 L raised (5 investors, ₹3,08,000 ESV fee)'),
    (v_kyoora,   v_robin, v_org, 'referred',   9723, 'No basis provided; invoiced amount taken as due (AM2026-27/001)');

  -- ── 4. Exclude every other deal he would appear on ──
  INSERT INTO public.active_deal_partner_shares
         (active_deal_id, partner_id, org_id, base_type, excluded)
  SELECT DISTINCT d.deal_id, v_robin, v_org, 'referred', true
  FROM (
    SELECT adi.active_deal_id AS deal_id
      FROM public.active_deal_investors adi
      JOIN public.investors i ON i.id = adi.investor_id
      LEFT JOIN public.investor_referral_roots r ON r.investor_id = i.id
     WHERE COALESCE(r.root_partner_id, i.referred_by_partner_id) = v_robin
    UNION
    SELECT ad.id
      FROM public.active_deals ad
      JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
      JOIN public.form_links fl ON fl.id = pe.form_link_id
      JOIN public.users u ON u.id = fl.created_by
     WHERE u.franchise_partner_id = v_robin
  ) d
  JOIN public.active_deals ad ON ad.id = d.deal_id
  JOIN public.pipeline_entries pe ON pe.id = ad.pipeline_entry_id
  JOIN public.pipelines p ON p.id = pe.pipeline_id
  WHERE p.org_id = v_org
    AND d.deal_id NOT IN (v_fwda, v_electriq, v_kyoora);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'Other deals excluded from Robin''s earnings: %', v_n;

  -- ── 5. Ledger ──
  -- Invoices paid. amount = fee, gst_amount = CGST + SGST, tds_amount = 10% TDS.
  -- Date is the payment date; the note carries the invoice.
  INSERT INTO public.partner_ledger_entries
         (org_id, partner_id, entry_type, amount, gst_amount, tds_amount, entry_date,
          reference, active_deal_id, note, created_by)
  VALUES
    (v_org, v_robin, 'payout',  75000, 13500,   7500,  '2026-01-28', 'HSBC vch 297', v_fwda,
     'Iraka India invoice AM2025-26/002, 23 Jan 2026. Untagged in ledger; mapped to FWDA by elimination.', v_user),
    (v_org, v_robin, 'payout',  90000, 16200,   9000,  '2026-01-28', 'HSBC vch 296', v_fwda,
     'Iraka India invoice AM2025-26/003, 23 Jan 2026. Untagged in ledger; mapped to FWDA by elimination.', v_user),
    (v_org, v_robin, 'payout', 225000, 40500,  22500,  '2026-03-12', 'HSBC vch 379', v_fwda,
     'Kautilya Consultancy invoice AM2025-26/001, 2 Mar 2026. Untagged in ledger; mapped to FWDA by elimination.', v_user),
    (v_org, v_robin, 'payout',  90000, 16200,   9000,  '2026-04-10', 'HDFC vch 18',  v_fwda,
     'Kautilya Consultancy invoice AM2025-26/002, 27 Mar 2026. Untagged in ledger; mapped to FWDA by elimination.', v_user),
    (v_org, v_robin, 'payout',   9723, 1750.14,  972.30, '2026-06-19', 'HDFC vch 66', v_kyoora,
     'Kautilya Consultancy invoice AM2026-27/001, 19 Jun 2026. Net payable ₹10,500.84; ₹10,500 paid (₹0.84 rounding).', v_user),
    (v_org, v_robin, 'payout',  60000, 10800,   6000,  '2026-10-05', 'HDFC vch 171', v_electriq,
     'Kautilya Consultancy invoice AM2026-27/002, 10 Sep 2026.', v_user);

  -- SGP fee and the Electriq set-off.
  INSERT INTO public.partner_ledger_entries
         (org_id, partner_id, entry_type, amount, entry_date, reference, active_deal_id, note, created_by)
  VALUES
    (v_org, v_robin, 'buy_in', 1000000, '2026-12-09', NULL, NULL,
     'SGP fee as stated. Whether it is before or after GST was not specified.', v_user),
    (v_org, v_robin, 'adjustment', 63200, '2026-12-09', NULL, v_electriq,
     'Robin''s Electriq fees not yet invoiced (₹1,23,200 due − ₹60,000 invoiced), set off against the SGP fee at fee value, as instructed 9 Dec 2026. Replaces the earlier ₹60,000 set-off; not counted twice. If both sides invoice with GST, his invoice is ₹63,200 + ₹11,376 GST less ₹6,320 TDS = ₹68,256.', v_user);

  RAISE NOTICE 'Robin reconciled: FWDA %, Electriq %, Kyoora %', v_fwda, v_electriq, v_kyoora;
END $$;
