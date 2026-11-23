-- ============================================================================
-- ZDC (BUSLA) - AI Agent Automation API Schema & Secure RPC Dispatcher
-- Run this script once in the Supabase SQL Editor to enable live external
-- AI Agent API key management, audit logging, and atomic curriculum automation
-- (reading courses/materials, creating quizzes + questions, creating projects
-- + rubrics, and attaching them to courses/videos via curriculum_links).
-- ============================================================================

-- Ensure pgcrypto is available (Supabase installs it in the extensions schema)
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 1. Agent API Keys Table (stores ONLY SHA-256 hash, never raw secret keys)
CREATE TABLE IF NOT EXISTS public.agent_api_keys (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL,
    key_prefix text NOT NULL,
    key_hash text NOT NULL UNIQUE,
    scopes text[] NOT NULL DEFAULT ARRAY['courses:read', 'quizzes:write', 'projects:write', 'links:write'],
    allowed_course_ids text[] DEFAULT NULL,
    allowed_track_ids text[] DEFAULT NULL,
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_by_name text,
    expires_at timestamp with time zone DEFAULT NULL,
    revoked_at timestamp with time zone DEFAULT NULL,
    last_used_at timestamp with time zone DEFAULT NULL,
    request_count integer NOT NULL DEFAULT 0,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT agent_api_keys_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_agent_api_keys_hash ON public.agent_api_keys (key_hash);
CREATE INDEX IF NOT EXISTS idx_agent_api_keys_active ON public.agent_api_keys (revoked_at, expires_at);

ALTER TABLE public.agent_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow admins to manage agent api keys" ON public.agent_api_keys;
CREATE POLICY "Allow admins to manage agent api keys" ON public.agent_api_keys
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid()
              AND LOWER(profiles.role) IN (
                  'owner', 'admin', 'master admin', 'content manager', 'leader supervisor'
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid()
              AND LOWER(profiles.role) IN (
                  'owner', 'admin', 'master admin', 'content manager', 'leader supervisor'
              )
        )
    );

-- 2. Agent API Activity Audit Logs
CREATE TABLE IF NOT EXISTS public.agent_api_logs (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    key_id uuid REFERENCES public.agent_api_keys(id) ON DELETE SET NULL,
    key_name text,
    action text NOT NULL,
    target_type text,
    target_id text,
    status text NOT NULL DEFAULT 'ok',
    summary text,
    http_status integer DEFAULT 200,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT agent_api_logs_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_agent_api_logs_created ON public.agent_api_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_api_logs_key ON public.agent_api_logs (key_id, created_at DESC);

ALTER TABLE public.agent_api_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow admins to read agent api logs" ON public.agent_api_logs;
CREATE POLICY "Allow admins to read agent api logs" ON public.agent_api_logs
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid()
              AND LOWER(profiles.role) IN (
                  'owner', 'admin', 'master admin', 'content manager', 'leader supervisor'
              )
        )
    );

