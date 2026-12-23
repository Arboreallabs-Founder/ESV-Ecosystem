-- Everyone internal works the pipelines: general users, and HR on the recruitment ones, can assign
-- people and move entries. Founders, admins and associates already could as far as the database was
-- concerned; the app was what held associates back.

-- General users who are ESV staff (not outside contractors), and Recruitment on its own pipelines.
CREATE OR REPLACE FUNCTION public.works_pipeline(p_pipeline UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.recruits_on(p_pipeline) OR EXISTS (
    SELECT 1 FROM public.pipelines p JOIN public.users u ON u.org_id = p.org_id
     WHERE p.id = p_pipeline AND u.id = auth.uid()
       AND u.role = 'general' AND NOT coalesce(u.is_external, false))
$$;
CREATE OR REPLACE FUNCTION public.works_entry(p_entry UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.works_pipeline((SELECT pipeline_id FROM public.pipeline_entries WHERE id = p_entry))
$$;
-- A colleague in the caller's organisation. Partners are never assigned to an entry.
CREATE OR REPLACE FUNCTION public.assignable_colleague(p_user UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u
                  WHERE u.id = p_user AND u.org_id = public.get_user_org_id() AND u.role <> 'franchise_partner')
$$;
REVOKE EXECUTE ON FUNCTION public.works_pipeline(UUID), public.works_entry(UUID), public.assignable_colleague(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.works_pipeline(UUID), public.works_entry(UUID), public.assignable_colleague(UUID) TO authenticated;

CREATE POLICY "Staff move entries" ON public.pipeline_entries
  FOR UPDATE TO authenticated USING (public.works_pipeline(pipeline_id)) WITH CHECK (public.works_pipeline(pipeline_id));

CREATE POLICY "Staff assign entries" ON public.pipeline_entry_assignees
  FOR INSERT TO authenticated WITH CHECK (public.works_entry(entry_id) AND public.assignable_colleague(user_id));
CREATE POLICY "Staff unassign entries" ON public.pipeline_entry_assignees
  FOR DELETE TO authenticated USING (public.works_entry(entry_id));

CREATE POLICY "Staff record stage moves" ON public.pipeline_entry_stage_history
  FOR INSERT TO authenticated WITH CHECK (moved_by = auth.uid() AND public.works_entry(entry_id));

CREATE POLICY "Staff add stage answers" ON public.pipeline_entry_stage_answers
  FOR INSERT TO authenticated WITH CHECK (public.works_entry(entry_id));
CREATE POLICY "Staff update stage answers" ON public.pipeline_entry_stage_answers
  FOR UPDATE TO authenticated USING (public.works_entry(entry_id)) WITH CHECK (public.works_entry(entry_id));

-- New entries: still at the first stage with nobody assigned. Runs as the caller, so each person
-- counts only what they can see.
CREATE OR REPLACE FUNCTION public.new_pipeline_entry_counts() RETURNS TABLE (pipeline_id UUID, new_count BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT e.pipeline_id, count(*)
    FROM public.pipeline_entries e JOIN public.pipeline_stages s ON s.id = e.stage_id
   WHERE s.stage_type = 'lead'
     AND NOT EXISTS (SELECT 1 FROM public.pipeline_entry_assignees a WHERE a.entry_id = e.id)
   GROUP BY e.pipeline_id
$$;
REVOKE EXECUTE ON FUNCTION public.new_pipeline_entry_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.new_pipeline_entry_counts() TO authenticated;

-- The email drafted when an entry is rejected. NULL means the app's default wording.
ALTER TABLE public.pipelines
  ADD COLUMN rejection_email_subject TEXT CHECK (char_length(rejection_email_subject) <= 200),
  ADD COLUMN rejection_email_body    TEXT CHECK (char_length(rejection_email_body) <= 4000);

-- Pipelines a person keeps at the top of their own list.
CREATE TABLE public.pipeline_pins (
  user_id     UUID NOT NULL DEFAULT auth.uid() REFERENCES public.users(id) ON DELETE CASCADE,
  pipeline_id UUID NOT NULL REFERENCES public.pipelines(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, pipeline_id)
);
CREATE INDEX idx_pipeline_pins_pipeline ON public.pipeline_pins(pipeline_id);
ALTER TABLE public.pipeline_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pipeline_pins FROM anon;
CREATE POLICY "Own pipeline pins" ON public.pipeline_pins FOR ALL TO authenticated
  USING (user_id = auth.uid())
  -- The subquery runs under the caller's own access, so only a pipeline they can see can be pinned.
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.pipelines p WHERE p.id = pipeline_id));
