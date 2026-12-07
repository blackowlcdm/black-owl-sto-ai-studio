CREATE TABLE public.prompt_templates (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  title text NOT NULL,
  prompt text NOT NULL,
  negative_prompt text,
  category text NOT NULL,
  tags text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT prompt_templates_title_length CHECK (
    pg_catalog.char_length(pg_catalog.btrim(title)) BETWEEN 1 AND 120
  ),
  CONSTRAINT prompt_templates_prompt_length CHECK (
    pg_catalog.char_length(pg_catalog.btrim(prompt)) BETWEEN 1 AND 4000
  ),
  CONSTRAINT prompt_templates_negative_prompt_length CHECK (
    negative_prompt IS NULL
    OR pg_catalog.char_length(negative_prompt) <= 2000
  ),
  CONSTRAINT prompt_templates_category_check CHECK (
    category IN (
      'Product Photography',
      'Food & Beverage',
      'Event Visual',
      'Interior & Ambience',
      'Branding & Campaign',
      'Social Media',
      'Illustration',
      'Background',
      'Other'
    )
  ),
  CONSTRAINT prompt_templates_tags_count CHECK (
    pg_catalog.cardinality(tags) <= 12
  )
);

CREATE INDEX prompt_templates_category_created_at_idx
  ON public.prompt_templates (category, created_at DESC);
CREATE INDEX prompt_templates_creator_created_at_idx
  ON public.prompt_templates (created_by, created_at DESC);
CREATE INDEX prompt_templates_updated_at_idx
  ON public.prompt_templates (updated_at DESC);
CREATE INDEX prompt_templates_tags_idx
  ON public.prompt_templates USING gin (tags);

CREATE TRIGGER prompt_templates_set_updated_at
BEFORE UPDATE ON public.prompt_templates
FOR EACH ROW
EXECUTE FUNCTION black_owl_private.set_profile_updated_at();

ALTER TABLE public.prompt_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY prompt_templates_select_active_user
ON public.prompt_templates
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND profile.role IN (
        'admin'::public.profile_role,
        'operator'::public.profile_role
      )
  )
);

CREATE POLICY prompt_templates_insert_active_user
ON public.prompt_templates
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND profile.role IN (
        'admin'::public.profile_role,
        'operator'::public.profile_role
      )
  )
);

CREATE POLICY prompt_templates_update_authorized_user
ON public.prompt_templates
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND (
        profile.role = 'admin'::public.profile_role
        OR (
          profile.role = 'operator'::public.profile_role
          AND created_by = (SELECT auth.uid())
        )
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND (
        profile.role = 'admin'::public.profile_role
        OR (
          profile.role = 'operator'::public.profile_role
          AND created_by = (SELECT auth.uid())
        )
      )
  )
);

CREATE POLICY prompt_templates_delete_authorized_user
ON public.prompt_templates
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND (
        profile.role = 'admin'::public.profile_role
        OR (
          profile.role = 'operator'::public.profile_role
          AND created_by = (SELECT auth.uid())
        )
      )
  )
);

CREATE TABLE public.prompt_template_favorites (
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  prompt_id uuid NOT NULL REFERENCES public.prompt_templates (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (user_id, prompt_id)
);

CREATE INDEX prompt_template_favorites_prompt_id_idx
  ON public.prompt_template_favorites (prompt_id);

ALTER TABLE public.prompt_template_favorites ENABLE ROW LEVEL SECURITY;

CREATE POLICY prompt_template_favorites_select_owner
ON public.prompt_template_favorites
FOR SELECT
TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND profile.role IN (
        'admin'::public.profile_role,
        'operator'::public.profile_role
      )
  )
);

CREATE POLICY prompt_template_favorites_insert_owner
ON public.prompt_template_favorites
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND profile.role IN (
        'admin'::public.profile_role,
        'operator'::public.profile_role
      )
  )
);

CREATE POLICY prompt_template_favorites_delete_owner
ON public.prompt_template_favorites
FOR DELETE
TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND profile.role IN (
        'admin'::public.profile_role,
        'operator'::public.profile_role
      )
  )
);

REVOKE ALL ON TABLE public.prompt_templates
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.prompt_templates TO authenticated;
GRANT INSERT (
  title,
  prompt,
  negative_prompt,
  category,
  tags,
  created_by
) ON TABLE public.prompt_templates TO authenticated;
GRANT UPDATE (
  title,
  prompt,
  negative_prompt,
  category,
  tags
) ON TABLE public.prompt_templates TO authenticated;
GRANT DELETE ON TABLE public.prompt_templates TO authenticated;

REVOKE ALL ON TABLE public.prompt_template_favorites
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE
  ON TABLE public.prompt_template_favorites TO authenticated;
