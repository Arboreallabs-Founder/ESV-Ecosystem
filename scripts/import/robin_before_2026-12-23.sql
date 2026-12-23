-- Robin's (Kautilya Consulting Group) ledger and deal splits as they stood on 23 Dec 2026, before
-- robin_reconciliation_2026-12-09.sql replaced them. A backup: running it puts them back.
BEGIN;
DELETE FROM public.partner_ledger_entries     WHERE partner_id = 'c7487bcc-fccf-4954-8b1b-04649e3195e9';
DELETE FROM public.active_deal_partner_shares WHERE partner_id = 'c7487bcc-fccf-4954-8b1b-04649e3195e9';

INSERT INTO public.partner_ledger_entries
  (id, org_id, partner_id, entry_type, amount, entry_date, reference, note, created_by, created_at) VALUES
  ('870aaea2-3c3c-4590-ac98-acf032076eec', '00000000-0000-0000-0000-000000000001', 'c7487bcc-fccf-4954-8b1b-04649e3195e9', 'buy_in',     1000000, '2025-11-06', NULL,               'SGP Buy-In',                            '600e9ace-b744-4751-8f34-76aa9ddef954', '2026-10-07T07:02:25.692463+00:00'),
  ('b7d64155-d603-4363-a63e-f18a6582b192', '00000000-0000-0000-0000-000000000001', 'c7487bcc-fccf-4954-8b1b-04649e3195e9', 'payout',       64800, '2026-10-05', 'HDFCH01306232116', 'ElectriQ Investor Fees & Success Fees', '600e9ace-b744-4751-8f34-76aa9ddef954', '2026-10-07T07:29:16.169782+00:00'),
  ('e919a6dd-75c9-454e-b9b7-330f3543817f', '00000000-0000-0000-0000-000000000001', 'c7487bcc-fccf-4954-8b1b-04649e3195e9', 'adjustment',   60000, '2026-10-05', NULL,               NULL,                                    '600e9ace-b744-4751-8f34-76aa9ddef954', '2026-10-07T07:29:40.990165+00:00'),
  ('e3f0fe15-93ab-4f1a-b4c7-8a7495a41c65', '00000000-0000-0000-0000-000000000001', 'c7487bcc-fccf-4954-8b1b-04649e3195e9', 'payout',       10500, '2026-06-19', 'HDFCH01071741809', 'Kyoora - Investor Fees',                '600e9ace-b744-4751-8f34-76aa9ddef954', '2026-10-07T07:31:34.629499+00:00');

INSERT INTO public.active_deal_partner_shares
  (id, org_id, active_deal_id, partner_id, base_type, split_pct, split_transaction_pct, split_success_pct, split_carry_pct, excluded, created_at, updated_at) VALUES
  ('1a76b171-bcf8-47ec-a8c3-481df5455ef4', '00000000-0000-0000-0000-000000000001', 'e7739fa7-1b05-43bd-8e05-aa375117065b', 'c7487bcc-fccf-4954-8b1b-04649e3195e9', 'referred', 40,    NULL, NULL, NULL, false, '2026-10-07T07:24:53.589748+00:00', '2026-10-07T07:25:46.683+00:00'),
  ('27bfef55-aa18-4f91-83ae-6561f259aa94', '00000000-0000-0000-0000-000000000001', 'd495d072-a2a0-4067-83b8-e0b16347cd07', 'c7487bcc-fccf-4954-8b1b-04649e3195e9', 'referred', 45.75, 25,   0,    NULL, false, '2026-10-06T09:34:58.249903+00:00', '2026-10-07T09:06:04.482+00:00');
COMMIT;
