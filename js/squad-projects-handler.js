// js/squad-projects-handler.js
// Unified controller & UI for Squad Projects, Project Resources, Member Task Assignment,
// Deadlines/Overdue Alerts, Member Submissions & Leader Progress Review.

import {
    PROJECT_STATUSES,
    TASK_PRIORITIES,
    RESOURCE_CATEGORIES,
    escapeProjectHtml,
    sanitizeResourceUrl,
    normalizeResourcesList,
    getResourceCategoryMeta,
    getProjectStatusMeta,
    getEffectiveTaskState,
    getTaskStatusMeta,
    getPriorityMeta,
    formatDeadlineInfo,
    computeProjectProgress,
    filterProjects,
    filterProjectTasks,
    validateProjectPayload,
    validateProjectTaskPayload,
    validateSubmissionPayload,
    toLocalDateTimeInputValue
} from './squad-projects-core.js';

const SCHEMA_SQL_SNIPPET = `-- Run in Supabase SQL Editor (also saved at docs/create_squad_projects_schema.sql)
CREATE OR REPLACE FUNCTION public.is_squad_leader(target_team_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.teams t WHERE t.id = target_team_id AND t.leader_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.team_id = target_team_id AND lower(coalesce(p.role, '')) = 'leader');
$$;

CREATE OR REPLACE FUNCTION public.is_squad_member(target_team_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.team_id = target_team_id)
    OR public.is_squad_leader(target_team_id);
$$;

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

ALTER TABLE public.squad_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squad_project_tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Squad members can view team projects" ON public.squad_projects FOR SELECT TO authenticated USING (public.is_squad_member(team_id) OR public.is_admin());
CREATE POLICY "Squad leaders can insert team projects" ON public.squad_projects FOR INSERT TO authenticated WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());
CREATE POLICY "Squad leaders can update team projects" ON public.squad_projects FOR UPDATE TO authenticated USING (public.is_squad_leader(team_id) OR public.is_admin()) WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());
CREATE POLICY "Squad leaders can delete team projects" ON public.squad_projects FOR DELETE TO authenticated USING (public.is_squad_leader(team_id) OR public.is_admin());

CREATE POLICY "Squad members can view team project tasks" ON public.squad_project_tasks FOR SELECT TO authenticated USING (public.is_squad_member(team_id) OR public.is_admin());
CREATE POLICY "Squad leaders can insert project tasks" ON public.squad_project_tasks FOR INSERT TO authenticated WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());
CREATE POLICY "Squad leaders can update any team project task" ON public.squad_project_tasks FOR UPDATE TO authenticated USING (public.is_squad_leader(team_id) OR public.is_admin()) WITH CHECK (public.is_squad_leader(team_id) OR public.is_admin());
CREATE POLICY "Assigned squad member can update own task submission" ON public.squad_project_tasks FOR UPDATE TO authenticated USING (assigned_to = auth.uid() AND public.is_squad_member(team_id)) WITH CHECK (assigned_to = auth.uid() AND public.is_squad_member(team_id));
CREATE POLICY "Squad leaders can delete project tasks" ON public.squad_project_tasks FOR DELETE TO authenticated USING (public.is_squad_leader(team_id) OR public.is_admin());`;

const state = {
    initialized: false,
    role: 'student',
    supabase: null,
    user: null,
    userData: null,
    team: null,
    members: [],
    projects: [],
    tasks: [],
    loading: false,
    schemaMissing: false,
    errorMessage: '',
    selectedProjectId: null,
    projectStatusFilter: 'all',
    taskStatusFilter: 'all',
    taskAssigneeFilter: 'all',
    taskSearch: '',
    studentViewMode: 'my_tasks', // 'my_tasks' | 'projects'
    modalsMounted: false,
    editingProjectId: null,
    editingTaskId: null,
    reviewingTaskId: null,
    submittingTaskId: null,
    confirmDeleteProjectId: null,
    confirmDeleteTaskId: null
};

function notify(msg, type = 'info') {
    if (typeof window.showToast === 'function') {
        window.showToast(msg, type);
    }
}

function isMissingSchemaError(err) {
    if (!err) return false;
    const code = String(err.code || '').toUpperCase();
    const message = String(err.message || err.details || '').toLowerCase();
    return (
        code === '42P01' ||
        code === 'PGRST205' ||
        message.includes('squad_projects') && message.includes('schema cache') ||
        message.includes('does not exist')
    );
}

function isLeaderRole() {
    if (state.role === 'leader') return true;
    const uid = state.user?.id;
    return Boolean(uid && state.team?.leader_id && state.team.leader_id === uid);
}

function getMemberById(uid) {
    if (!uid) return null;
    return state.members.find((m) => String(m.id) === String(uid)) || null;
}

function resolveAvatar(avatarUrl) {
    if (!avatarUrl || typeof avatarUrl !== 'string') {
        return '../assets/icons/zdc-icon-192.png';
    }
    const clean = avatarUrl.trim();
    if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('../') || clean.startsWith('/')) {
        return escapeProjectHtml(clean);
    }
    return '../assets/icons/zdc-icon-192.png';
}

function confirmAction(title, message, onConfirm) {
    if (typeof window.openConfirmModal === 'function') {
        window.openConfirmModal(title, message, onConfirm);
        return;
    }
    onConfirm();
}

export async function initSquadProjects({ role, supabase, team, user, userData } = {}) {
    state.role = role === 'leader' ? 'leader' : 'student';
    if (supabase) state.supabase = supabase;
    if (team !== undefined) state.team = team;
    if (user !== undefined) state.user = user;
    if (userData !== undefined) state.userData = userData;
    state.initialized = true;

    ensureModalsMounted();
    await loadSquadProjectsData();
}

export async function loadSquadProjectsData() {
    const teamId = state.team?.id || state.team?.team_id || state.userData?.team_id;
    if (!state.supabase || !teamId) {
        state.projects = [];
        state.tasks = [];
        state.members = [];
        renderSquadProjectsWorkspace();
        renderOverviewProjectsCallout();
        return;
    }

    state.loading = true;
    state.errorMessage = '';
    renderSquadProjectsWorkspace();

    try {
        const [membersRes, projectsRes, tasksRes] = await Promise.all([
            state.supabase
                .from('profiles')
                .select('id, full_name, avatar_url, role, total_xp')
                .eq('team_id', teamId)
                .order('full_name', { ascending: true }),
            state.supabase
                .from('squad_projects')
                .select('*')
                .eq('team_id', teamId)
                .order('created_at', { ascending: false }),
            state.supabase
                .from('squad_project_tasks')
                .select('*')
                .eq('team_id', teamId)
                .order('due_date', { ascending: true, nullsFirst: false })
        ]);

        if (projectsRes.error) {
            if (isMissingSchemaError(projectsRes.error)) {
                state.schemaMissing = true;
                state.loading = false;
                renderSquadProjectsWorkspace();
                return;
            }
            throw projectsRes.error;
        }
        if (tasksRes.error) {
            if (isMissingSchemaError(tasksRes.error)) {
                state.schemaMissing = true;
                state.loading = false;
                renderSquadProjectsWorkspace();
                return;
            }
            throw tasksRes.error;
        }

        state.schemaMissing = false;
        state.members = membersRes.data || [];
        state.projects = (projectsRes.data || []).map((p) => ({
            ...p,
            resources: normalizeResourcesList(Array.isArray(p.resources) ? p.resources : [])
        }));

        const memberNameMap = new Map(state.members.map((m) => [String(m.id), m.full_name || 'Member']));
        state.tasks = (tasksRes.data || []).map((t) => ({
            ...t,
            assignee_name: memberNameMap.get(String(t.assigned_to)) || 'Squad Member',
            resources: normalizeResourcesList(Array.isArray(t.resources) ? t.resources : [])
        }));

        // Maintain selected project gracefully
        const existingSelected = state.projects.find((p) => String(p.id) === String(state.selectedProjectId));
        if (!existingSelected) {
            const ordered = filterProjects(state.projects, 'all');
            state.selectedProjectId = ordered[0]?.id || null;
        }
    } catch (err) {
        console.error('Squad Projects load error:', err);
        state.errorMessage = err?.message || 'Unable to load squad projects.';
    } finally {
        state.loading = false;
        renderSquadProjectsWorkspace();
        renderOverviewProjectsCallout();
    }
}

export function renderOverviewProjectsCallout() {
    const slot = document.getElementById('overview-projects-callout');
    if (!slot) return;

    if (state.schemaMissing || !state.team?.id) {
        slot.innerHTML = '';
        slot.classList.add('hidden');
        return;
    }

    const now = new Date();
    const activeProjects = state.projects.filter((p) => p.status === 'active');

    if (isLeaderRole()) {
        const pendingReview = state.tasks.filter((t) => t.status === 'in_review').length;
        const overdue = state.tasks.filter((t) => getEffectiveTaskState(t, now).isOverdue).length;
        if (activeProjects.length === 0 && pendingReview === 0 && overdue === 0) {
            slot.innerHTML = '';
            slot.classList.add('hidden');
            return;
        }

        slot.classList.remove('hidden');
        slot.innerHTML = `
            <div class="bg-b-surface border border-b-border rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="flex items-center gap-3 min-w-0">
                    <span class="w-10 h-10 rounded-xl bg-b-surface-card border border-b-border text-b-primary flex items-center justify-center shrink-0">
                        <i class="fas fa-folder-open text-sm"></i>
                    </span>
                    <div class="min-w-0">
                        <p class="text-xs sm:text-sm font-bold text-white truncate">Squad Projects Workspace</p>
                        <p class="text-[11px] sm:text-xs text-b-muted mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span>${activeProjects.length} active project${activeProjects.length === 1 ? '' : 's'}</span>
                            ${pendingReview > 0 ? `<span class="text-white font-semibold">&bull; ${pendingReview} waiting review</span>` : ''}
                            ${overdue > 0 ? `<span class="text-white font-semibold">&bull; ${overdue} overdue</span>` : ''}
                        </p>
                    </div>
                </div>
                <button type="button" onclick="window.switchTab && window.switchTab('projects')" class="px-4 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors">
                    <span>Manage Projects</span>
                    <i class="fas fa-arrow-right text-[10px]"></i>
                </button>
            </div>
        `;
        return;
    }

    // Student overview callout: highlight ONLY tasks assigned to this student
    const myTasks = state.tasks.filter((t) => String(t.assigned_to) === String(state.user?.id));
    const myPending = myTasks.filter((t) => t.status !== 'completed');
    const myOverdue = myPending.filter((t) => getEffectiveTaskState(t, now).isOverdue);
    const myRevision = myPending.filter((t) => t.status === 'revision_requested');

    if (myPending.length === 0 && activeProjects.length === 0) {
        slot.innerHTML = '';
        slot.classList.add('hidden');
        return;
    }

    slot.classList.remove('hidden');
    slot.innerHTML = `
        <div class="bg-b-surface border ${myOverdue.length > 0 ? 'border-b-primary/60' : 'border-b-border'} rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
                <span class="w-10 h-10 rounded-xl bg-b-surface-card border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-diagram-project text-sm"></i>
                </span>
                <div class="min-w-0">
                    <p class="text-xs sm:text-sm font-bold text-white truncate">My Squad Project Tasks</p>
                    <p class="text-[11px] sm:text-xs text-b-muted mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span>${myPending.length} pending task${myPending.length === 1 ? '' : 's'}</span>
                        ${myOverdue.length > 0 ? `<span class="text-white font-semibold">&bull; ${myOverdue.length} overdue</span>` : ''}
                        ${myRevision.length > 0 ? `<span class="text-white font-semibold">&bull; ${myRevision.length} revision requested</span>` : ''}
                    </p>
                </div>
            </div>
            <button type="button" onclick="window.switchTab && window.switchTab('projects')" class="px-4 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors">
                <span>Open My Projects</span>
                <i class="fas fa-arrow-right text-[10px]"></i>
            </button>
        </div>
    `;
}

