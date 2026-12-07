ALTER TABLE public.prompt_templates
  ADD COLUMN prompt_type text NOT NULL DEFAULT 'image',
  ADD COLUMN workflow_settings jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.prompt_templates
  ADD CONSTRAINT prompt_templates_type_check
    CHECK (prompt_type IN ('image', 'video')),
  ADD CONSTRAINT prompt_templates_workflow_settings_object
    CHECK (pg_catalog.jsonb_typeof(workflow_settings) = 'object');

CREATE INDEX prompt_templates_type_created_at_idx
  ON public.prompt_templates (prompt_type, created_at DESC);

GRANT INSERT (prompt_type, workflow_settings)
  ON TABLE public.prompt_templates TO authenticated;
GRANT UPDATE (prompt_type, workflow_settings)
  ON TABLE public.prompt_templates TO authenticated;
