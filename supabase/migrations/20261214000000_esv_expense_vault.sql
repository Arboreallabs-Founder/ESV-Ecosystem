-- ESV Expense: the cost and pricing model (Admin > ESV Expense), behind a password of its own.
--
-- The model holds every salary and the company P&L, and this repository is public, so none of the
-- figures are in the code: they are imported into this table from a file kept outside the repo.
--
-- Two locks:
--   1. Founders and admins only (checked in every function below; no other role gets in).
--   2. A module password, shared by them and set from the module itself. Checked here, in the
--      database: a correct password returns a session token, valid for 2 hours, which the app keeps
--      in an httpOnly cookie. Five wrong tries in 15 minutes lock that person out for 15 minutes.
--      Changing the password ends every open session.
--
-- The tables have row-level security on and no policies: nothing reads them directly, not even a
-- founder. Everything goes through the functions.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.finance_vault (
  org_id              UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  password_hash       TEXT,
  password_changed_at TIMESTAMPTZ,
  state               JSONB,
  state_updated_at    TIMESTAMPTZ,
  state_updated_by    UUID REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.finance_unlocks (
  token_hash TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  org_id     UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS public.finance_attempts (
  id      BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  ok      BOOLEAN NOT NULL,
  at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_finance_attempts_user ON public.finance_attempts(user_id, at);

ALTER TABLE public.finance_vault    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_unlocks  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_vault, public.finance_unlocks, public.finance_attempts FROM anon, authenticated;

-- ─── Who may use it: a founder or admin, in their own organisation ───────────
CREATE OR REPLACE FUNCTION public.finance_caller()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID;
BEGIN
  SELECT org_id INTO v_org FROM public.users
   WHERE id = auth.uid() AND role::TEXT IN ('founder', 'admin');
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Only founders and admins can open ESV Expense.' USING ERRCODE = '42501';
  END IF;
  RETURN v_org;
END $$;

-- A live session for this person, or nothing.
CREATE OR REPLACE FUNCTION public.finance_session(p_token TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_org UUID := public.finance_caller();
BEGIN
  IF coalesce(p_token, '') = '' OR NOT EXISTS (
    SELECT 1 FROM public.finance_unlocks
     WHERE token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
       AND user_id = auth.uid() AND org_id = v_org AND expires_at > NOW()
  ) THEN
    RAISE EXCEPTION 'ESV Expense is locked. Enter the password again.' USING ERRCODE = '28000';
  END IF;
  RETURN v_org;
END $$;

REVOKE ALL ON FUNCTION public.finance_caller() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finance_session(TEXT) FROM PUBLIC, anon, authenticated;

-- ─── What the lock screen needs to know ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.finance_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID := public.finance_caller();
BEGIN
  RETURN jsonb_build_object(
    'password_set', EXISTS (SELECT 1 FROM public.finance_vault WHERE org_id = v_org AND password_hash IS NOT NULL));
END $$;

-- Too many wrong passwords from this person lately?
CREATE OR REPLACE FUNCTION public.finance_check_attempts()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT count(*) FROM public.finance_attempts
       WHERE user_id = auth.uid() AND NOT ok AND at > NOW() - INTERVAL '15 minutes') >= 5 THEN
    RAISE EXCEPTION 'Too many wrong passwords. Try again in 15 minutes.' USING ERRCODE = '28P01';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.finance_check_attempts() FROM PUBLIC, anon, authenticated;

-- ─── Unlock: the password for a session token ──────────────────────────────
CREATE OR REPLACE FUNCTION public.finance_unlock(p_password TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_org   UUID := public.finance_caller();
  v_hash  TEXT;
  v_token TEXT;
BEGIN
  PERFORM public.finance_check_attempts();
  SELECT password_hash INTO v_hash FROM public.finance_vault WHERE org_id = v_org;
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'No password has been set yet.' USING ERRCODE = '28000';
  END IF;
  IF extensions.crypt(coalesce(p_password, ''), v_hash) IS DISTINCT FROM v_hash THEN
    INSERT INTO public.finance_attempts (user_id, ok) VALUES (auth.uid(), false);
    RETURN NULL;  -- a wrong password; RETURN keeps the attempt (an exception would roll it back)
  END IF;
  INSERT INTO public.finance_attempts (user_id, ok) VALUES (auth.uid(), true);
  DELETE FROM public.finance_unlocks WHERE expires_at < NOW();
  DELETE FROM public.finance_attempts WHERE at < NOW() - INTERVAL '30 days';
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO public.finance_unlocks (token_hash, user_id, org_id, expires_at)
  VALUES (encode(extensions.digest(v_token, 'sha256'), 'hex'), auth.uid(), v_org, NOW() + INTERVAL '2 hours');
  RETURN v_token;
END $$;

-- ─── Set the password (first time), or change it ───────────────────────────
-- The first founder or admin to open the module sets it. After that, changing it needs the current
-- one, and ends every open session, the caller's included. False: the current password was wrong
-- (returned, not raised, so the wrong try is kept and counts towards the lock-out).
CREATE OR REPLACE FUNCTION public.finance_set_password(p_current TEXT, p_new TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_org  UUID := public.finance_caller();
  v_hash TEXT;
BEGIN
  IF length(coalesce(p_new, '')) < 10 THEN
    RAISE EXCEPTION 'The password must be at least 10 characters.' USING ERRCODE = '22023';
  END IF;
  SELECT password_hash INTO v_hash FROM public.finance_vault WHERE org_id = v_org FOR UPDATE;
  IF v_hash IS NOT NULL THEN
    PERFORM public.finance_check_attempts();
    IF extensions.crypt(coalesce(p_current, ''), v_hash) IS DISTINCT FROM v_hash THEN
      INSERT INTO public.finance_attempts (user_id, ok) VALUES (auth.uid(), false);
      RETURN false;
    END IF;
  END IF;
  INSERT INTO public.finance_vault (org_id, password_hash, password_changed_at)
  VALUES (v_org, extensions.crypt(p_new, extensions.gen_salt('bf', 10)), NOW())
  ON CONFLICT (org_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, password_changed_at = NOW();
  DELETE FROM public.finance_unlocks WHERE org_id = v_org;
  RETURN true;
END $$;

-- ─── Read and save the model ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.finance_get_state(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID := public.finance_session(p_token);
BEGIN
  RETURN coalesce((
    SELECT jsonb_build_object('state', v.state, 'updated_at', v.state_updated_at, 'updated_by', u.name)
      FROM public.finance_vault v LEFT JOIN public.users u ON u.id = v.state_updated_by
     WHERE v.org_id = v_org
  ), jsonb_build_object('state', NULL, 'updated_at', NULL, 'updated_by', NULL));
END $$;

-- p_base is the updated_at the editor loaded: if someone has saved since, nothing is overwritten.
CREATE OR REPLACE FUNCTION public.finance_save_state(p_token TEXT, p_state JSONB, p_base TIMESTAMPTZ)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID := public.finance_session(p_token);
  v_cur TIMESTAMPTZ;
  v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF jsonb_typeof(p_state) IS DISTINCT FROM 'object' OR octet_length(p_state::TEXT) > 2000000 THEN
    RAISE EXCEPTION 'That model is not valid, or too large to save.' USING ERRCODE = '22023';
  END IF;
  SELECT state_updated_at INTO v_cur FROM public.finance_vault WHERE org_id = v_org FOR UPDATE;
  IF v_cur IS DISTINCT FROM p_base THEN
    RAISE EXCEPTION 'Someone else saved ESV Expense while you were working. Reload to see their changes.' USING ERRCODE = '40001';
  END IF;
  UPDATE public.finance_vault
     SET state = p_state, state_updated_at = v_now, state_updated_by = auth.uid()
   WHERE org_id = v_org;
  RETURN v_now;
END $$;

CREATE OR REPLACE FUNCTION public.finance_lock(p_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  DELETE FROM public.finance_unlocks
   WHERE token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') AND user_id = auth.uid();
END $$;

REVOKE ALL ON FUNCTION public.finance_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_unlock(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_set_password(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_get_state(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_save_state(TEXT, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_lock(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_unlock(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_set_password(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_get_state(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_save_state(TEXT, JSONB, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_lock(TEXT) TO authenticated;
