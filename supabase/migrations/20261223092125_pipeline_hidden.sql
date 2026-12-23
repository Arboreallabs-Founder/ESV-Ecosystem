-- Pipelines a person has hidden from their own list. Nobody else's list changes, and access is the
-- same as before: a hidden pipeline still opens from a link.
CREATE TABLE public.pipeline_hidden (
  user_id     UUID NOT NULL DEFAULT auth.uid() REFERENCES public.users(id) ON DELETE CASCADE,
  pipeline_id UUID NOT NULL REFERENCES public.pipelines(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, pipeline_id)
);
CREATE INDEX idx_pipeline_hidden_pipeline ON public.pipeline_hidden(pipeline_id);
ALTER TABLE public.pipeline_hidden ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pipeline_hidden FROM anon;
CREATE POLICY "Own hidden pipelines" ON public.pipeline_hidden FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.pipelines p WHERE p.id = pipeline_id));
