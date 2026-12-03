-- ============================================================================
-- ZDC PLATFORM - DYNAMIC FORM BUILDER & RESPONSES MANAGEMENT SCHEMA
-- Execute this script in your Supabase SQL Editor to enable Forms & Surveys.
-- ============================================================================

-- 1. Forms Table
CREATE TABLE IF NOT EXISTS public.forms (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text UNIQUE NOT NULL,
    title text NOT NULL,
    description text DEFAULT ''::text,
    status text NOT NULL DEFAULT 'draft'::text CHECK (status IN ('draft', 'published', 'closed', 'archived')),
    access_mode text NOT NULL DEFAULT 'public'::text CHECK (access_mode IN ('public', 'authenticated', 'roles')),
    allowed_roles text[] NOT NULL DEFAULT '{}'::text[],
    require_profile_autofill boolean NOT NULL DEFAULT false,
    single_submission boolean NOT NULL DEFAULT false,
    allow_edit_after_submit boolean NOT NULL DEFAULT false,
    max_responses integer CHECK (max_responses IS NULL OR max_responses > 0),
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    notify_on_submit boolean NOT NULL DEFAULT true,
    confirmation_message text DEFAULT 'Thank you! Your response has been recorded.'::text,
    schema_json jsonb NOT NULL DEFAULT '{"sections":[]}'::jsonb,
    schema_version integer NOT NULL DEFAULT 1,
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_forms_slug ON public.forms(slug);
CREATE INDEX IF NOT EXISTS idx_forms_status ON public.forms(status);
CREATE INDEX IF NOT EXISTS idx_forms_created_at ON public.forms(created_at DESC);

-- 2. Form Submissions Table
CREATE TABLE IF NOT EXISTS public.form_submissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
    schema_version integer NOT NULL DEFAULT 1,
    respondent_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    respondent_role text,
    respondent_name text,
    respondent_email text,
    client_fingerprint text,
    answers_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    attachments_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    review_status text NOT NULL DEFAULT 'pending'::text CHECK (review_status IN ('pending', 'accepted', 'rejected')),
    review_notes text DEFAULT ''::text,
    reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at timestamp with time zone,
    submitted_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_form_submissions_form_id ON public.form_submissions(form_id);
CREATE INDEX IF NOT EXISTS idx_form_submissions_user_id ON public.form_submissions(respondent_user_id);
CREATE INDEX IF NOT EXISTS idx_form_submissions_status ON public.form_submissions(review_status);
CREATE INDEX IF NOT EXISTS idx_form_submissions_submitted_at ON public.form_submissions(submitted_at DESC);

-- 3. Helper Function: Check if current user (or anonymous guest) is permitted to submit a form
CREATE OR REPLACE FUNCTION public.can_user_access_form(target_form_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    f_record record;
    f_mode text;
    u_role text;
    is_adm boolean := false;
    has_role_match boolean := false;
    allows_admin boolean := false;
BEGIN
    SELECT status, access_mode, allowed_roles INTO f_record
    FROM public.forms
    WHERE id = target_form_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF f_record.status <> 'published' THEN
        RETURN false;
    END IF;

    f_mode := lower(trim(coalesce(f_record.access_mode, 'public')));

    -- Public: Anyone with the link (guests and signed-in users) can submit
    IF f_mode = 'public' THEN
        RETURN true;
    END IF;

    -- All other modes require a signed-in ZDC account
    IF auth.uid() IS NULL THEN
        RETURN false;
    END IF;

    -- Authenticated: Any signed-in ZDC user (student, leader, admin, staff) can submit
    IF f_mode = 'authenticated' THEN
        RETURN true;
    END IF;

    -- Roles: Strictly enforce the selected allowed_roles list
    IF f_mode = 'roles' THEN
        IF f_record.allowed_roles IS NULL OR array_length(f_record.allowed_roles, 1) IS NULL THEN
            RETURN false;
        END IF;

        SELECT lower(trim(coalesce(role, 'student'))) INTO u_role
        FROM public.profiles
        WHERE id = auth.uid();

        u_role := coalesce(nullif(u_role, ''), 'student');

        -- Exact role match (case-insensitive)
        SELECT EXISTS (
            SELECT 1
            FROM unnest(f_record.allowed_roles) AS allowed_r
            WHERE lower(trim(allowed_r)) = u_role
        ) INTO has_role_match;

        IF has_role_match THEN
            RETURN true;
        END IF;

        -- Group match when 'admin' is in allowed_roles (matches built-in & custom admin_roles)
        SELECT EXISTS (
            SELECT 1
            FROM unnest(f_record.allowed_roles) AS allowed_r
            WHERE lower(trim(allowed_r)) = 'admin'
        ) INTO allows_admin;

        IF allows_admin THEN
            is_adm := u_role IN (
                'owner', 'master admin', 'admin', 'leader supervisor',
                'content manager', 'team reviewer', 'project reviewer', 'support'
            );

            IF NOT is_adm THEN
                SELECT EXISTS (
                    SELECT 1 FROM public.admin_roles WHERE lower(trim(name)) = u_role
                ) INTO is_adm;
            END IF;

            RETURN is_adm;
        END IF;

        RETURN false;
    END IF;

    RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_user_access_form(uuid) TO anon, authenticated;

-- 4. RPC for Public/Authenticated Form Runner Quota, Duplicate & Editable Response Check
CREATE OR REPLACE FUNCTION public.get_form_submission_meta(target_form_id uuid, client_fp text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    total_cnt integer := 0;
    user_sub_count integer := 0;
    user_sub_id uuid := NULL;
    user_sub_answers jsonb := NULL;
    user_sub_attachments jsonb := NULL;
    user_sub_at timestamp with time zone := NULL;
BEGIN
    SELECT count(*) INTO total_cnt
    FROM public.form_submissions
    WHERE form_id = target_form_id;

    IF auth.uid() IS NOT NULL THEN
        SELECT count(*) INTO user_sub_count
        FROM public.form_submissions
        WHERE form_id = target_form_id
          AND respondent_user_id = auth.uid();

        SELECT id, answers_json, attachments_json, submitted_at
        INTO user_sub_id, user_sub_answers, user_sub_attachments, user_sub_at
        FROM public.form_submissions
        WHERE form_id = target_form_id
          AND respondent_user_id = auth.uid()
        ORDER BY submitted_at DESC
        LIMIT 1;
    ELSIF client_fp IS NOT NULL AND length(trim(client_fp)) > 0 THEN
        SELECT count(*) INTO user_sub_count
        FROM public.form_submissions
        WHERE form_id = target_form_id
          AND client_fingerprint = client_fp;

        SELECT id, answers_json, attachments_json, submitted_at
        INTO user_sub_id, user_sub_answers, user_sub_attachments, user_sub_at
        FROM public.form_submissions
        WHERE form_id = target_form_id
          AND client_fingerprint = client_fp
        ORDER BY submitted_at DESC
        LIMIT 1;
    END IF;

    RETURN jsonb_build_object(
        'total_responses', total_cnt,
        'user_submission_count', user_sub_count,
        'already_submitted', user_sub_id IS NOT NULL,
        'existing_submission_id', user_sub_id,
        'existing_answers', coalesce(user_sub_answers, '{}'::jsonb),
        'existing_attachments', coalesce(user_sub_attachments, '[]'::jsonb),
        'existing_submitted_at', user_sub_at
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_form_submission_meta(uuid, text) TO anon, authenticated;

-- 4b. Safe RPC for Updating an Existing Editable Submission (works for both signed-in and public users via fingerprint)
CREATE OR REPLACE FUNCTION public.update_own_form_submission(
    target_submission_id uuid,
    client_fp text DEFAULT NULL,
    new_answers jsonb DEFAULT '{}'::jsonb,
    new_attachments jsonb DEFAULT '[]'::jsonb,
    new_name text DEFAULT NULL,
    new_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    s_record record;
    f_record record;
BEGIN
    SELECT * INTO s_record
    FROM public.form_submissions
    WHERE id = target_submission_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Submission not found.';
    END IF;

    SELECT * INTO f_record
    FROM public.forms
    WHERE id = s_record.form_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Form not found.';
    END IF;

    IF NOT f_record.allow_edit_after_submit AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Editing responses is disabled for this form.';
    END IF;

    IF f_record.status <> 'published' AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'This form is closed and responses can no longer be edited.';
    END IF;

    IF f_record.ends_at IS NOT NULL AND now() > f_record.ends_at AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'The deadline for editing responses has passed.';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        IF s_record.respondent_user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
            RAISE EXCEPTION 'You can only edit your own response.';
        END IF;
    ELSE
        IF (client_fp IS NULL OR s_record.client_fingerprint IS DISTINCT FROM client_fp) THEN
            RAISE EXCEPTION 'You are not authorized to edit this response.';
        END IF;
    END IF;

    UPDATE public.form_submissions
    SET answers_json = coalesce(new_answers, s_record.answers_json),
        attachments_json = coalesce(new_attachments, s_record.attachments_json),
        respondent_name = coalesce(new_name, s_record.respondent_name),
        respondent_email = coalesce(new_email, s_record.respondent_email),
        updated_at = now()
    WHERE id = target_submission_id;

    RETURN jsonb_build_object('updated', true, 'submission_id', target_submission_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_own_form_submission(uuid, text, jsonb, jsonb, text, text) TO anon, authenticated;

-- 5. Server-Side Guard Trigger on form_submissions INSERT
CREATE OR REPLACE FUNCTION public.enforce_form_submission_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    f_record record;
    current_cnt integer := 0;
    dup_exists boolean := false;
    resolved_role text := 'guest';
BEGIN
    SELECT * INTO f_record FROM public.forms WHERE id = NEW.form_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Form does not exist.';
    END IF;

    -- Derive identity and review state strictly on the server so clients cannot spoof user ID, role, or approval status
    NEW.respondent_user_id := auth.uid();
    IF auth.uid() IS NOT NULL THEN
        SELECT lower(trim(coalesce(role, 'student'))) INTO resolved_role
        FROM public.profiles
        WHERE id = auth.uid();
        NEW.respondent_role := coalesce(nullif(resolved_role, ''), 'student');
    ELSE
        NEW.respondent_role := 'guest';
    END IF;
    NEW.review_status := 'pending';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;

    IF f_record.status <> 'published' THEN
        RAISE EXCEPTION 'This form is not currently accepting responses.';
    END IF;

    IF f_record.starts_at IS NOT NULL AND now() < f_record.starts_at THEN
        RAISE EXCEPTION 'This form has not opened yet.';
    END IF;

    IF f_record.ends_at IS NOT NULL AND now() > f_record.ends_at THEN
        RAISE EXCEPTION 'This form has already closed.';
    END IF;

    IF NOT public.can_user_access_form(NEW.form_id) THEN
        RAISE EXCEPTION 'You do not have permission to submit this form.';
    END IF;

    IF f_record.max_responses IS NOT NULL THEN
        SELECT count(*) INTO current_cnt FROM public.form_submissions WHERE form_id = NEW.form_id;
        IF current_cnt >= f_record.max_responses THEN
            RAISE EXCEPTION 'This form has reached its maximum response limit.';
        END IF;
    END IF;

    IF f_record.single_submission THEN
        IF NEW.respondent_user_id IS NOT NULL THEN
            SELECT EXISTS (
                SELECT 1 FROM public.form_submissions
                WHERE form_id = NEW.form_id AND respondent_user_id = NEW.respondent_user_id
            ) INTO dup_exists;
        ELSIF NEW.client_fingerprint IS NOT NULL AND length(trim(NEW.client_fingerprint)) > 0 THEN
            SELECT EXISTS (
                SELECT 1 FROM public.form_submissions
                WHERE form_id = NEW.form_id AND client_fingerprint = NEW.client_fingerprint
            ) INTO dup_exists;
        END IF;

        IF dup_exists THEN
            RAISE EXCEPTION 'Only one submission per user is allowed for this form.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_form_submission_rules ON public.form_submissions;
CREATE TRIGGER trg_enforce_form_submission_rules
    BEFORE INSERT ON public.form_submissions
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_form_submission_rules();

-- Explicit table grants so anon & authenticated can read forms and submit responses under RLS
GRANT SELECT ON public.forms TO anon, authenticated;
GRANT INSERT ON public.form_submissions TO anon, authenticated;
GRANT SELECT, UPDATE ON public.form_submissions TO authenticated;

-- 6. Enable Row Level Security
ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;

-- Policies for forms
DROP POLICY IF EXISTS "Admins have full access to forms" ON public.forms;
CREATE POLICY "Admins have full access to forms"
    ON public.forms FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- Allow reading forms by slug regardless of status so visitors see dedicated Not Opened / Closed / Draft screens instead of "Form Not Found"
DROP POLICY IF EXISTS "Public and users can read published forms" ON public.forms;
DROP POLICY IF EXISTS "Public and users can read forms for status and submission" ON public.forms;
CREATE POLICY "Public and users can read forms for status and submission"
    ON public.forms FOR SELECT TO anon, authenticated
    USING (status IN ('published', 'closed', 'draft', 'archived'));

-- Policies for form_submissions
DROP POLICY IF EXISTS "Admins can manage all form submissions" ON public.form_submissions;
CREATE POLICY "Admins can manage all form submissions"
    ON public.form_submissions FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Respondents can insert allowed submissions" ON public.form_submissions;
CREATE POLICY "Respondents can insert allowed submissions"
    ON public.form_submissions FOR INSERT TO anon, authenticated
    WITH CHECK (public.can_user_access_form(form_id));

DROP POLICY IF EXISTS "Users can view their own submissions" ON public.form_submissions;
CREATE POLICY "Users can view their own submissions"
    ON public.form_submissions FOR SELECT TO authenticated
    USING (respondent_user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update their own editable submissions" ON public.form_submissions;
CREATE POLICY "Users can update their own editable submissions"
    ON public.form_submissions FOR UPDATE TO authenticated
    USING (
        respondent_user_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.forms f
            WHERE f.id = form_id AND f.allow_edit_after_submit = true AND f.status = 'published'
        )
    )
    WITH CHECK (respondent_user_id = auth.uid());

-- 7. Storage Bucket for Form File Uploads
INSERT INTO storage.buckets (id, name, public)
VALUES ('form-uploads', 'form-uploads', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Anyone can upload form attachments" ON storage.objects;
CREATE POLICY "Anyone can upload form attachments"
    ON storage.objects FOR INSERT TO anon, authenticated
    WITH CHECK (bucket_id = 'form-uploads');

DROP POLICY IF EXISTS "Public read for form attachments" ON storage.objects;
CREATE POLICY "Public read for form attachments"
    ON storage.objects FOR SELECT TO anon, authenticated
    USING (bucket_id = 'form-uploads');

DROP POLICY IF EXISTS "Admins can delete form attachments" ON storage.objects;
CREATE POLICY "Admins can delete form attachments"
    ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'form-uploads' AND public.is_admin());

-- 8. Register Form Permissions in RBAC Catalog
INSERT INTO public.permissions (id, name, category, description) VALUES
('forms:view', 'View Forms', 'Forms', 'View created forms and share links'),
('forms:create', 'Create Forms', 'Forms', 'Build and publish new dynamic forms'),
('forms:edit', 'Edit Forms', 'Forms', 'Modify existing forms, fields, and access rules'),
('forms:delete', 'Delete Forms', 'Forms', 'Delete forms permanently'),
('forms:responses:view', 'View Form Responses', 'Forms', 'Inspect submissions and analytics per form'),
('forms:responses:review', 'Review Form Responses', 'Forms', 'Approve or reject responses and add reviewer notes'),
('forms:responses:export', 'Export Form Responses', 'Forms', 'Export form datasets to Excel, CSV, and printable PDF')
ON CONFLICT (id) DO NOTHING;