export function renderSquadProjectsWorkspace() {
    const root = document.getElementById('projects-workspace-root');
    if (!root) return;

    const teamId = state.team?.id || state.team?.team_id || state.userData?.team_id;
    if (!teamId) {
        root.innerHTML = `
            <div class="bg-b-surface border border-b-border rounded-2xl p-8 text-center max-w-xl mx-auto">
                <div class="w-14 h-14 rounded-2xl bg-b-surface-card border border-b-border text-b-muted flex items-center justify-center mx-auto mb-4">
                    <i class="fas fa-users-slash text-xl"></i>
                </div>
                <h3 class="text-lg font-bold text-white mb-2">Join a Squad First</h3>
                <p class="text-xs sm:text-sm text-b-muted">You need to belong to an active squad before viewing squad projects and assigned tasks.</p>
            </div>
        `;
        return;
    }

    if (state.loading && state.projects.length === 0 && !state.schemaMissing) {
        root.innerHTML = `
            <div class="bg-b-surface border border-b-border rounded-2xl p-12 text-center">
                <i class="fas fa-spinner fa-spin text-b-primary text-2xl mb-3"></i>
                <p class="text-xs text-b-muted">Loading squad projects workspace...</p>
            </div>
        `;
        return;
    }

    if (state.schemaMissing) {
        root.innerHTML = renderSchemaSetupState();
        return;
    }

    if (state.errorMessage) {
        root.innerHTML = `
            <div class="bg-b-surface border border-b-border rounded-2xl p-6 text-center space-y-3">
                <i class="fas fa-triangle-exclamation text-b-primary text-2xl"></i>
                <p class="text-sm font-bold text-white">${escapeProjectHtml(state.errorMessage)}</p>
                <button type="button" onclick="window.zdcProjects.refresh()" class="px-4 py-2 rounded-xl bg-b-primary text-b-bg text-xs font-bold">
                    Retry
                </button>
            </div>
        `;
        return;
    }

    root.innerHTML = isLeaderRole() ? renderLeaderWorkspace() : renderStudentWorkspace();
}

function renderSchemaSetupState() {
    const canManage = isLeaderRole();
    return `
        <div class="bg-b-surface border border-b-border rounded-2xl p-5 sm:p-7 max-w-3xl mx-auto space-y-4">
            <div class="flex items-start gap-3.5">
                <span class="w-11 h-11 rounded-xl bg-b-surface-card border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-database text-base"></i>
                </span>
                <div>
                    <h3 class="text-base sm:text-lg font-bold text-white">Database Setup Required for Squad Projects</h3>
                    <p class="text-xs sm:text-sm text-b-muted mt-1 leading-relaxed">
                        The <code class="px-1.5 py-0.5 rounded bg-b-bg border border-b-border text-white font-mono text-[11px]">squad_projects</code> and
                        <code class="px-1.5 py-0.5 rounded bg-b-bg border border-b-border text-white font-mono text-[11px]">squad_project_tasks</code> tables
                        haven't been initialized in Supabase yet.
                        ${canManage ? 'Run the SQL migration file in your Supabase SQL Editor, then click Check Again.' : 'Ask your squad admin or leader to run the setup SQL migration.'}
                    </p>
                </div>
            </div>
            ${canManage ? `
                <div class="flex flex-wrap items-center gap-2.5 pt-1">
                    <button type="button" onclick="window.zdcProjects.copySchemaSql()" class="px-4 py-2.5 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center gap-2 transition-colors">
                        <i class="fas fa-copy"></i>
                        <span>Copy SQL Setup Script</span>
                    </button>
                    <button type="button" onclick="window.zdcProjects.refresh()" class="px-4 py-2.5 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors">
                        <i class="fas fa-rotate-right"></i>
                        <span>Check Again</span>
                    </button>
                </div>
            ` : ''}
        </div>
    `;
}

