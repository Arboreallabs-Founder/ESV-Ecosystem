-- Approving someone who has already tried to sign in now lets them in.
--
-- handle_new_user() creates the profile when the login is first created. If the person tried Google
-- before being approved, that moment had passed: the login existed, no profile was ever made, and
-- every later sign-in said "not approved" although they were on the list.
CREATE OR REPLACE FUNCTION public.handle_approved_email() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.users (id, email, role, name, org_id, is_external)
  SELECT au.id, au.email, NEW.role,
         COALESCE(au.raw_user_meta_data->>'name', NEW.name, SPLIT_PART(au.email, '@', 1)),
         NEW.org_id, COALESCE(NEW.is_external, false)
  FROM auth.users au
  -- Confirmed only: an unconfirmed login does not prove the person owns the address.
  WHERE au.email = NEW.email AND au.email_confirmed_at IS NOT NULL
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_approved_email() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_email_approved AFTER INSERT ON public.approved_emails
  FOR EACH ROW EXECUTE FUNCTION public.handle_approved_email();
