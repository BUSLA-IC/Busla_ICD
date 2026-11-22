-- ============================================================================
-- ZDC LMS - SQUAD PROJECTS & MEMBER TASK MANAGEMENT SCHEMA
-- Execute this script in your Supabase SQL Editor to enable Squad Projects.
-- ============================================================================

-- 1. Helper function to check team leadership cleanly inside RLS
CREATE OR REPLACE FUNCTION public.is_squad_leader(target_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.teams t
        WHERE t.id = target_team_id
          AND t.leader_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.team_id = target_team_id
          AND lower(coalesce(p.role, '')) = 'leader'
    );
$$;

-- Helper function to check team membership cleanly inside RLS
CREATE OR REPLACE FUNCTION public.is_squad_member(target_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.team_id = target_team_id
    )
    OR public.is_squad_leader(target_team_id);
$$;

-- 2. Squad Projects Table
CREATE TABLE IF NOT EXISTS public.squad_projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    title text NOT NULL,
    description text DEFAULT ''::text,
    status text NOT NULL DEFAULT 'active'::text CHECK (status IN ('active', 'paused', 'completed')),
    resources jsonb NOT NULL DEFAULT '[]'::jsonb,
    due_date timestamp with time zone,
    closed_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_squad_projects_team_id ON public.squad_projects(team_id);
CREATE INDEX IF NOT EXISTS idx_squad_projects_status ON public.squad_projects(status);

-- 3. Squad Project Tasks Table
CREATE TABLE IF NOT EXISTS public.squad_project_tasks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES public.squad_projects(id) ON DELETE CASCADE,
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    assigned_to uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    title text NOT NULL,
    description text DEFAULT ''::text,
    resources jsonb NOT NULL DEFAULT '[]'::jsonb,
    priority text NOT NULL DEFAULT 'medium'::text CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    status text NOT NULL DEFAULT 'todo'::text CHECK (status IN ('todo', 'in_progress', 'in_review', 'revision_requested', 'completed')),
    due_date timestamp with time zone,
    submission_link text,
    submission_notes text,
    submitted_at timestamp with time zone,
    review_feedback text,
    reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_squad_project_tasks_project_id ON public.squad_project_tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_squad_project_tasks_team_id ON public.squad_project_tasks(team_id);
CREATE INDEX IF NOT EXISTS idx_squad_project_tasks_assigned_to ON public.squad_project_tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_squad_project_tasks_due_date ON public.squad_project_tasks(due_date);

-- 4. Enable Row Level Security
ALTER TABLE public.squad_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squad_project_tasks ENABLE ROW LEVEL SECURITY;

-- 5. RLS Policies for squad_projects
DROP POLICY IF EXISTS "Squad members can view team projects" ON public.squad_projects;
CREATE POLICY "Squad members can view team projects"
    ON public.squad_projects FOR SELECT TO authenticated
    USING (public.is_squad_member(team_id) OR public.is_admin());

DROP POLICY IF EXISTS "Squad leaders can insert team projects" ON public.squad_projects;
CREATE POLICY "Squad leaders can insert team projects"
    ON public.squad_projects FOR INSERT TO authenticated
    WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());

DROP POLICY IF EXISTS "Squad leaders can update team projects" ON public.squad_projects;
CREATE POLICY "Squad leaders can update team projects"
    ON public.squad_projects FOR UPDATE TO authenticated
    USING (public.is_squad_leader(team_id) OR public.is_admin())
    WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());

DROP POLICY IF EXISTS "Squad leaders can delete team projects" ON public.squad_projects;
CREATE POLICY "Squad leaders can delete team projects"
    ON public.squad_projects FOR DELETE TO authenticated
    USING (public.is_squad_leader(team_id) OR public.is_admin());

-- 6. RLS Policies for squad_project_tasks
DROP POLICY IF EXISTS "Squad members can view team project tasks" ON public.squad_project_tasks;
CREATE POLICY "Squad members can view team project tasks"
    ON public.squad_project_tasks FOR SELECT TO authenticated
    USING (public.is_squad_member(team_id) OR public.is_admin());

DROP POLICY IF EXISTS "Squad leaders can insert project tasks" ON public.squad_project_tasks;
CREATE POLICY "Squad leaders can insert project tasks"
    ON public.squad_project_tasks FOR INSERT TO authenticated
    WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());

DROP POLICY IF EXISTS "Squad leaders can update any team project task" ON public.squad_project_tasks;
CREATE POLICY "Squad leaders can update any team project task"
    ON public.squad_project_tasks FOR UPDATE TO authenticated
    USING (public.is_squad_leader(team_id) OR public.is_admin())
    WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());

DROP POLICY IF EXISTS "Assigned squad member can update own task submission" ON public.squad_project_tasks;
CREATE POLICY "Assigned squad member can update own task submission"
    ON public.squad_project_tasks FOR UPDATE TO authenticated
    USING (assigned_to = auth.uid() AND public.is_squad_member(team_id))
    WITH CHECK (assigned_to = auth.uid() AND public.is_squad_member(team_id));

DROP POLICY IF EXISTS "Squad leaders can delete project tasks" ON public.squad_project_tasks;
CREATE POLICY "Squad leaders can delete project tasks"
    ON public.squad_project_tasks FOR DELETE TO authenticated
    USING (public.is_squad_leader(team_id) OR public.is_admin());

-- 7. Automatic updated_at Trigger
CREATE OR REPLACE FUNCTION public.touch_squad_projects_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_squad_projects_updated_at ON public.squad_projects;
CREATE TRIGGER trg_squad_projects_updated_at
    BEFORE UPDATE ON public.squad_projects
    FOR EACH ROW EXECUTE FUNCTION public.touch_squad_projects_updated_at();

DROP TRIGGER IF EXISTS trg_squad_project_tasks_updated_at ON public.squad_project_tasks;
CREATE TRIGGER trg_squad_project_tasks_updated_at
    BEFORE UPDATE ON public.squad_project_tasks
    FOR EACH ROW EXECUTE FUNCTION public.touch_squad_projects_updated_at();