function renderLeaderWorkspace() {
    const now = new Date();
    const overallProgress = computeProjectProgress(state.tasks, state.members, now);
    const activeProjectsCount = state.projects.filter((p) => p.status === 'active').length;
    const pausedProjectsCount = state.projects.filter((p) => p.status === 'paused').length;
    const closedProjectsCount = state.projects.filter((p) => p.status === 'completed').length;

    const filteredProjects = filterProjects(state.projects, state.projectStatusFilter);
    const selectedProject =
        state.projects.find((p) => String(p.id) === String(state.selectedProjectId)) ||
        filteredProjects[0] ||
        null;

    if (selectedProject && String(state.selectedProjectId) !== String(selectedProject.id)) {
        state.selectedProjectId = selectedProject.id;
    }

    const projectFilterChips = [
        { key: 'all', label: `All (${state.projects.length})` },
        { key: 'active', label: `Active (${activeProjectsCount})` },
        { key: 'paused', label: `Paused (${pausedProjectsCount})` },
        { key: 'completed', label: `Closed (${closedProjectsCount})` }
    ];

    const projectCardsHtml = filteredProjects.length > 0
        ? `
            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                ${filteredProjects.map((proj) => renderLeaderProjectCard(proj, selectedProject?.id === proj.id, now)).join('')}
            </div>
        `
        : `
            <div class="bg-b-surface border border-b-border rounded-2xl p-8 text-center">
                <div class="w-12 h-12 rounded-2xl bg-b-surface-card border border-b-border text-b-muted flex items-center justify-center mx-auto mb-3">
                    <i class="fas fa-folder-plus text-lg"></i>
                </div>
                <p class="text-sm font-bold text-white">No projects match this filter</p>
                <p class="text-xs text-b-muted mt-1 mb-4">Create a structured squad project with reference links, tasks, and member deadlines.</p>
                <button type="button" onclick="window.zdcProjects.openProjectModal()" class="px-4 py-2.5 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center gap-2 transition-colors">
                    <i class="fas fa-plus"></i>
                    <span>Create First Project</span>
                </button>
            </div>
        `;

    return `
        <div class="space-y-5">
            <!-- Header & KPI Strip -->
            <div class="bg-b-surface border border-b-border rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div class="flex items-start sm:items-center gap-3.5">
                    <span class="w-11 h-11 rounded-xl bg-b-primary text-b-bg flex items-center justify-center shrink-0">
                        <i class="fas fa-folder-open text-base"></i>
                    </span>
                    <div>
                        <h2 class="text-lg sm:text-xl font-bold text-white tracking-tight">Squad Projects & Task Board</h2>
                        <p class="text-xs text-b-muted mt-0.5">Run multiple projects, organize reference links, assign member tasks with deadlines & review progress.</p>
                    </div>
                </div>
                <div class="flex flex-wrap items-center gap-2 shrink-0">
                    <button type="button" onclick="window.zdcProjects.refresh()" class="px-3.5 py-2.5 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-b-text text-xs font-semibold inline-flex items-center gap-1.5 transition-colors" title="Refresh projects">
                        <i class="fas fa-rotate-right ${state.loading ? 'fa-spin' : ''}"></i>
                        <span class="hidden sm:inline">Refresh</span>
                    </button>
                    <button type="button" onclick="window.zdcProjects.openProjectModal()" class="px-4 py-2.5 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors">
                        <i class="fas fa-plus"></i>
                        <span>New Project</span>
                    </button>
                </div>
            </div>

            <!-- KPI Metrics -->
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div class="bg-b-surface border border-b-border rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">Active Projects</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${activeProjectsCount}</p>
                    <p class="text-[11px] text-b-muted mt-0.5">${pausedProjectsCount} paused &bull; ${closedProjectsCount} closed</p>
                </div>
                <div class="bg-b-surface border border-b-border rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">Tasks Completion</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${overallProgress.completionPercent}%</p>
                    <p class="text-[11px] text-b-muted mt-0.5">${overallProgress.completed} of ${overallProgress.total} completed</p>
                </div>
                <div class="bg-b-surface border border-b-border rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">Needs Review</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${overallProgress.inReview}</p>
                    <p class="text-[11px] text-b-muted mt-0.5">Submitted by members</p>
                </div>
                <div class="bg-b-surface border ${overallProgress.overdue > 0 ? 'border-b-primary/60' : 'border-b-border'} rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">Overdue Tasks</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${overallProgress.overdue}</p>
                    <p class="text-[11px] text-b-muted mt-0.5">${overallProgress.overdue > 0 ? 'Past deadline & pending' : 'All deadlines on track'}</p>
                </div>
            </div>

            <!-- Project Status Filter Strip -->
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
                    ${projectFilterChips.map((chip) => {
                        const active = state.projectStatusFilter === chip.key;
                        return `
                            <button type="button" onclick="window.zdcProjects.setProjectFilter('${chip.key}')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${active ? 'bg-b-primary text-b-bg border-b-primary' : 'bg-b-surface text-b-muted hover:text-white border-b-border'}">
                                ${escapeProjectHtml(chip.label)}
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>

            <!-- Projects Switcher Grid -->
            ${projectCardsHtml}

            <!-- Selected Project Detail Workspace -->
            ${selectedProject ? renderLeaderSelectedProjectPanel(selectedProject, now) : ''}
        </div>
    `;
}

function renderLeaderProjectCard(project, isSelected, now) {
    const statusMeta = getProjectStatusMeta(project.status);
    const projectTasks = state.tasks.filter((t) => String(t.project_id) === String(project.id));
    const stats = computeProjectProgress(projectTasks, state.members, now);
    const deadline = formatDeadlineInfo(project.due_date, project.status === 'completed' ? 'completed' : 'todo', now);

    return `
        <div onclick="window.zdcProjects.selectProject('${escapeProjectHtml(project.id)}')" class="cursor-pointer bg-b-surface rounded-2xl p-4 border transition-all flex flex-col justify-between gap-3.5 ${isSelected ? 'border-b-primary ring-1 ring-b-primary/30' : 'border-b-border hover:border-white/30'}">
            <div class="space-y-2">
                <div class="flex items-start justify-between gap-2">
                    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${statusMeta.badgeClass}">
                        <i class="fas ${statusMeta.icon} text-[10px]"></i>
                        <span>${statusMeta.label}</span>
                    </span>
                    <div class="flex items-center gap-1" onclick="event.stopPropagation()">
                        ${project.status === 'active' ? `
                            <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'paused')" class="w-7 h-7 rounded-lg bg-b-surface-card hover:bg-b-border border border-b-border text-b-muted hover:text-white flex items-center justify-center text-[11px]" title="Pause project">
                                <i class="fas fa-pause"></i>
                            </button>
                            <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'completed')" class="w-7 h-7 rounded-lg bg-b-surface-card hover:bg-b-border border border-b-border text-b-muted hover:text-white flex items-center justify-center text-[11px]" title="Close / complete project">
                                <i class="fas fa-lock"></i>
                            </button>
                        ` : project.status === 'paused' ? `
                            <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'active')" class="w-7 h-7 rounded-lg bg-b-primary text-b-bg flex items-center justify-center text-[11px]" title="Resume project">
                                <i class="fas fa-play"></i>
                            </button>
                            <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'completed')" class="w-7 h-7 rounded-lg bg-b-surface-card hover:bg-b-border border border-b-border text-b-muted hover:text-white flex items-center justify-center text-[11px]" title="Close project">
                                <i class="fas fa-lock"></i>
                            </button>
                        ` : `
                            <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'active')" class="w-7 h-7 rounded-lg bg-b-surface-card hover:bg-b-border border border-b-border text-b-muted hover:text-white flex items-center justify-center text-[11px]" title="Reopen project">
                                <i class="fas fa-unlock"></i>
                            </button>
                        `}
                        <button type="button" onclick="window.zdcProjects.openProjectModal('${escapeProjectHtml(project.id)}')" class="w-7 h-7 rounded-lg bg-b-surface-card hover:bg-b-border border border-b-border text-b-muted hover:text-white flex items-center justify-center text-[11px]" title="Edit project">
                            <i class="fas fa-pen"></i>
                        </button>
                    </div>
                </div>
                <h3 class="text-sm sm:text-base font-bold text-white leading-snug line-clamp-2" dir="auto">${escapeProjectHtml(project.title)}</h3>
                ${project.description ? `<p class="text-xs text-b-muted line-clamp-2" dir="auto">${escapeProjectHtml(project.description)}</p>` : ''}
            </div>

            <div class="space-y-2 pt-2 border-t border-b-border">
                <div class="flex items-center justify-between text-[11px]">
                    <span class="text-b-muted font-medium">${stats.completed}/${stats.total} tasks</span>
                    <span class="font-mono font-bold text-white">${stats.completionPercent}%</span>
                </div>
                <div class="h-1.5 w-full rounded-full bg-b-bg overflow-hidden border border-b-border">
                    <div class="h-full bg-b-primary transition-all duration-300" style="width: ${stats.completionPercent}%"></div>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-b-muted pt-0.5">
                    <span><i class="fas fa-link mr-1"></i>${project.resources.length} resource${project.resources.length === 1 ? '' : 's'}</span>
                    <div class="flex items-center gap-2">
                        ${stats.overdue > 0 ? `<span class="px-1.5 py-0.5 rounded bg-b-surface-card border border-b-primary/60 text-white font-semibold">${stats.overdue} overdue</span>` : ''}
                        ${stats.inReview > 0 ? `<span class="px-1.5 py-0.5 rounded bg-b-surface-card border border-b-border text-white font-semibold">${stats.inReview} review</span>` : ''}
                        ${deadline.hasDeadline && stats.overdue === 0 ? `<span>${escapeProjectHtml(deadline.dateText)}</span>` : ''}
                    </div>
                </div>
            </div>
        </div>
    `;
}

function renderLeaderSelectedProjectPanel(project, now) {
    const statusMeta = getProjectStatusMeta(project.status);
    const allProjectTasks = state.tasks.filter((t) => String(t.project_id) === String(project.id));
    const progress = computeProjectProgress(allProjectTasks, state.members, now);
    const filteredTasks = filterProjectTasks(allProjectTasks, {
        projectId: project.id,
        assigneeId: state.taskAssigneeFilter,
        statusFilter: state.taskStatusFilter,
        search: state.taskSearch,
        now
    });

    const isProjectClosed = project.status === 'completed';

    return `
        <div class="bg-b-surface border border-b-border rounded-2xl p-4 sm:p-6 space-y-6">
            <!-- Selected Project Header -->
            <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-5 border-b border-b-border">
                <div class="space-y-2 min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${statusMeta.badgeClass}">
                            <i class="fas ${statusMeta.icon} text-[10px]"></i>
                            <span>${statusMeta.label} Project</span>
                        </span>
                        <span class="text-xs font-mono text-b-muted">${progress.completionPercent}% complete (${progress.completed}/${progress.total})</span>
                        ${project.due_date ? `<span class="text-xs text-b-muted">&bull; Target: ${escapeProjectHtml(formatDeadlineInfo(project.due_date, project.status === 'completed' ? 'completed' : 'todo', now).dateText)}</span>` : ''}
                    </div>
                    <h3 class="text-lg sm:text-2xl font-bold text-white tracking-tight" dir="auto">${escapeProjectHtml(project.title)}</h3>
                    ${project.description ? `<p class="text-xs sm:text-sm text-b-muted leading-relaxed whitespace-pre-line" dir="auto">${escapeProjectHtml(project.description)}</p>` : `<p class="text-xs text-b-dim italic">No project summary added yet.</p>`}
                </div>

                <div class="flex flex-wrap items-center gap-2 shrink-0">
                    ${project.status === 'active' ? `
                        <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'paused')" class="px-3.5 py-2 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-semibold inline-flex items-center gap-1.5">
                            <i class="fas fa-pause"></i><span>Pause</span>
                        </button>
                        <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'completed')" class="px-3.5 py-2 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-semibold inline-flex items-center gap-1.5">
                            <i class="fas fa-lock"></i><span>Close Project</span>
                        </button>
                    ` : project.status === 'paused' ? `
                        <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'active')" class="px-3.5 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center gap-1.5">
                            <i class="fas fa-play"></i><span>Resume</span>
                        </button>
                        <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'completed')" class="px-3.5 py-2 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-semibold inline-flex items-center gap-1.5">
                            <i class="fas fa-lock"></i><span>Close Project</span>
                        </button>
                    ` : `
                        <button type="button" onclick="window.zdcProjects.changeProjectStatus('${escapeProjectHtml(project.id)}', 'active')" class="px-3.5 py-2 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-semibold inline-flex items-center gap-1.5">
                            <i class="fas fa-unlock"></i><span>Reopen Project</span>
                        </button>
                    `}
                    <button type="button" onclick="window.zdcProjects.openProjectModal('${escapeProjectHtml(project.id)}')" class="px-3.5 py-2 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-semibold inline-flex items-center gap-1.5">
                        <i class="fas fa-pen"></i><span>Edit</span>
                    </button>
                    <button type="button" onclick="window.zdcProjects.deleteProject('${escapeProjectHtml(project.id)}')" class="px-3 py-2 rounded-xl bg-b-bg hover:bg-b-surface-card border border-b-border text-b-muted hover:text-white text-xs font-semibold inline-flex items-center gap-1.5" title="Delete project">
                        <i class="fas fa-trash"></i>
                    </button>
                    <button type="button" onclick="window.zdcProjects.openTaskModal(null, '${escapeProjectHtml(project.id)}')" ${isProjectClosed ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-b-primary hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed text-b-bg text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
                        <i class="fas fa-plus"></i><span>Create Task</span>
                    </button>
                </div>
            </div>

            <!-- Organized Project Resources Section -->
            <div class="space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h4 class="text-sm font-bold text-white flex items-center gap-2">
                        <i class="fas fa-folder-tree text-b-primary text-xs"></i>
                        <span>Project Resources & Links (${project.resources.length})</span>
                    </h4>
                    <button type="button" onclick="window.zdcProjects.openProjectModal('${escapeProjectHtml(project.id)}', true)" class="px-3 py-1.5 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-xs font-semibold text-white inline-flex items-center gap-1.5">
                        <i class="fas fa-plus text-[10px]"></i><span>Add Resource</span>
                    </button>
                </div>
                ${renderResourcesGrid(project.resources)}
            </div>

            <!-- Per-Member Progress Breakdown -->
            <div class="space-y-3 pt-2 border-t border-b-border">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h4 class="text-sm font-bold text-white flex items-center gap-2">
                        <i class="fas fa-users-viewfinder text-b-primary text-xs"></i>
                        <span>Member Progress & Completion</span>
                    </h4>
                    ${state.taskAssigneeFilter !== 'all' ? `
                        <button type="button" onclick="window.zdcProjects.setTaskAssigneeFilter('all')" class="text-xs font-semibold text-b-primary hover:text-white underline">
                            Clear member filter
                        </button>
                    ` : `<span class="text-[11px] text-b-muted">Click a member card to filter their tasks</span>`}
                </div>
                ${progress.memberStats.length > 0 ? `
                    <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                        ${progress.memberStats.map((m) => {
                            const selected = String(state.taskAssigneeFilter) === String(m.memberId);
                            return `
                                <button type="button" onclick="window.zdcProjects.toggleAssigneeFilter('${escapeProjectHtml(m.memberId)}')" class="text-left bg-b-bg rounded-xl p-3 border transition-all ${selected ? 'border-b-primary ring-1 ring-b-primary/40' : 'border-b-border hover:border-white/30'}">
                                    <div class="flex items-center justify-between gap-2 mb-2">
                                        <div class="flex items-center gap-2.5 min-w-0">
                                            <img src="${resolveAvatar(m.avatarUrl)}" alt="${escapeProjectHtml(m.fullName)}" class="w-8 h-8 rounded-full object-cover border border-b-border shrink-0">
                                            <div class="min-w-0">
                                                <p class="text-xs font-bold text-white truncate">${escapeProjectHtml(m.fullName)}</p>
                                                <p class="text-[10px] text-b-muted">${m.completed}/${m.total} done${m.inReview > 0 ? ` &bull; ${m.inReview} review` : ''}</p>
                                            </div>
                                        </div>
                                        <div class="text-right shrink-0">
                                            <span class="text-xs font-mono font-bold text-white">${m.completionPercent}%</span>
                                            ${m.overdue > 0 ? `<span class="block text-[10px] font-semibold text-b-primary">${m.overdue} overdue</span>` : ''}
                                        </div>
                                    </div>
                                    <div class="h-1.5 w-full rounded-full bg-b-surface overflow-hidden border border-b-border">
                                        <div class="h-full bg-b-primary transition-all" style="width: ${m.completionPercent}%"></div>
                                    </div>
                                </button>
                            `;
                        }).join('')}
                    </div>
                ` : `<p class="text-xs text-b-muted">No squad members found yet.</p>`}
            </div>

            <!-- Project Tasks Toolbar & List -->
            <div class="space-y-3 pt-2 border-t border-b-border">
                <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div class="flex flex-wrap items-center gap-1.5">
                        ${[
                            { key: 'all', label: `All (${allProjectTasks.length})` },
                            { key: 'overdue', label: `Overdue (${progress.overdue})` },
                            { key: 'in_review', label: `Needs Review (${progress.inReview})` },
                            { key: 'active', label: `Active (${progress.todo + progress.inProgress + progress.revisionRequested})` },
                            { key: 'completed', label: `Completed (${progress.completed})` }
                        ].map((tab) => {
                            const active = state.taskStatusFilter === tab.key;
                            return `
                                <button type="button" onclick="window.zdcProjects.setTaskStatusFilter('${tab.key}')" class="px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${active ? 'bg-b-primary text-b-bg border-b-primary' : 'bg-b-bg text-b-muted hover:text-white border-b-border'}">
                                    ${escapeProjectHtml(tab.label)}
                                </button>
                            `;
                        }).join('')}
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                        <input type="text" value="${escapeProjectHtml(state.taskSearch)}" oninput="window.zdcProjects.setTaskSearch(this.value)" placeholder="Search tasks..." class="bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3 py-1.5 text-xs text-white placeholder-b-muted outline-none w-full sm:w-44">
                        <select onchange="window.zdcProjects.setTaskAssigneeFilter(this.value)" class="bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3 py-1.5 text-xs text-white outline-none">
                            <option value="all" ${state.taskAssigneeFilter === 'all' ? 'selected' : ''}>All Members</option>
                            ${state.members.map((m) => `<option value="${escapeProjectHtml(m.id)}" ${String(state.taskAssigneeFilter) === String(m.id) ? 'selected' : ''}>${escapeProjectHtml(m.full_name || 'Member')}</option>`).join('')}
                        </select>
                    </div>
                </div>

                ${filteredTasks.length > 0 ? `
                    <div class="space-y-3">
                        ${filteredTasks.map((task) => renderTaskCard(task, project, { isLeader: true, now })).join('')}
                    </div>
                ` : `
                    <div class="bg-b-bg border border-b-border rounded-2xl p-8 text-center">
                        <p class="text-sm font-bold text-white">No tasks in this view</p>
                        <p class="text-xs text-b-muted mt-1 mb-4">Create structured tasks with reference links, deadlines, and assign them to squad members.</p>
                        ${!isProjectClosed ? `
                            <button type="button" onclick="window.zdcProjects.openTaskModal(null, '${escapeProjectHtml(project.id)}')" class="px-4 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center gap-1.5">
                                <i class="fas fa-plus"></i><span>Create Project Task</span>
                            </button>
                        ` : ''}
                    </div>
                `}
            </div>
        </div>
    `;
}

function renderStudentWorkspace() {
    const now = new Date();
    const myId = state.user?.id;
    const myTasks = state.tasks.filter((t) => String(t.assigned_to) === String(myId));
    const myProgress = computeProjectProgress(myTasks, [], now);

    const projectById = new Map(state.projects.map((p) => [String(p.id), p]));

    const myFilteredTasks = filterProjectTasks(myTasks, {
        projectId: 'all',
        assigneeId: 'all',
        statusFilter: state.taskStatusFilter,
        search: state.taskSearch,
        now
    });

    const visibleProjects = filterProjects(state.projects, state.projectStatusFilter);
    const selectedProject =
        state.projects.find((p) => String(p.id) === String(state.selectedProjectId)) ||
        visibleProjects[0] ||
        null;

    return `
        <div class="space-y-5">
            <!-- Student Workspace Header -->
            <div class="bg-b-surface border border-b-border rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div class="flex items-start sm:items-center gap-3.5">
                    <span class="w-11 h-11 rounded-xl bg-b-primary text-b-bg flex items-center justify-center shrink-0">
                        <i class="fas fa-diagram-project text-base"></i>
                    </span>
                    <div>
                        <h2 class="text-lg sm:text-xl font-bold text-white tracking-tight">My Squad Projects & Tasks</h2>
                        <p class="text-xs text-b-muted mt-0.5">Track tasks assigned directly to you, check deadlines, explore project resources, and submit your deliverables.</p>
                    </div>
                </div>
                <div class="flex flex-wrap items-center gap-2 shrink-0">
                    <div class="inline-flex rounded-xl bg-b-bg p-1 border border-b-border">
                        <button type="button" onclick="window.zdcProjects.setStudentViewMode('my_tasks')" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${state.studentViewMode === 'my_tasks' ? 'bg-b-primary text-b-bg' : 'text-b-muted hover:text-white'}">
                            My Assigned Tasks (${myTasks.length})
                        </button>
                        <button type="button" onclick="window.zdcProjects.setStudentViewMode('projects')" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${state.studentViewMode === 'projects' ? 'bg-b-primary text-b-bg' : 'text-b-muted hover:text-white'}">
                            Squad Projects (${state.projects.length})
                        </button>
                    </div>
                    <button type="button" onclick="window.zdcProjects.refresh()" class="px-3 py-2 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-semibold" title="Refresh">
                        <i class="fas fa-rotate-right ${state.loading ? 'fa-spin' : ''}"></i>
                    </button>
                </div>
            </div>

            <!-- Student KPI Strip -->
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div class="bg-b-surface border border-b-border rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">Assigned to Me</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${myProgress.total}</p>
                    <p class="text-[11px] text-b-muted mt-0.5">${myProgress.completionPercent}% completed</p>
                </div>
                <div class="bg-b-surface border ${myProgress.overdue > 0 ? 'border-b-primary/60' : 'border-b-border'} rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">Overdue</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${myProgress.overdue}</p>
                    <p class="text-[11px] text-b-muted mt-0.5">${myProgress.overdue > 0 ? 'Needs immediate action' : 'No late tasks'}</p>
                </div>
                <div class="bg-b-surface border border-b-border rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">In Review</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${myProgress.inReview}</p>
                    <p class="text-[11px] text-b-muted mt-0.5">${myProgress.revisionRequested} revision needed</p>
                </div>
                <div class="bg-b-surface border border-b-border rounded-2xl p-3.5 sm:p-4">
                    <p class="text-[11px] uppercase tracking-wider text-b-muted font-semibold">Active Projects</p>
                    <p class="text-xl sm:text-2xl font-bold text-white font-mono mt-1">${state.projects.filter((p) => p.status === 'active').length}</p>
                    <p class="text-[11px] text-b-muted mt-0.5">${state.projects.length} total team projects</p>
                </div>
            </div>

            ${state.studentViewMode === 'my_tasks' ? `
                <div class="bg-b-surface border border-b-border rounded-2xl p-4 sm:p-6 space-y-4">
                    <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${[
                                { key: 'all', label: `All (${myTasks.length})` },
                                { key: 'pending', label: `Action Needed (${myProgress.todo + myProgress.inProgress + myProgress.revisionRequested})` },
                                { key: 'overdue', label: `Overdue (${myProgress.overdue})` },
                                { key: 'in_review', label: `In Review (${myProgress.inReview})` },
                                { key: 'completed', label: `Completed (${myProgress.completed})` }
                            ].map((tab) => {
                                const active = state.taskStatusFilter === tab.key;
                                return `
                                    <button type="button" onclick="window.zdcProjects.setTaskStatusFilter('${tab.key}')" class="px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${active ? 'bg-b-primary text-b-bg border-b-primary' : 'bg-b-bg text-b-muted hover:text-white border-b-border'}">
                                        ${escapeProjectHtml(tab.label)}
                                    </button>
                                `;
                            }).join('')}
                        </div>
                        <input type="text" value="${escapeProjectHtml(state.taskSearch)}" oninput="window.zdcProjects.setTaskSearch(this.value)" placeholder="Search my tasks..." class="bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3 py-1.5 text-xs text-white placeholder-b-muted outline-none w-full md:w-56">
                    </div>

                    ${myFilteredTasks.length > 0 ? `
                        <div class="space-y-3">
                            ${myFilteredTasks.map((task) => renderTaskCard(task, projectById.get(String(task.project_id)), { isLeader: false, showProjectBadge: true, now })).join('')}
                        </div>
                    ` : `
                        <div class="bg-b-bg border border-b-border rounded-2xl p-10 text-center">
                            <i class="fas fa-clipboard-check text-b-muted text-2xl mb-3"></i>
                            <p class="text-sm font-bold text-white">No assigned project tasks here</p>
                            <p class="text-xs text-b-muted mt-1">Tasks assigned to you by your squad leader will appear right here with resources and deadlines.</p>
                        </div>
                    `}
                </div>
            ` : `
                <div class="space-y-4">
                    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                        ${visibleProjects.length > 0 ? visibleProjects.map((proj) => {
                            const projStatus = getProjectStatusMeta(proj.status);
                            const myProjTasks = myTasks.filter((t) => String(t.project_id) === String(proj.id));
                            const myProjStats = computeProjectProgress(myProjTasks, [], now);
                            const isSelected = selectedProject && String(selectedProject.id) === String(proj.id);
                            return `
                                <div onclick="window.zdcProjects.selectProject('${escapeProjectHtml(proj.id)}')" class="cursor-pointer bg-b-surface rounded-2xl p-4 border transition-all space-y-2.5 ${isSelected ? 'border-b-primary ring-1 ring-b-primary/30' : 'border-b-border hover:border-white/30'}">
                                    <div class="flex items-center justify-between gap-2">
                                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${projStatus.badgeClass}">
                                            <i class="fas ${projStatus.icon} text-[10px]"></i>
                                            <span>${projStatus.label}</span>
                                        </span>
                                        <span class="text-[11px] text-b-muted font-mono">${proj.resources.length} links</span>
                                    </div>
                                    <h3 class="text-sm sm:text-base font-bold text-white line-clamp-2" dir="auto">${escapeProjectHtml(proj.title)}</h3>
                                    ${proj.description ? `<p class="text-xs text-b-muted line-clamp-2" dir="auto">${escapeProjectHtml(proj.description)}</p>` : ''}
                                    <div class="pt-2 border-t border-b-border flex items-center justify-between text-[11px] text-b-muted">
                                        <span>My tasks: ${myProjStats.completed}/${myProjStats.total}</span>
                                        ${myProjStats.overdue > 0 ? `<span class="text-white font-semibold">${myProjStats.overdue} overdue</span>` : `<span>${myProjStats.completionPercent}% done</span>`}
                                    </div>
                                </div>
                            `;
                        }).join('') : `
                            <div class="md:col-span-2 xl:col-span-3 bg-b-surface border border-b-border rounded-2xl p-8 text-center text-xs text-b-muted">
                                No squad projects created yet.
                            </div>
                        `}
                    </div>

                    ${selectedProject ? (() => {
                        const st = getProjectStatusMeta(selectedProject.status);
                        const myProjTasks = filterProjectTasks(
                            myTasks.filter((t) => String(t.project_id) === String(selectedProject.id)),
                            { statusFilter: 'all', now }
                        );
                        return `
                            <div class="bg-b-surface border border-b-border rounded-2xl p-4 sm:p-6 space-y-5">
                                <div class="pb-4 border-b border-b-border space-y-2">
                                    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${st.badgeClass}">
                                        <i class="fas ${st.icon} text-[10px]"></i><span>${st.label}</span>
                                    </span>
                                    <h3 class="text-lg sm:text-xl font-bold text-white" dir="auto">${escapeProjectHtml(selectedProject.title)}</h3>
                                    ${selectedProject.description ? `<p class="text-xs sm:text-sm text-b-muted whitespace-pre-line" dir="auto">${escapeProjectHtml(selectedProject.description)}</p>` : ''}
                                </div>
                                <div class="space-y-2.5">
                                    <h4 class="text-sm font-bold text-white flex items-center gap-2">
                                        <i class="fas fa-folder-tree text-b-primary text-xs"></i>
                                        <span>Shared Project Resources (${selectedProject.resources.length})</span>
                                    </h4>
                                    ${renderResourcesGrid(selectedProject.resources)}
                                </div>
                                <div class="space-y-2.5 pt-2 border-t border-b-border">
                                    <h4 class="text-sm font-bold text-white flex items-center gap-2">
                                        <i class="fas fa-list-check text-b-primary text-xs"></i>
                                        <span>My Tasks in This Project (${myProjTasks.length})</span>
                                    </h4>
                                    ${myProjTasks.length > 0 ? `
                                        <div class="space-y-3">
                                            ${myProjTasks.map((task) => renderTaskCard(task, selectedProject, { isLeader: false, now })).join('')}
                                        </div>
                                    ` : `<p class="text-xs text-b-muted bg-b-bg border border-b-border rounded-xl p-4">No tasks assigned to you in this project yet.</p>`}
                                </div>
                            </div>
                        `;
                    })() : ''}
                </div>
            `}
        </div>
    `;
}

function renderResourcesGrid(resources = []) {
    if (!resources || resources.length === 0) {
        return `<p class="text-xs text-b-muted bg-b-bg border border-b-border rounded-xl p-3.5">No reference links attached yet.</p>`;
    }

    return `
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            ${resources.map((res) => {
                const catMeta = getResourceCategoryMeta(res.category);
                const urlCheck = sanitizeResourceUrl(res.url);
                if (!urlCheck.valid) return '';
                return `
                    <a href="${escapeProjectHtml(urlCheck.url)}" target="_blank" rel="noopener noreferrer" class="group bg-b-bg hover:bg-b-surface-card border border-b-border hover:border-b-primary/50 rounded-xl p-3 flex items-start gap-3 transition-all">
                        <span class="w-9 h-9 rounded-lg bg-b-surface border border-b-border text-b-primary flex items-center justify-center shrink-0">
                            <i class="fas ${catMeta.icon} text-xs"></i>
                        </span>
                        <div class="min-w-0 flex-1">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-[10px] font-mono uppercase tracking-wider text-b-muted">${escapeProjectHtml(catMeta.label)}</span>
                                <i class="fas fa-arrow-up-right-from-square text-[10px] text-b-muted group-hover:text-white shrink-0"></i>
                            </div>
                            <p class="text-xs font-bold text-white truncate mt-0.5" dir="auto">${escapeProjectHtml(res.title)}</p>
                            ${res.notes ? `<p class="text-[11px] text-b-muted line-clamp-1 mt-0.5" dir="auto">${escapeProjectHtml(res.notes)}</p>` : ''}
                        </div>
                    </a>
                `;
            }).join('')}
        </div>
    `;
}

function renderTaskCard(task, project, { isLeader = false, showProjectBadge = false, now = new Date() } = {}) {
    const statusMeta = getTaskStatusMeta(task, now);
    const taskState = getEffectiveTaskState(task, now);
    const priorityMeta = getPriorityMeta(task.priority);
    const deadline = formatDeadlineInfo(task.due_date, task.status, now);
    const assignee = getMemberById(task.assigned_to);
    const projectClosed = project?.status === 'completed';
    const submissionUrlCheck = task.submission_link ? sanitizeResourceUrl(task.submission_link) : { valid: false };

    return `
        <div class="bg-b-bg rounded-2xl p-4 border transition-all ${taskState.isOverdue ? 'border-b-primary/65' : 'border-b-border'} space-y-3">
            <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div class="space-y-1.5 min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-bold border whitespace-nowrap ${statusMeta.pillClass}">
                            <i class="fas ${statusMeta.icon} text-[10px]"></i>
                            <span>${statusMeta.label}</span>
                        </span>
                        ${taskState.isOverdue ? `
                            <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-b-primary text-b-bg whitespace-nowrap">
                                <i class="fas fa-clock text-[10px]"></i>
                                <span>Overdue</span>
                            </span>
                        ` : ''}
                        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-b-surface border border-b-border text-b-muted whitespace-nowrap">
                            <i class="fas ${priorityMeta.icon} text-[9px]"></i>
                            <span>${priorityMeta.label}</span>
                        </span>
                        ${showProjectBadge && project ? `
                            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-b-surface border border-b-border text-b-text truncate max-w-[200px]">
                                <i class="fas fa-folder text-[9px] text-b-muted"></i>
                                <span class="truncate">${escapeProjectHtml(project.title)}</span>
                            </span>
                        ` : ''}
                    </div>
                    <h4 class="text-sm sm:text-base font-bold text-white leading-snug" dir="auto">${escapeProjectHtml(task.title)}</h4>
                    ${task.description ? `<p class="text-xs text-b-muted leading-relaxed whitespace-pre-line" dir="auto">${escapeProjectHtml(task.description)}</p>` : ''}
                </div>

                <!-- Assignee & Deadline Block -->
                <div class="flex flex-row sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 text-xs">
                    <div class="inline-flex items-center gap-2 bg-b-surface border border-b-border px-2.5 py-1 rounded-xl">
                        <img src="${resolveAvatar(assignee?.avatar_url)}" alt="${escapeProjectHtml(assignee?.full_name || task.assignee_name || 'Member')}" class="w-5 h-5 rounded-full object-cover">
                        <span class="text-[11px] font-semibold text-white truncate max-w-[140px]">${escapeProjectHtml(assignee?.full_name || task.assignee_name || 'Member')}</span>
                    </div>
                    <div class="text-right">
                        <p class="text-[11px] font-semibold ${taskState.isOverdue ? 'text-white' : 'text-b-muted'}">${escapeProjectHtml(deadline.relativeText)}</p>
                        ${deadline.hasDeadline ? `<p class="text-[10px] text-b-dim font-mono">${escapeProjectHtml(deadline.dateText)}</p>` : ''}
                    </div>
                </div>
            </div>

            <!-- Attached Task Links -->
            ${task.resources && task.resources.length > 0 ? `
                <div class="flex flex-wrap items-center gap-1.5 pt-1">
                    ${task.resources.map((res) => {
                        const catMeta = getResourceCategoryMeta(res.category);
                        const check = sanitizeResourceUrl(res.url);
                        if (!check.valid) return '';
                        return `
                            <a href="${escapeProjectHtml(check.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-b-surface hover:bg-b-surface-card border border-b-border hover:border-b-primary/50 text-[11px] font-semibold text-b-text transition-colors">
                                <i class="fas ${catMeta.icon} text-[10px] text-b-primary"></i>
                                <span class="truncate max-w-[180px]" dir="auto">${escapeProjectHtml(res.title)}</span>
                                <i class="fas fa-arrow-up-right-from-square text-[9px] text-b-muted"></i>
                            </a>
                        `;
                    }).join('')}
                </div>
            ` : ''}

            <!-- Member Submission / Leader Review Feedback Box -->
            ${(submissionUrlCheck.valid || task.submission_notes || task.review_feedback) ? `
                <div class="bg-b-surface border border-b-border rounded-xl p-3 space-y-1.5 text-xs">
                    ${(submissionUrlCheck.valid || task.submission_notes) ? `
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="font-bold text-white inline-flex items-center gap-1.5">
                                <i class="fas fa-paper-plane text-[10px] text-b-primary"></i>
                                <span>Submitted Deliverable</span>
                            </span>
                            ${submissionUrlCheck.valid ? `
                                <a href="${escapeProjectHtml(submissionUrlCheck.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-b-primary text-b-bg font-bold text-[11px]">
                                    <span>Open Submission</span>
                                    <i class="fas fa-external-link-alt text-[9px]"></i>
                                </a>
                            ` : ''}
                        </div>
                        ${task.submission_notes ? `<p class="text-b-muted whitespace-pre-line" dir="auto">${escapeProjectHtml(task.submission_notes)}</p>` : ''}
                    ` : ''}
                    ${task.review_feedback ? `
                        <div class="pt-1.5 mt-1.5 border-t border-b-border">
                            <p class="font-bold text-white text-[11px] mb-0.5"><i class="fas fa-comment-dots mr-1 text-b-primary"></i>Leader Review Feedback</p>
                            <p class="text-b-muted whitespace-pre-line" dir="auto">${escapeProjectHtml(task.review_feedback)}</p>
                        </div>
                    ` : ''}
                </div>
            ` : ''}

            <!-- Action Footer -->
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-b-border">
                ${isLeader ? `
                    <div class="flex flex-wrap items-center gap-2">
                        ${task.status !== 'completed' ? `
                            <button type="button" onclick="window.zdcProjects.openReviewModal('${escapeProjectHtml(task.id)}')" class="px-3.5 py-1.5 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
                                <i class="fas fa-check-double text-[10px]"></i>
                                <span>${task.status === 'in_review' ? 'Review Submission' : 'Approve / Review'}</span>
                            </button>
                        ` : `
                            <button type="button" onclick="window.zdcProjects.quickTaskStatus('${escapeProjectHtml(task.id)}', 'todo')" class="px-3 py-1.5 rounded-xl bg-b-surface hover:bg-b-surface-card border border-b-border text-white text-xs font-semibold inline-flex items-center gap-1.5">
                                <i class="fas fa-rotate-left text-[10px]"></i><span>Reopen Task</span>
                            </button>
                        `}
                    </div>
                    <div class="flex items-center gap-1.5">
                        <button type="button" onclick="window.zdcProjects.openTaskModal('${escapeProjectHtml(task.id)}', '${escapeProjectHtml(task.project_id)}')" class="px-3 py-1.5 rounded-xl bg-b-surface hover:bg-b-surface-card border border-b-border text-b-text hover:text-white text-xs font-semibold inline-flex items-center gap-1.5">
                            <i class="fas fa-pen text-[10px]"></i><span>Edit</span>
                        </button>
                        <button type="button" onclick="window.zdcProjects.deleteTask('${escapeProjectHtml(task.id)}')" class="px-2.5 py-1.5 rounded-xl bg-b-surface hover:bg-b-surface-card border border-b-border text-b-muted hover:text-white text-xs" title="Delete task">
                            <i class="fas fa-trash text-[10px]"></i>
                        </button>
                    </div>
                ` : `
                    <div class="flex flex-wrap items-center gap-2 w-full justify-between">
                        <div class="flex flex-wrap items-center gap-2">
                            ${task.status === 'todo' && !projectClosed ? `
                                <button type="button" onclick="window.zdcProjects.studentStartTask('${escapeProjectHtml(task.id)}')" class="px-3 py-1.5 rounded-xl bg-b-surface hover:bg-b-surface-card border border-b-border text-white text-xs font-semibold inline-flex items-center gap-1.5">
                                    <i class="fas fa-play text-[10px]"></i><span>Start Working</span>
                                </button>
                            ` : ''}
                            ${task.status !== 'completed' && !projectClosed ? `
                                <button type="button" onclick="window.zdcProjects.openSubmitModal('${escapeProjectHtml(task.id)}')" class="px-3.5 py-1.5 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
                                    <i class="fas fa-paper-plane text-[10px]"></i>
                                    <span>${task.status === 'in_review' ? 'Update Submission' : 'Submit Work'}</span>
                                </button>
                            ` : ''}
                            ${projectClosed && task.status !== 'completed' ? `<span class="text-[11px] text-b-muted">Project is closed</span>` : ''}
                        </div>
                        <button type="button" onclick="window.zdcProjects.openSubmitModal('${escapeProjectHtml(task.id)}', true)" class="px-3 py-1.5 rounded-xl bg-b-surface hover:bg-b-surface-card border border-b-border text-b-text text-xs font-semibold inline-flex items-center gap-1.5">
                            <i class="fas fa-eye text-[10px]"></i><span>Details</span>
                        </button>
                    </div>
                `}
            </div>
        </div>
    `;
}

// =========================================================================
// MODALS MOUNTING & FORM CONTROLLERS
// =========================================================================

function ensureModalsMounted() {
    if (state.modalsMounted || typeof document === 'undefined') return;
    if (document.getElementById('zdc-sp-modals-root')) {
        state.modalsMounted = true;
        return;
    }

    const holder = document.createElement('div');
    holder.id = 'zdc-sp-modals-root';
    holder.innerHTML = `
        <!-- Project Create / Edit Modal -->
        <div id="sp-project-modal" class="fixed inset-0 z-[320] hidden bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div class="bg-b-surface border border-b-border rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
                <div class="p-4 sm:p-5 border-b border-b-border flex items-center justify-between bg-b-bg/50">
                    <h3 id="sp-project-modal-title" class="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                        <i class="fas fa-folder-plus text-b-primary"></i>
                        <span>New Squad Project</span>
                    </h3>
                    <button type="button" onclick="window.zdcProjects.closeModal('sp-project-modal')" class="w-8 h-8 rounded-xl bg-b-surface-card border border-b-border text-b-muted hover:text-white flex items-center justify-center">
                        <i class="fas fa-times text-xs"></i>
                    </button>
                </div>
                <form id="sp-project-form" class="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll flex-1">
                    <div>
                        <label class="block text-xs font-bold text-b-text mb-1.5">Project Title *</label>
                        <input id="sp-proj-title" type="text" required minlength="2" placeholder="e.g., RISC-V 5-Stage Pipeline Implementation" dir="auto" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">
                    </div>
                    <div>
                        <label class="block text-xs font-bold text-b-text mb-1.5">Goals, Scope & Notes</label>
                        <textarea id="sp-proj-desc" rows="3" placeholder="Outline architecture goals, milestones, and deliverables..." dir="auto" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none custom-scroll"></textarea>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label class="block text-xs font-bold text-b-text mb-1.5">Project Status</label>
                            <select id="sp-proj-status" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">
                                <option value="active">Active (Running)</option>
                                <option value="paused">Paused (On Hold)</option>
                                <option value="completed">Closed (Completed)</option>
                            </select>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-b-text mb-1.5">Target Deadline (Optional)</label>
                            <input id="sp-proj-due" type="datetime-local" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">
                        </div>
                    </div>

                    <!-- Dynamic Project Resources Builder -->
                    <div class="pt-2 border-t border-b-border space-y-2.5">
                        <div class="flex items-center justify-between gap-2">
                            <label class="text-xs font-bold text-white">Organized Project Resources & Links</label>
                            <button type="button" onclick="window.zdcProjects.addResourceRow('sp-proj-resources-list')" class="px-3 py-1.5 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-xs font-bold text-b-primary inline-flex items-center gap-1.5">
                                <i class="fas fa-plus text-[10px]"></i><span>Add Resource Link</span>
                            </button>
                        </div>
                        <div id="sp-proj-resources-list" class="space-y-2"></div>
                    </div>

                    <p id="sp-project-form-error" class="hidden text-xs font-semibold text-white bg-b-surface-card border border-b-primary/60 rounded-xl px-3 py-2"></p>

                    <div class="pt-3 border-t border-b-border flex justify-end gap-2">
                        <button type="button" onclick="window.zdcProjects.closeModal('sp-project-modal')" class="px-4 py-2 rounded-xl bg-b-surface-card border border-b-border text-xs font-semibold text-b-text">Cancel</button>
                        <button type="submit" id="sp-project-save-btn" class="px-5 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold">Save Project</button>
                    </div>
                </form>
            </div>
        </div>

        <!-- Task Create / Edit Modal -->
        <div id="sp-task-modal" class="fixed inset-0 z-[320] hidden bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div class="bg-b-surface border border-b-border rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
                <div class="p-4 sm:p-5 border-b border-b-border flex items-center justify-between bg-b-bg/50">
                    <h3 id="sp-task-modal-title" class="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                        <i class="fas fa-list-check text-b-primary"></i>
                        <span>Create Project Task</span>
                    </h3>
                    <button type="button" onclick="window.zdcProjects.closeModal('sp-task-modal')" class="w-8 h-8 rounded-xl bg-b-surface-card border border-b-border text-b-muted hover:text-white flex items-center justify-center">
                        <i class="fas fa-times text-xs"></i>
                    </button>
                </div>
                <form id="sp-task-form" class="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll flex-1">
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label class="block text-xs font-bold text-b-text mb-1.5">Parent Project *</label>
                            <select id="sp-task-project" required onchange="window.zdcProjects.renderTaskProjectResourcesPicker(this.value)" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"></select>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-b-text mb-1.5">Priority</label>
                            <select id="sp-task-priority" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">
                                ${TASK_PRIORITIES.map((p) => `<option value="${p}">${p.charAt(0).toUpperCase() + p.slice(1)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-b-text mb-1.5">Task Name *</label>
                        <input id="sp-task-title" type="text" required minlength="2" placeholder="e.g., Implement Hazard Detection Unit" dir="auto" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-b-text mb-1.5">Instructions & Acceptance Criteria</label>
                        <textarea id="sp-task-desc" rows="3" placeholder="Explain deliverables, expected output, or verification requirements..." dir="auto" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none custom-scroll"></textarea>
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-b-text mb-1.5">Deadline (Overdue after this date/time)</label>
                        <input id="sp-task-due" type="datetime-local" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">
                    </div>

                    <!-- Assignee Picker -->
                    <div class="pt-2 border-t border-b-border space-y-2">
                        <div class="flex items-center justify-between gap-2">
                            <label id="sp-task-assignees-label" class="text-xs font-bold text-white">Assign To Squad Member(s) *</label>
                            <button type="button" id="sp-task-select-all-btn" onclick="window.zdcProjects.toggleAllTaskAssignees()" class="text-[11px] font-bold text-b-primary hover:text-white">Select All</button>
                        </div>
                        <div id="sp-task-assignees-box" class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto custom-scroll pr-1"></div>
                    </div>

                    <!-- Link Existing Project Resources + Custom Task Links -->
                    <div class="pt-2 border-t border-b-border space-y-2.5">
                        <label class="block text-xs font-bold text-white">Attach Project Resources</label>
                        <div id="sp-task-project-resources-picker" class="space-y-1.5"></div>

                        <div class="flex items-center justify-between gap-2 pt-2">
                            <label class="text-xs font-bold text-white">Custom Task Links</label>
                            <button type="button" onclick="window.zdcProjects.addResourceRow('sp-task-custom-resources-list')" class="px-3 py-1 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-xs font-bold text-b-primary inline-flex items-center gap-1">
                                <i class="fas fa-plus text-[10px]"></i><span>Add Link</span>
                            </button>
                        </div>
                        <div id="sp-task-custom-resources-list" class="space-y-2"></div>
                    </div>

                    <p id="sp-task-form-error" class="hidden text-xs font-semibold text-white bg-b-surface-card border border-b-primary/60 rounded-xl px-3 py-2"></p>

                    <div class="pt-3 border-t border-b-border flex justify-end gap-2">
                        <button type="button" onclick="window.zdcProjects.closeModal('sp-task-modal')" class="px-4 py-2 rounded-xl bg-b-surface-card border border-b-border text-xs font-semibold text-b-text">Cancel</button>
                        <button type="submit" id="sp-task-save-btn" class="px-5 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold">Save Task</button>
                    </div>
                </form>
            </div>
        </div>

        <!-- Leader Review Modal -->
        <div id="sp-review-modal" class="fixed inset-0 z-[320] hidden bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div class="bg-b-surface border border-b-border rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
                <div class="p-4 sm:p-5 border-b border-b-border flex items-center justify-between bg-b-bg/50">
                    <h3 class="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                        <i class="fas fa-check-double text-b-primary"></i>
                        <span>Review Member Task</span>
                    </h3>
                    <button type="button" onclick="window.zdcProjects.closeModal('sp-review-modal')" class="w-8 h-8 rounded-xl bg-b-surface-card border border-b-border text-b-muted hover:text-white flex items-center justify-center">
                        <i class="fas fa-times text-xs"></i>
                    </button>
                </div>
                <div id="sp-review-modal-body" class="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll flex-1"></div>
            </div>
        </div>

        <!-- Student Task Details & Submission Modal -->
        <div id="sp-submit-modal" class="fixed inset-0 z-[320] hidden bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div class="bg-b-surface border border-b-border rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
                <div class="p-4 sm:p-5 border-b border-b-border flex items-center justify-between bg-b-bg/50">
                    <h3 id="sp-submit-modal-title" class="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                        <i class="fas fa-paper-plane text-b-primary"></i>
                        <span>Task Details & Submission</span>
                    </h3>
                    <button type="button" onclick="window.zdcProjects.closeModal('sp-submit-modal')" class="w-8 h-8 rounded-xl bg-b-surface-card border border-b-border text-b-muted hover:text-white flex items-center justify-center">
                        <i class="fas fa-times text-xs"></i>
                    </button>
                </div>
                <div id="sp-submit-modal-body" class="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll flex-1"></div>
            </div>
        </div>
    `;

    document.body.appendChild(holder);

    document.getElementById('sp-project-form')?.addEventListener('submit', handleProjectFormSubmit);
    document.getElementById('sp-task-form')?.addEventListener('submit', handleTaskFormSubmit);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            ['sp-project-modal', 'sp-task-modal', 'sp-review-modal', 'sp-submit-modal'].forEach((id) => {
                document.getElementById(id)?.classList.add('hidden');
            });
        }
    });

    state.modalsMounted = true;
}