-- 3. Helper: Attach item (quiz / project / document) to targets with dual-sync
CREATE OR REPLACE FUNCTION public._agent_attach_targets(
    p_item_type text,
    p_item_id uuid,
    p_targets jsonb,
    p_actor text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_target jsonb;
    v_t_type text;
    v_t_id text;
    v_idx integer := 0;
    v_attached jsonb := '[]'::jsonb;
    v_links_table_exists boolean;
BEGIN
    SELECT to_regclass('public.curriculum_links') IS NOT NULL INTO v_links_table_exists;

    IF p_targets IS NULL OR jsonb_typeof(p_targets) <> 'array' THEN
        RETURN v_attached;
    END IF;

    FOR v_target IN SELECT * FROM jsonb_array_elements(p_targets)
    LOOP
        v_t_type := LOWER(TRIM(COALESCE(v_target->>'target_type', '')));
        v_t_id := TRIM(COALESCE(v_target->>'target_id', ''));

        IF v_t_type IN ('track', 'phase', 'course', 'content') AND v_t_id <> '' THEN
            IF v_links_table_exists THEN
                INSERT INTO public.curriculum_links (target_type, target_id, item_type, item_id, order_index, created_by)
                VALUES (v_t_type, v_t_id, p_item_type, p_item_id, v_idx, p_actor)
                ON CONFLICT (target_type, target_id, item_type, item_id)
                DO UPDATE SET order_index = EXCLUDED.order_index;
            END IF;

            -- Dual-sync legacy course_materials column ONLY when currently NULL (never clobber sibling items)
            IF v_t_type = 'content' AND p_item_type = 'quiz' THEN
                UPDATE public.course_materials
                SET ref_quiz_id = p_item_id
                WHERE content_id = v_t_id AND ref_quiz_id IS NULL;
            ELSIF v_t_type = 'content' AND p_item_type = 'project' THEN
                UPDATE public.course_materials
                SET ref_project_id = p_item_id
                WHERE content_id = v_t_id AND ref_project_id IS NULL;
            END IF;

            v_attached := v_attached || jsonb_build_object('target_type', v_t_type, 'target_id', v_t_id);
            v_idx := v_idx + 1;
        END IF;
    END LOOP;

    RETURN v_attached;
END;
$$;

-- 4. Main Secure Agent API Dispatcher (works via Express /api/agent/v1/* AND direct Supabase RPC)
CREATE OR REPLACE FUNCTION public.agent_api_dispatch(
    p_api_key text,
    p_action text,
    p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_key_hash text;
    v_key public.agent_api_keys%ROWTYPE;
    v_action text := LOWER(TRIM(COALESCE(p_action, '')));
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_actor text;
    v_required_scope text;
    v_course_id text;
    v_track_id text;
    v_quiz_id uuid;
    v_project_id uuid;
    v_result jsonb;
    v_q jsonb;
    v_q_count integer := 0;
    v_attached jsonb;
    v_links_table_exists boolean;
    v_batch_item jsonb;
    v_batch_results jsonb := '[]'::jsonb;
    v_sub_res jsonb;
    v_existing_id uuid;
    v_req_url text;
BEGIN
    -- 1. Validate API Key cryptographically via SHA-256 hash
    IF p_api_key IS NULL OR LENGTH(TRIM(p_api_key)) < 16 THEN
        RETURN jsonb_build_object('ok', false, 'status', 401, 'error', 'Missing or malformed API key');
    END IF;

    v_key_hash := encode(extensions.digest(convert_to(TRIM(p_api_key), 'UTF8'), 'sha256'), 'hex');

    SELECT * INTO v_key
    FROM public.agent_api_keys
    WHERE key_hash = v_key_hash
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'status', 401, 'error', 'Invalid Agent API key');
    END IF;

    IF v_key.revoked_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'status', 401, 'error', 'Agent API key has been revoked');
    END IF;

    IF v_key.expires_at IS NOT NULL AND v_key.expires_at <= now() THEN
        RETURN jsonb_build_object('ok', false, 'status', 401, 'error', 'Agent API key has expired');
    END IF;

    v_actor := 'agent:' || v_key.name;

    -- 2. Scope Enforcement
    v_required_scope := CASE v_action
        WHEN 'whoami' THEN NULL
        WHEN 'list_tracks' THEN 'courses:read'
        WHEN 'list_courses' THEN 'courses:read'
        WHEN 'get_course' THEN 'courses:read'
        WHEN 'get_quiz' THEN 'courses:read'
        WHEN 'get_project' THEN 'courses:read'
        WHEN 'create_quiz' THEN 'quizzes:write'
        WHEN 'update_quiz' THEN 'quizzes:write'
        WHEN 'delete_quiz' THEN 'items:delete'
        WHEN 'create_project' THEN 'projects:write'
        WHEN 'update_project' THEN 'projects:write'
        WHEN 'delete_project' THEN 'items:delete'
        WHEN 'attach_links' THEN 'links:write'
        WHEN 'detach_links' THEN 'links:write'
        WHEN 'batch' THEN NULL
        ELSE 'unknown'
    END;

    IF v_required_scope = 'unknown' THEN
        RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Unsupported action: ' || v_action);
    END IF;

    IF v_required_scope IS NOT NULL AND NOT (v_required_scope = ANY(v_key.scopes)) THEN
        INSERT INTO public.agent_api_logs (key_id, key_name, action, status, summary, http_status)
        VALUES (v_key.id, v_key.name, v_action, 'denied', 'Missing scope: ' || v_required_scope, 403);
        RETURN jsonb_build_object('ok', false, 'status', 403, 'error', 'API key lacks required scope: ' || v_required_scope);
    END IF;

    -- Update key usage telemetry
    UPDATE public.agent_api_keys
    SET last_used_at = now(), request_count = request_count + 1
    WHERE id = v_key.id;

    SELECT to_regclass('public.curriculum_links') IS NOT NULL INTO v_links_table_exists;

    -- 3. Dispatch Action
    IF v_action = 'whoami' THEN
        RETURN jsonb_build_object(
            'ok', true,
            'status', 200,
            'data', jsonb_build_object(
                'id', v_key.id,
                'name', v_key.name,
                'key_prefix', v_key.key_prefix,
                'scopes', to_jsonb(v_key.scopes),
                'allowed_course_ids', to_jsonb(v_key.allowed_course_ids),
                'allowed_track_ids', to_jsonb(v_key.allowed_track_ids),
                'expires_at', v_key.expires_at,
                'request_count', v_key.request_count + 1
            )
        );
    END IF;

    IF v_action = 'list_tracks' THEN
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'id', t.id,
                'name', t.name,
                'description', t.description,
                'is_active', t.is_active,
                'phases_count', (SELECT COUNT(*) FROM public.phases p WHERE p.track_id = t.id)
            ) ORDER BY t.created_at ASC
        ), '[]'::jsonb)
        INTO v_result
        FROM public.tracks t
        WHERE (v_key.allowed_track_ids IS NULL OR array_length(v_key.allowed_track_ids, 1) IS NULL OR t.id::text = ANY(v_key.allowed_track_ids));

        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', jsonb_build_object('tracks', v_result));
    END IF;

    IF v_action = 'list_courses' THEN
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'course_id', c.course_id,
                'title', c.title,
                'description', c.description,
                'phase_id', c.phase_id,
                'phase_title', p.title,
                'track_id', p.track_id,
                'track_name', t.name,
                'is_active', c.is_active,
                'materials_count', (SELECT COUNT(*) FROM public.course_materials m WHERE m.course_id = c.course_id),
                'documents_count', (SELECT COUNT(*) FROM public.curriculum_documents d WHERE d.course_id = c.course_id)
            ) ORDER BY c.created_at ASC
        ), '[]'::jsonb)
        INTO v_result
        FROM public.courses c
        LEFT JOIN public.phases p ON p.phase_id = c.phase_id
        LEFT JOIN public.tracks t ON t.id = p.track_id
        WHERE (v_payload->>'phase_id' IS NULL OR c.phase_id = v_payload->>'phase_id')
          AND (v_payload->>'track_id' IS NULL OR p.track_id::text = v_payload->>'track_id')
          AND (v_payload->>'search' IS NULL OR c.title ILIKE '%' || (v_payload->>'search') || '%')
          AND (v_key.allowed_course_ids IS NULL OR array_length(v_key.allowed_course_ids, 1) IS NULL OR c.course_id = ANY(v_key.allowed_course_ids))
          AND (v_key.allowed_track_ids IS NULL OR array_length(v_key.allowed_track_ids, 1) IS NULL OR p.track_id::text = ANY(v_key.allowed_track_ids));

        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', jsonb_build_object('courses', v_result));
    END IF;

    IF v_action = 'get_course' THEN
        v_course_id := TRIM(COALESCE(v_payload->>'course_id', ''));
        IF v_course_id = '' THEN
            RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'course_id is required');
        END IF;

        IF v_key.allowed_course_ids IS NOT NULL AND array_length(v_key.allowed_course_ids, 1) > 0 AND NOT (v_course_id = ANY(v_key.allowed_course_ids)) THEN
            RETURN jsonb_build_object('ok', false, 'status', 403, 'error', 'API key is not authorized for this course_id');
        END IF;

        SELECT p.track_id::text INTO v_track_id
        FROM public.courses c
        LEFT JOIN public.phases p ON p.phase_id = c.phase_id
        WHERE c.course_id = v_course_id;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'status', 404, 'error', 'Course not found: ' || v_course_id);
        END IF;

        IF v_key.allowed_track_ids IS NOT NULL AND array_length(v_key.allowed_track_ids, 1) > 0 AND (v_track_id IS NULL OR NOT (v_track_id = ANY(v_key.allowed_track_ids))) THEN
            RETURN jsonb_build_object('ok', false, 'status', 403, 'error', 'API key is not authorized for this course track');
        END IF;

        SELECT jsonb_build_object(
            'course', jsonb_build_object(
                'course_id', c.course_id,
                'title', c.title,
                'description', c.description,
                'phase_id', c.phase_id,
                'phase_title', p.title,
                'track_id', p.track_id,
                'track_name', t.name,
                'will_learn', c.will_learn,
                'is_active', c.is_active
            ),
            'materials', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'content_id', m.content_id,
                        'order_index', m.order_index,
                        'title', m.title,
                        'type', m.type,
                        'video_id', m.video_id,
                        'direct_url', CASE
                            WHEN m.video_id IS NULL OR TRIM(m.video_id) = '' THEN NULL
                            WHEN m.video_id ~* '^https?://' THEN m.video_id
                            ELSE 'https://www.youtube.com/watch?v=' || m.video_id
                        END,
                        'duration', m.duration,
                        'ref_quiz_id', m.ref_quiz_id,
                        'ref_project_id', m.ref_project_id
                    ) ORDER BY COALESCE(m.order_index, 0) ASC, m.content_id ASC
                )
                FROM public.course_materials m
                WHERE m.course_id = c.course_id
            ), '[]'::jsonb),
            'documents', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', d.id,
                        'title', d.title,
                        'document_type', d.document_type,
                        'source_type', d.source_type,
                        'source_url', d.source_url,
                        'direct_url', CASE
                            WHEN d.source_url ~* '^https?://' THEN d.source_url
                            WHEN LOWER(COALESCE(d.source_type, '')) LIKE '%drive%' THEN 'https://drive.google.com/file/d/' || d.source_url || '/view'
                            ELSE d.source_url
                        END,
                        'lesson_id', d.lesson_id,
                        'course_id', d.course_id
                    ) ORDER BY COALESCE(d.order_index, 0) ASC
                )
                FROM public.curriculum_documents d
                WHERE d.course_id = c.course_id
                   OR d.lesson_id IN (SELECT content_id FROM public.course_materials WHERE course_id = c.course_id)
            ), '[]'::jsonb),
            'links', CASE WHEN v_links_table_exists THEN COALESCE((
                SELECT jsonb_agg(to_jsonb(cl) ORDER BY cl.order_index ASC)
                FROM public.curriculum_links cl
                WHERE (cl.target_type = 'course' AND cl.target_id = c.course_id)
                   OR (cl.target_type = 'content' AND cl.target_id IN (SELECT content_id FROM public.course_materials WHERE course_id = c.course_id))
            ), '[]'::jsonb) ELSE '[]'::jsonb END
        )
        INTO v_result
        FROM public.courses c
        LEFT JOIN public.phases p ON p.phase_id = c.phase_id
        LEFT JOIN public.tracks t ON t.id = p.track_id
        WHERE c.course_id = v_course_id;

        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', v_result);
    END IF;

    IF v_action = 'create_quiz' THEN
        IF TRIM(COALESCE(v_payload->'quiz'->>'title', v_payload->>'title', '')) = '' THEN
            RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Quiz title is required');
        END IF;

        IF v_payload->'questions' IS NULL OR jsonb_typeof(v_payload->'questions') <> 'array' OR jsonb_array_length(v_payload->'questions') = 0 THEN
            RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'At least one quiz question is required');
        END IF;

        -- Optional duplicate guard
        IF COALESCE((v_payload->>'skip_if_exists')::boolean, false) THEN
            SELECT quiz_id INTO v_existing_id
            FROM public.quizzes
            WHERE LOWER(TRIM(title)) = LOWER(TRIM(COALESCE(v_payload->'quiz'->>'title', v_payload->>'title')))
            LIMIT 1;
            IF v_existing_id IS NOT NULL THEN
                RETURN jsonb_build_object(
                    'ok', true,
                    'status', 200,
                    'data', jsonb_build_object('quiz_id', v_existing_id, 'skipped', true, 'reason', 'Quiz with identical title already exists')
                );
            END IF;
        END IF;

        INSERT INTO public.quizzes (
            title,
            description,
            passing_score,
            max_xp,
            attempts_allowed,
            questions_to_show,
            created_by
        )
        VALUES (
            TRIM(COALESCE(v_payload->'quiz'->>'title', v_payload->>'title')),
            COALESCE(v_payload->'quiz'->>'description', v_payload->>'description', ''),
            LEAST(100, GREATEST(0, COALESCE((v_payload->'quiz'->>'passing_score')::integer, (v_payload->>'passing_score')::integer, 50))),
            LEAST(5000, GREATEST(0, COALESCE((v_payload->'quiz'->>'max_xp')::integer, (v_payload->>'max_xp')::integer, 100))),
            LEAST(50, GREATEST(1, COALESCE((v_payload->'quiz'->>'attempts_allowed')::integer, (v_payload->>'attempts_allowed')::integer, 3))),
            LEAST(100, GREATEST(1, COALESCE((v_payload->'quiz'->>'questions_to_show')::smallint, (v_payload->>'questions_to_show')::smallint, jsonb_array_length(v_payload->'questions')::smallint))),
            v_actor
        )
        RETURNING quiz_id INTO v_quiz_id;

        FOR v_q IN SELECT * FROM jsonb_array_elements(v_payload->'questions')
        LOOP
            INSERT INTO public.quiz_questions (
                quiz_id,
                question_text,
                option_a,
                option_b,
                option_c,
                option_d,
                correct_answer,
                hint,
                created_by
            )
            VALUES (
                v_quiz_id,
                TRIM(COALESCE(v_q->>'question_text', '')),
                TRIM(COALESCE(v_q->>'option_a', '')),
                TRIM(COALESCE(v_q->>'option_b', '')),
                NULLIF(TRIM(COALESCE(v_q->>'option_c', '')), ''),
                NULLIF(TRIM(COALESCE(v_q->>'option_d', '')), ''),
                UPPER(LEFT(TRIM(COALESCE(v_q->>'correct_answer', 'A')), 1)),
                NULLIF(TRIM(COALESCE(v_q->>'hint', '')), ''),
                v_actor
            );
            v_q_count := v_q_count + 1;
        END LOOP;

        v_attached := public._agent_attach_targets('quiz', v_quiz_id, v_payload->'targets', v_actor);

        INSERT INTO public.agent_api_logs (key_id, key_name, action, target_type, target_id, status, summary, http_status)
        VALUES (
            v_key.id,
            v_key.name,
            'create_quiz',
            'quiz',
            v_quiz_id::text,
            'ok',
            'Created quiz "' || TRIM(COALESCE(v_payload->'quiz'->>'title', v_payload->>'title')) || '" (' || v_q_count || ' questions, ' || jsonb_array_length(v_attached) || ' targets)',
            201
        );

        RETURN jsonb_build_object(
            'ok', true,
            'status', 201,
            'data', jsonb_build_object(
                'quiz_id', v_quiz_id,
                'title', TRIM(COALESCE(v_payload->'quiz'->>'title', v_payload->>'title')),
                'questions_inserted', v_q_count,
                'attached_targets', v_attached
            )
        );
    END IF;

    IF v_action = 'create_project' THEN
        IF TRIM(COALESCE(v_payload->'project'->>'title', v_payload->>'title', '')) = '' THEN
            RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Project title is required');
        END IF;

        IF COALESCE((v_payload->>'skip_if_exists')::boolean, false) THEN
            SELECT id INTO v_existing_id
            FROM public.projects
            WHERE LOWER(TRIM(title)) = LOWER(TRIM(COALESCE(v_payload->'project'->>'title', v_payload->>'title')))
            LIMIT 1;
            IF v_existing_id IS NOT NULL THEN
                RETURN jsonb_build_object(
                    'ok', true,
                    'status', 200,
                    'data', jsonb_build_object('project_id', v_existing_id, 'skipped', true, 'reason', 'Project with identical title already exists')
                );
            END IF;
        END IF;

        v_req_url := NULLIF(TRIM(COALESCE(v_payload->'project'->>'requirements_url', v_payload->>'requirements_url', '')), '');
        IF v_req_url IS NULL AND jsonb_typeof(COALESCE(v_payload->'project'->'requirements_links', v_payload->'requirements_links')) = 'array' THEN
            v_req_url := COALESCE(v_payload->'project'->'requirements_links', v_payload->'requirements_links')::text;
        END IF;

        INSERT INTO public.projects (
            title,
            description,
            requirements_url,
            max_points,
            rubric_json,
            submission_method,
            created_by
        )
        VALUES (
            TRIM(COALESCE(v_payload->'project'->>'title', v_payload->>'title')),
            COALESCE(v_payload->'project'->>'description', v_payload->>'description', ''),
            v_req_url,
            LEAST(10000, GREATEST(0, COALESCE((v_payload->'project'->>'max_points')::integer, (v_payload->>'max_points')::integer, 100))),
            COALESCE(v_payload->'rubric', v_payload->'project'->'rubric_json', '[]'::jsonb),
            COALESCE(v_payload->'project'->>'submission_method', v_payload->>'submission_method', 'github_link'),
            v_actor
        )
        RETURNING id INTO v_project_id;

        v_attached := public._agent_attach_targets('project', v_project_id, v_payload->'targets', v_actor);

        INSERT INTO public.agent_api_logs (key_id, key_name, action, target_type, target_id, status, summary, http_status)
        VALUES (
            v_key.id,
            v_key.name,
            'create_project',
            'project',
            v_project_id::text,
            'ok',
            'Created project "' || TRIM(COALESCE(v_payload->'project'->>'title', v_payload->>'title')) || '" (' || jsonb_array_length(v_attached) || ' targets)',
            201
        );

        RETURN jsonb_build_object(
            'ok', true,
            'status', 201,
            'data', jsonb_build_object(
                'project_id', v_project_id,
                'title', TRIM(COALESCE(v_payload->'project'->>'title', v_payload->>'title')),
                'attached_targets', v_attached
            )
        );
    END IF;

    IF v_action = 'attach_links' THEN
        v_attached := public._agent_attach_targets(
            LOWER(TRIM(COALESCE(v_payload->>'item_type', ''))),
            (v_payload->>'item_id')::uuid,
            v_payload->'targets',
            v_actor
        );
        INSERT INTO public.agent_api_logs (key_id, key_name, action, target_type, target_id, status, summary, http_status)
        VALUES (v_key.id, v_key.name, 'attach_links', v_payload->>'item_type', v_payload->>'item_id', 'ok', 'Attached ' || jsonb_array_length(v_attached) || ' links', 200);
        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', jsonb_build_object('attached_targets', v_attached));
    END IF;

    IF v_action = 'detach_links' THEN
        IF v_links_table_exists THEN
            DELETE FROM public.curriculum_links
            WHERE item_type = LOWER(TRIM(COALESCE(v_payload->>'item_type', '')))
              AND item_id = (v_payload->>'item_id')::uuid
              AND (v_payload->>'target_type' IS NULL OR target_type = LOWER(TRIM(v_payload->>'target_type')))
              AND (v_payload->>'target_id' IS NULL OR target_id = TRIM(v_payload->>'target_id'));
        END IF;
        INSERT INTO public.agent_api_logs (key_id, key_name, action, target_type, target_id, status, summary, http_status)
        VALUES (v_key.id, v_key.name, 'detach_links', v_payload->>'item_type', v_payload->>'item_id', 'ok', 'Detached links', 200);
        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', jsonb_build_object('detached', true));
    END IF;

    IF v_action = 'delete_quiz' THEN
        v_quiz_id := (v_payload->>'quiz_id')::uuid;
        IF v_links_table_exists THEN
            DELETE FROM public.curriculum_links WHERE item_type = 'quiz' AND item_id = v_quiz_id;
        END IF;
        UPDATE public.course_materials SET ref_quiz_id = NULL WHERE ref_quiz_id = v_quiz_id;
        DELETE FROM public.quiz_questions WHERE quiz_id = v_quiz_id;
        DELETE FROM public.quizzes WHERE quiz_id = v_quiz_id;
        INSERT INTO public.agent_api_logs (key_id, key_name, action, target_type, target_id, status, summary, http_status)
        VALUES (v_key.id, v_key.name, 'delete_quiz', 'quiz', v_quiz_id::text, 'ok', 'Deleted quiz ' || v_quiz_id::text, 200);
        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', jsonb_build_object('deleted', true, 'quiz_id', v_quiz_id));
    END IF;

    IF v_action = 'delete_project' THEN
        v_project_id := (v_payload->>'project_id')::uuid;
        IF v_links_table_exists THEN
            DELETE FROM public.curriculum_links WHERE item_type = 'project' AND item_id = v_project_id;
        END IF;
        UPDATE public.course_materials SET ref_project_id = NULL WHERE ref_project_id = v_project_id;
        DELETE FROM public.projects WHERE id = v_project_id;
        INSERT INTO public.agent_api_logs (key_id, key_name, action, target_type, target_id, status, summary, http_status)
        VALUES (v_key.id, v_key.name, 'delete_project', 'project', v_project_id::text, 'ok', 'Deleted project ' || v_project_id::text, 200);
        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', jsonb_build_object('deleted', true, 'project_id', v_project_id));
    END IF;

    IF v_action = 'batch' THEN
        IF v_payload->'operations' IS NULL OR jsonb_typeof(v_payload->'operations') <> 'array' THEN
            RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'operations array is required for batch');
        END IF;
        FOR v_batch_item IN SELECT * FROM jsonb_array_elements(v_payload->'operations')
        LOOP
            v_sub_res := public.agent_api_dispatch(
                p_api_key,
                COALESCE(v_batch_item->>'action', ''),
                COALESCE(v_batch_item->'payload', '{}'::jsonb)
            );
            v_batch_results := v_batch_results || jsonb_build_array(v_sub_res);
        END LOOP;
        RETURN jsonb_build_object('ok', true, 'status', 200, 'data', jsonb_build_object('results', v_batch_results));
    END IF;

    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Unhandled action: ' || v_action);
END;
$$;

REVOKE ALL ON FUNCTION public.agent_api_dispatch(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.agent_api_dispatch(text, text, jsonb) TO anon, authenticated;