function renderResourceRowHtml(resource = {}) {
    const selectedCat = RESOURCE_CATEGORIES.includes(resource.category) ? resource.category : 'Link';
    return `
        <div class="sp-res-row bg-b-bg border border-b-border rounded-xl p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
            <div class="sm:col-span-3">
                <select class="sp-res-cat w-full bg-b-surface border border-b-border rounded-lg px-2 py-1.5 text-xs text-white outline-none">
                    ${RESOURCE_CATEGORIES.map((c) => `<option value="${c}" ${c === selectedCat ? 'selected' : ''}>${c}</option>`).join('')}
                </select>
            </div>
            <div class="sm:col-span-4">
                <input type="text" class="sp-res-title w-full bg-b-surface border border-b-border rounded-lg px-2.5 py-1.5 text-xs text-white outline-none" placeholder="Label (e.g., RTL Spec)" value="${escapeProjectHtml(resource.title || '')}" dir="auto">
            </div>
            <div class="sm:col-span-4">
                <input type="text" class="sp-res-url w-full bg-b-surface border border-b-border rounded-lg px-2.5 py-1.5 text-xs text-white outline-none" placeholder="https://..." value="${escapeProjectHtml(resource.url || '')}">
            </div>
            <div class="sm:col-span-1 flex justify-end">
                <button type="button" onclick="this.closest('.sp-res-row')?.remove()" class="w-7 h-7 rounded-lg bg-b-surface border border-b-border text-b-muted hover:text-white flex items-center justify-center text-[11px]" title="Remove resource">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="sm:col-span-12">
                <input type="text" class="sp-res-notes w-full bg-b-surface border border-b-border rounded-lg px-2.5 py-1 text-[11px] text-b-muted outline-none" placeholder="Optional note about this resource..." value="${escapeProjectHtml(resource.notes || '')}" dir="auto">
            </div>
        </div>
    `;
}

function readResourceRows(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return [];
    const rows = Array.from(container.querySelectorAll('.sp-res-row'));
    return rows
        .map((row) => ({
            category: row.querySelector('.sp-res-cat')?.value || 'Link',
            title: row.querySelector('.sp-res-title')?.value?.trim() || '',
            url: row.querySelector('.sp-res-url')?.value?.trim() || '',
            notes: row.querySelector('.sp-res-notes')?.value?.trim() || ''
        }))
        .filter((item) => item.title || item.url);
}

function addResourceRow(containerId, preset = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.insertAdjacentHTML('beforeend', renderResourceRowHtml(preset));
}

function openProjectModal(projectId = null, focusResource = false) {
    ensureModalsMounted();
    state.editingProjectId = projectId || null;

    const project = projectId ? state.projects.find((p) => String(p.id) === String(projectId)) : null;
    document.getElementById('sp-project-modal-title').innerHTML = project
        ? '<i class="fas fa-pen text-b-primary"></i><span>Edit Squad Project</span>'
        : '<i class="fas fa-folder-plus text-b-primary"></i><span>New Squad Project</span>';

    document.getElementById('sp-proj-title').value = project?.title || '';
    document.getElementById('sp-proj-desc').value = project?.description || '';
    document.getElementById('sp-proj-status').value = PROJECT_STATUSES.includes(project?.status) ? project.status : 'active';
    document.getElementById('sp-proj-due').value = toLocalDateTimeInputValue(project?.due_date);

    const errEl = document.getElementById('sp-project-form-error');
    errEl.classList.add('hidden');
    errEl.textContent = '';

    const listEl = document.getElementById('sp-proj-resources-list');
    listEl.innerHTML = '';
    const existingRes = project?.resources || [];
    if (existingRes.length > 0) {
        existingRes.forEach((r) => addResourceRow('sp-proj-resources-list', r));
    }
    if (focusResource || existingRes.length === 0) {
        addResourceRow('sp-proj-resources-list');
    }

    document.getElementById('sp-project-modal')?.classList.remove('hidden');
}

async function handleProjectFormSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('sp-project-form-error');
    errEl.classList.add('hidden');

    const payload = {
        title: document.getElementById('sp-proj-title')?.value,
        description: document.getElementById('sp-proj-desc')?.value,
        status: document.getElementById('sp-proj-status')?.value,
        due_date: document.getElementById('sp-proj-due')?.value || null,
        resources: readResourceRows('sp-proj-resources-list')
    };

    const validation = validateProjectPayload(payload);
    if (!validation.valid) {
        errEl.textContent = validation.error;
        errEl.classList.remove('hidden');
        return;
    }

    const teamId = state.team?.id || state.team?.team_id || state.userData?.team_id;
    if (!teamId || !state.supabase) return;

    const btn = document.getElementById('sp-project-save-btn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
        const record = {
            ...validation.data,
            closed_at: validation.data.status === 'completed' ? new Date().toISOString() : null
        };

        if (state.editingProjectId) {
            const { error } = await state.supabase
                .from('squad_projects')
                .update(record)
                .eq('id', state.editingProjectId)
                .eq('team_id', teamId);
            if (error) throw error;
            notify('Project updated successfully.', 'success');
        } else {
            const { data, error } = await state.supabase
                .from('squad_projects')
                .insert([{
                    ...record,
                    team_id: teamId,
                    created_by: state.user?.id || null
                }])
                .select('id')
                .single();
            if (error) throw error;
            if (data?.id) state.selectedProjectId = data.id;
            notify('Project created successfully.', 'success');
        }

        closeModal('sp-project-modal');
        await loadSquadProjectsData();
    } catch (err) {
        console.error('Save project failed:', err);
        errEl.textContent = err?.message || 'Failed to save project.';
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Save Project';
    }
}

async function changeProjectStatus(projectId, nextStatus) {
    if (!PROJECT_STATUSES.includes(nextStatus) || !state.supabase) return;
    const teamId = state.team?.id || state.team?.team_id;
    try {
        const { error } = await state.supabase
            .from('squad_projects')
            .update({
                status: nextStatus,
                closed_at: nextStatus === 'completed' ? new Date().toISOString() : null
            })
            .eq('id', projectId)
            .eq('team_id', teamId);
        if (error) throw error;

        const label = nextStatus === 'completed' ? 'closed' : nextStatus;
        notify(`Project marked as ${label}.`, 'success');
        await loadSquadProjectsData();
    } catch (err) {
        console.error('Status update failed:', err);
        notify('Unable to update project status.', 'error');
    }
}

function deleteProject(projectId) {
    const proj = state.projects.find((p) => String(p.id) === String(projectId));
    if (!proj) return;
    confirmAction(
        'Delete Project?',
        `Deleting "${proj.title}" will permanently remove the project and all its assigned tasks.`,
        async () => {
            try {
                const teamId = state.team?.id || state.team?.team_id;
                const { error } = await state.supabase
                    .from('squad_projects')
                    .delete()
                    .eq('id', projectId)
                    .eq('team_id', teamId);
                if (error) throw error;
                if (String(state.selectedProjectId) === String(projectId)) {
                    state.selectedProjectId = null;
                }
                notify('Project deleted.', 'info');
                await loadSquadProjectsData();
            } catch (err) {
                console.error('Delete project failed:', err);
                notify('Failed to delete project.', 'error');
            }
        }
    );
}

function renderTaskProjectResourcesPicker(projectId, precheckedUrls = new Set()) {
    const picker = document.getElementById('sp-task-project-resources-picker');
    if (!picker) return;
    const project = state.projects.find((p) => String(p.id) === String(projectId));
    const resources = project?.resources || [];

    if (resources.length === 0) {
        picker.innerHTML = `<p class="text-[11px] text-b-muted bg-b-bg border border-b-border rounded-xl px-3 py-2">No saved project resources yet. Add custom task links below or edit the project to add shared links.</p>`;
        return;
    }

    picker.innerHTML = resources.map((res, idx) => {
        const checked = precheckedUrls.has(res.url);
        const cat = getResourceCategoryMeta(res.category);
        return `
            <label class="flex items-center gap-2.5 bg-b-bg border border-b-border hover:border-b-primary/40 rounded-xl px-3 py-2 cursor-pointer">
                <input type="checkbox" class="sp-proj-res-check rounded" data-res-index="${idx}" data-res-url="${escapeProjectHtml(res.url)}" ${checked ? 'checked' : ''}>
                <i class="fas ${cat.icon} text-xs text-b-primary"></i>
                <span class="text-xs font-semibold text-white truncate flex-1" dir="auto">${escapeProjectHtml(res.title)}</span>
                <span class="text-[10px] font-mono text-b-muted">${escapeProjectHtml(cat.label)}</span>
            </label>
        `;
    }).join('');
}

function openTaskModal(taskId = null, defaultProjectId = null) {
    ensureModalsMounted();
    state.editingTaskId = taskId || null;

    const task = taskId ? state.tasks.find((t) => String(t.id) === String(taskId)) : null;
    const targetProjectId = task?.project_id || defaultProjectId || state.selectedProjectId || state.projects[0]?.id || '';

    document.getElementById('sp-task-modal-title').innerHTML = task
        ? '<i class="fas fa-pen text-b-primary"></i><span>Edit Project Task</span>'
        : '<i class="fas fa-list-check text-b-primary"></i><span>Create Project Task</span>';

    const projSelect = document.getElementById('sp-task-project');
    projSelect.innerHTML = state.projects.map((p) => {
        const st = getProjectStatusMeta(p.status);
        return `<option value="${escapeProjectHtml(p.id)}" ${String(p.id) === String(targetProjectId) ? 'selected' : ''}>${escapeProjectHtml(p.title)} (${st.label})</option>`;
    }).join('');
    projSelect.disabled = Boolean(task);

    document.getElementById('sp-task-title').value = task?.title || '';
    document.getElementById('sp-task-desc').value = task?.description || '';
    document.getElementById('sp-task-priority').value = TASK_PRIORITIES.includes(task?.priority) ? task.priority : 'medium';
    document.getElementById('sp-task-due').value = toLocalDateTimeInputValue(task?.due_date);

    // Populate assignee selector (radio when editing single task, checkboxes when creating)
    const assignBox = document.getElementById('sp-task-assignees-box');
    const selectAllBtn = document.getElementById('sp-task-select-all-btn');
    const isEdit = Boolean(task);
    selectAllBtn.classList.toggle('hidden', isEdit);
    document.getElementById('sp-task-assignees-label').textContent = isEdit
        ? 'Assigned Squad Member *'
        : 'Assign To Squad Member(s) * (creates one tracked task per selected member)';

    assignBox.innerHTML = state.members.length > 0 ? state.members.map((m) => {
        const checked = isEdit ? String(task.assigned_to) === String(m.id) : false;
        return `
            <label class="flex items-center gap-2.5 bg-b-bg border border-b-border hover:border-b-primary/40 rounded-xl px-3 py-2 cursor-pointer">
                <input type="${isEdit ? 'radio' : 'checkbox'}" name="sp-task-assignee" value="${escapeProjectHtml(m.id)}" ${checked ? 'checked' : ''}>
                <img src="${resolveAvatar(m.avatar_url)}" alt="${escapeProjectHtml(m.full_name || 'Member')}" class="w-6 h-6 rounded-full object-cover shrink-0">
                <span class="text-xs font-semibold text-white truncate">${escapeProjectHtml(m.full_name || 'Member')}</span>
            </label>
        `;
    }).join('') : `<p class="text-xs text-b-muted col-span-2">No squad members found.</p>`;

    // Resources picker + custom task links
    const parentProj = state.projects.find((p) => String(p.id) === String(targetProjectId));
    const parentUrlSet = new Set((parentProj?.resources || []).map((r) => r.url));
    const taskRes = task?.resources || [];
    const prechecked = new Set(taskRes.filter((r) => parentUrlSet.has(r.url)).map((r) => r.url));
    const customTaskRes = taskRes.filter((r) => !parentUrlSet.has(r.url));

    renderTaskProjectResourcesPicker(targetProjectId, prechecked);

    const customList = document.getElementById('sp-task-custom-resources-list');
    customList.innerHTML = '';
    customTaskRes.forEach((r) => addResourceRow('sp-task-custom-resources-list', r));

    const errEl = document.getElementById('sp-task-form-error');
    errEl.classList.add('hidden');
    errEl.textContent = '';

    document.getElementById('sp-task-modal')?.classList.remove('hidden');
}

function toggleAllTaskAssignees() {
    const inputs = Array.from(document.querySelectorAll('#sp-task-assignees-box input[type="checkbox"]'));
    if (inputs.length === 0) return;
    const allChecked = inputs.every((el) => el.checked);
    inputs.forEach((el) => { el.checked = !allChecked; });
}

async function handleTaskFormSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('sp-task-form-error');
    errEl.classList.add('hidden');

    const projectId = document.getElementById('sp-task-project')?.value;
    const assigneeIds = Array.from(document.querySelectorAll('#sp-task-assignees-box input:checked')).map((el) => el.value);

    const parentProj = state.projects.find((p) => String(p.id) === String(projectId));
    const parentResources = parentProj?.resources || [];
    const pickedParentResources = Array.from(document.querySelectorAll('#sp-task-project-resources-picker .sp-proj-res-check:checked'))
        .map((el) => parentResources[Number(el.getAttribute('data-res-index'))])
        .filter(Boolean);
    const customResources = readResourceRows('sp-task-custom-resources-list');

    const validation = validateProjectTaskPayload({
        project_id: projectId,
        title: document.getElementById('sp-task-title')?.value,
        description: document.getElementById('sp-task-desc')?.value,
        priority: document.getElementById('sp-task-priority')?.value,
        due_date: document.getElementById('sp-task-due')?.value || null,
        assigneeIds,
        resources: [...pickedParentResources, ...customResources]
    });

    if (!validation.valid) {
        errEl.textContent = validation.error;
        errEl.classList.remove('hidden');
        return;
    }

    const teamId = state.team?.id || state.team?.team_id || state.userData?.team_id;
    if (!teamId || !state.supabase) return;

    const btn = document.getElementById('sp-task-save-btn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
        if (state.editingTaskId) {
            const { error } = await state.supabase
                .from('squad_project_tasks')
                .update({
                    title: validation.data.title,
                    description: validation.data.description,
                    priority: validation.data.priority,
                    due_date: validation.data.due_date,
                    assigned_to: validation.data.assigneeIds[0],
                    resources: validation.data.resources
                })
                .eq('id', state.editingTaskId)
                .eq('team_id', teamId);
            if (error) throw error;
            notify('Task updated.', 'success');
        } else {
            const rows = validation.data.assigneeIds.map((uid) => ({
                project_id: validation.data.project_id,
                team_id: teamId,
                assigned_to: uid,
                assigned_by: state.user?.id || null,
                title: validation.data.title,
                description: validation.data.description,
                priority: validation.data.priority,
                due_date: validation.data.due_date,
                resources: validation.data.resources,
                status: 'todo'
            }));

            const { error } = await state.supabase.from('squad_project_tasks').insert(rows);
            if (error) throw error;
            notify(`Assigned task to ${rows.length} member${rows.length === 1 ? '' : 's'}.`, 'success');
        }

        closeModal('sp-task-modal');
        await loadSquadProjectsData();
    } catch (err) {
        console.error('Save task failed:', err);
        errEl.textContent = err?.message || 'Failed to save task.';
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Save Task';
    }
}

function deleteTask(taskId) {
    const task = state.tasks.find((t) => String(t.id) === String(taskId));
    if (!task) return;
    confirmAction(
        'Delete Task?',
        `Delete "${task.title}" assigned to ${task.assignee_name || 'member'}?`,
        async () => {
            try {
                const teamId = state.team?.id || state.team?.team_id;
                const { error } = await state.supabase
                    .from('squad_project_tasks')
                    .delete()
                    .eq('id', taskId)
                    .eq('team_id', teamId);
                if (error) throw error;
                notify('Task deleted.', 'info');
                await loadSquadProjectsData();
            } catch (err) {
                console.error('Delete task failed:', err);
                notify('Failed to delete task.', 'error');
            }
        }
    );
}

async function quickTaskStatus(taskId, nextStatus) {
    if (!state.supabase) return;
    const teamId = state.team?.id || state.team?.team_id;
    try {
        const { error } = await state.supabase
            .from('squad_project_tasks')
            .update({
                status: nextStatus,
                completed_at: nextStatus === 'completed' ? new Date().toISOString() : null
            })
            .eq('id', taskId)
            .eq('team_id', teamId);
        if (error) throw error;
        notify('Task status updated.', 'success');
        await loadSquadProjectsData();
    } catch (err) {
        console.error('Update task status failed:', err);
        notify('Unable to update task.', 'error');
    }
}

function openReviewModal(taskId) {
    ensureModalsMounted();
    state.reviewingTaskId = taskId;
    const task = state.tasks.find((t) => String(t.id) === String(taskId));
    if (!task) return;

    const body = document.getElementById('sp-review-modal-body');
    const subCheck = task.submission_link ? sanitizeResourceUrl(task.submission_link) : { valid: false };
    const deadline = formatDeadlineInfo(task.due_date, task.status, new Date());

    body.innerHTML = `
        <div class="space-y-1">
            <p class="text-[11px] font-mono uppercase text-b-muted">Assignee: ${escapeProjectHtml(task.assignee_name || 'Member')}</p>
            <h4 class="text-base font-bold text-white" dir="auto">${escapeProjectHtml(task.title)}</h4>
            <p class="text-xs text-b-muted">${escapeProjectHtml(deadline.dateText)} (${escapeProjectHtml(deadline.relativeText)})</p>
        </div>

        <div class="bg-b-bg border border-b-border rounded-xl p-3.5 space-y-2 text-xs">
            <p class="font-bold text-white">Member Deliverable</p>
            ${subCheck.valid ? `
                <a href="${escapeProjectHtml(subCheck.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-b-primary text-b-bg font-bold">
                    <span>Open Submitted Link</span>
                    <i class="fas fa-external-link-alt text-[10px]"></i>
                </a>
            ` : `<p class="text-b-muted italic">No submission URL provided yet.</p>`}
            ${task.submission_notes ? `<p class="text-b-text whitespace-pre-line pt-1" dir="auto">${escapeProjectHtml(task.submission_notes)}</p>` : ''}
        </div>

        <div>
            <label class="block text-xs font-bold text-b-text mb-1.5">Leader Feedback (Required if requesting changes)</label>
            <textarea id="sp-review-feedback" rows="3" placeholder="Add review comments or revision instructions..." dir="auto" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">${escapeProjectHtml(task.review_feedback || '')}</textarea>
        </div>

        <p id="sp-review-error" class="hidden text-xs font-semibold text-white bg-b-surface-card border border-b-primary/60 rounded-xl px-3 py-2"></p>

        <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-b-border">
            <button type="button" onclick="window.zdcProjects.submitLeaderReview('revision_requested')" class="px-4 py-2 rounded-xl bg-b-surface-card hover:bg-b-border border border-b-border text-white text-xs font-bold inline-flex items-center gap-1.5">
                <i class="fas fa-rotate-left"></i><span>Request Revision</span>
            </button>
            <button type="button" onclick="window.zdcProjects.submitLeaderReview('completed')" class="px-4 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold inline-flex items-center gap-1.5">
                <i class="fas fa-check"></i><span>Approve & Complete</span>
            </button>
        </div>
    `;

    document.getElementById('sp-review-modal')?.classList.remove('hidden');
}

async function submitLeaderReview(decision) {
    const taskId = state.reviewingTaskId;
    const teamId = state.team?.id || state.team?.team_id;
    const feedback = document.getElementById('sp-review-feedback')?.value?.trim() || '';
    const errEl = document.getElementById('sp-review-error');
    errEl.classList.add('hidden');

    if (decision === 'revision_requested' && !feedback) {
        errEl.textContent = 'Please explain what needs revision before sending back.';
        errEl.classList.remove('hidden');
        return;
    }

    try {
        const nowIso = new Date().toISOString();
        const { error } = await state.supabase
            .from('squad_project_tasks')
            .update({
                status: decision,
                review_feedback: feedback || null,
                reviewed_by: state.user?.id || null,
                reviewed_at: nowIso,
                completed_at: decision === 'completed' ? nowIso : null
            })
            .eq('id', taskId)
            .eq('team_id', teamId);
        if (error) throw error;

        notify(decision === 'completed' ? 'Task approved & marked completed.' : 'Revision requested.', 'success');
        closeModal('sp-review-modal');
        await loadSquadProjectsData();
    } catch (err) {
        console.error('Review save error:', err);
        errEl.textContent = err?.message || 'Failed to submit review.';
        errEl.classList.remove('hidden');
    }
}

async function studentStartTask(taskId) {
    if (!state.supabase || !state.user?.id) return;
    try {
        const { error } = await state.supabase
            .from('squad_project_tasks')
            .update({ status: 'in_progress' })
            .eq('id', taskId)
            .eq('assigned_to', state.user.id);
        if (error) throw error;
        notify('Task marked as In Progress.', 'success');
        await loadSquadProjectsData();
    } catch (err) {
        console.error('Start task failed:', err);
        notify('Unable to start task.', 'error');
    }
}

function openSubmitModal(taskId, readOnlyDetails = false) {
    ensureModalsMounted();
    state.submittingTaskId = taskId;
    const task = state.tasks.find((t) => String(t.id) === String(taskId));
    if (!task) return;

    const project = state.projects.find((p) => String(p.id) === String(task.project_id));
    const projectClosed = project?.status === 'completed';
    const deadline = formatDeadlineInfo(task.due_date, task.status, new Date());
    const statusMeta = getTaskStatusMeta(task, new Date());
    const body = document.getElementById('sp-submit-modal-body');

    body.innerHTML = `
        <div class="space-y-1.5">
            <div class="flex flex-wrap items-center gap-1.5">
                <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${statusMeta.pillClass}">
                    <i class="fas ${statusMeta.icon} text-[10px]"></i><span>${statusMeta.label}</span>
                </span>
                ${deadline.isOverdue ? `<span class="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-b-primary text-b-bg">Overdue</span>` : ''}
                ${project ? `<span class="text-xs text-b-muted">Project: ${escapeProjectHtml(project.title)}</span>` : ''}
            </div>
            <h4 class="text-base font-bold text-white" dir="auto">${escapeProjectHtml(task.title)}</h4>
            ${task.description ? `<p class="text-xs text-b-muted whitespace-pre-line" dir="auto">${escapeProjectHtml(task.description)}</p>` : ''}
            <p class="text-xs font-mono text-b-muted">Deadline: ${escapeProjectHtml(deadline.dateText)} &bull; ${escapeProjectHtml(deadline.relativeText)}</p>
        </div>

        ${task.resources && task.resources.length > 0 ? `
            <div class="space-y-1.5 pt-2 border-t border-b-border">
                <p class="text-xs font-bold text-white">Task Resources & Links</p>
                <div class="flex flex-wrap gap-1.5">
                    ${task.resources.map((res) => {
                        const cat = getResourceCategoryMeta(res.category);
                        const check = sanitizeResourceUrl(res.url);
                        if (!check.valid) return '';
                        return `
                            <a href="${escapeProjectHtml(check.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-b-bg hover:bg-b-surface-card border border-b-border text-xs font-semibold text-white">
                                <i class="fas ${cat.icon} text-b-primary text-[10px]"></i>
                                <span>${escapeProjectHtml(res.title)}</span>
                                <i class="fas fa-arrow-up-right-from-square text-[9px] text-b-muted"></i>
                            </a>
                        `;
                    }).join('')}
                </div>
            </div>
        ` : ''}

        ${task.review_feedback ? `
            <div class="bg-b-bg border border-b-primary/50 rounded-xl p-3 text-xs space-y-1">
                <p class="font-bold text-white"><i class="fas fa-comment-dots mr-1 text-b-primary"></i>Leader Review Feedback</p>
                <p class="text-b-muted whitespace-pre-line" dir="auto">${escapeProjectHtml(task.review_feedback)}</p>
            </div>
        ` : ''}

        ${(!readOnlyDetails || task.status !== 'completed') && !projectClosed && task.status !== 'completed' ? `
            <form id="sp-student-submit-form" class="space-y-3 pt-2 border-t border-b-border">
                <div>
                    <label class="block text-xs font-bold text-b-text mb-1.5">Work / Deliverable Link (GitHub PR, Drive, Figma...)</label>
                    <input id="sp-sub-link" type="text" placeholder="https://github.com/..." value="${escapeProjectHtml(task.submission_link || '')}" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">
                </div>
                <div>
                    <label class="block text-xs font-bold text-b-text mb-1.5">Progress / Completion Notes</label>
                    <textarea id="sp-sub-notes" rows="3" placeholder="Summarize what you implemented or test results..." dir="auto" class="w-full bg-b-bg border border-b-border focus:border-b-primary rounded-xl px-3.5 py-2.5 text-sm text-white outline-none">${escapeProjectHtml(task.submission_notes || '')}</textarea>
                </div>
                <p id="sp-sub-error" class="hidden text-xs font-semibold text-white bg-b-surface-card border border-b-primary/60 rounded-xl px-3 py-2"></p>
                <div class="flex justify-end gap-2 pt-1">
                    <button type="button" onclick="window.zdcProjects.closeModal('sp-submit-modal')" class="px-4 py-2 rounded-xl bg-b-surface-card border border-b-border text-xs font-semibold text-b-text">Close</button>
                    <button type="submit" id="sp-sub-btn" class="px-5 py-2 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold">Submit for Review</button>
                </div>
            </form>
        ` : `
            <div class="flex justify-end pt-2 border-t border-b-border">
                <button type="button" onclick="window.zdcProjects.closeModal('sp-submit-modal')" class="px-4 py-2 rounded-xl bg-b-primary text-b-bg text-xs font-bold">Close</button>
            </div>
        `}
    `;

    document.getElementById('sp-student-submit-form')?.addEventListener('submit', handleStudentTaskSubmit);
    document.getElementById('sp-submit-modal')?.classList.remove('hidden');
}

async function handleStudentTaskSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('sp-sub-error');
    errEl.classList.add('hidden');

    const validation = validateSubmissionPayload({
        submission_link: document.getElementById('sp-sub-link')?.value,
        submission_notes: document.getElementById('sp-sub-notes')?.value
    });

    if (!validation.valid) {
        errEl.textContent = validation.error;
        errEl.classList.remove('hidden');
        return;
    }

    const btn = document.getElementById('sp-sub-btn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';

    try {
        const { error } = await state.supabase
            .from('squad_project_tasks')
            .update({
                status: 'in_review',
                submission_link: validation.data.submission_link,
                submission_notes: validation.data.submission_notes,
                submitted_at: new Date().toISOString()
            })
            .eq('id', state.submittingTaskId)
            .eq('assigned_to', state.user.id);

        if (error) throw error;
        notify('Work submitted to your squad leader for review!', 'success');
        closeModal('sp-submit-modal');
        await loadSquadProjectsData();
    } catch (err) {
        console.error('Submit work failed:', err);
        errEl.textContent = err?.message || 'Failed to submit deliverable.';
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Submit for Review';
    }
}

function closeModal(id) {
    document.getElementById(id)?.classList.add('hidden');
}

async function copySchemaSql() {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(SCHEMA_SQL_SNIPPET);
            notify('SQL setup script copied to clipboard!', 'success');
        }
    } catch {
        notify('See docs/create_squad_projects_schema.sql in the project.', 'info');
    }
}

// Public window API for declarative event bindings
window.zdcProjects = {
    refresh: () => loadSquadProjectsData(),
    copySchemaSql,
    selectProject: (id) => {
        state.selectedProjectId = id;
        state.taskAssigneeFilter = 'all';
        renderSquadProjectsWorkspace();
    },
    setProjectFilter: (filter) => {
        state.projectStatusFilter = filter;
        renderSquadProjectsWorkspace();
    },
    setTaskStatusFilter: (filter) => {
        state.taskStatusFilter = filter;
        renderSquadProjectsWorkspace();
    },
    setTaskAssigneeFilter: (uid) => {
        state.taskAssigneeFilter = uid;
        renderSquadProjectsWorkspace();
    },
    toggleAssigneeFilter: (uid) => {
        state.taskAssigneeFilter = String(state.taskAssigneeFilter) === String(uid) ? 'all' : uid;
        renderSquadProjectsWorkspace();
    },
    setTaskSearch: (val) => {
        state.taskSearch = val;
        renderSquadProjectsWorkspace();
    },
    setStudentViewMode: (mode) => {
        state.studentViewMode = mode === 'projects' ? 'projects' : 'my_tasks';
        renderSquadProjectsWorkspace();
    },
    openProjectModal,
    openTaskModal,
    renderTaskProjectResourcesPicker,
    toggleAllTaskAssignees,
    addResourceRow,
    changeProjectStatus,
    deleteProject,
    deleteTask,
    quickTaskStatus,
    openReviewModal,
    submitLeaderReview,
    studentStartTask,
    openSubmitModal,
    closeModal
};
