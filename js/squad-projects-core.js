// js/squad-projects-core.js
// Pure, testable logic helpers for Squad Projects, Structured Resources,
// Member Task Assignment, Deadlines/Overdue detection, Submissions & Progress Tracking.

export const PROJECT_STATUSES = ['active', 'paused', 'completed'];
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'revision_requested', 'completed'];
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const RESOURCE_CATEGORIES = ['Docs', 'GitHub', 'Figma', 'Video', 'Dataset', 'Link'];

export function escapeProjectHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Strictly validates and normalizes user-entered URLs so only http: and https:
 * schemes are accepted. Blocks javascript:, data:, vbscript:, file:, etc.
 */
export function sanitizeResourceUrl(rawUrl) {
    const cleaned = String(rawUrl ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (!cleaned) {
        return { valid: false, url: '', reason: 'empty' };
    }

    const lowered = cleaned.toLowerCase();
    if (
        lowered.startsWith('javascript:') ||
        lowered.startsWith('data:') ||
        lowered.startsWith('vbscript:') ||
        lowered.startsWith('file:')
    ) {
        return { valid: false, url: '', reason: 'unsafe_scheme' };
    }

    const hasHttpScheme = /^https?:\/\//i.test(cleaned);
    const hasAnyScheme = /^[a-z][a-z0-9+.-]*:/i.test(cleaned);
    if (hasAnyScheme && !hasHttpScheme) {
        return { valid: false, url: '', reason: 'unsupported_scheme' };
    }

    const candidate = hasHttpScheme ? cleaned : `https://${cleaned}`;
    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return { valid: false, url: '', reason: 'unsupported_scheme' };
        }
        if (!parsed.hostname || !parsed.hostname.includes('.')) {
            // Allow localhost explicitly in dev environments
            if (parsed.hostname !== 'localhost') {
                return { valid: false, url: '', reason: 'invalid_host' };
            }
        }
        return { valid: true, url: parsed.toString(), reason: null };
    } catch {
        return { valid: false, url: '', reason: 'malformed_url' };
    }
}

export function normalizeResourceCategory(category) {
    const clean = String(category || 'Link').trim();
    const matched = RESOURCE_CATEGORIES.find((c) => c.toLowerCase() === clean.toLowerCase());
    return matched || 'Link';
}

export function getResourceCategoryMeta(category) {
    const cat = normalizeResourceCategory(category);
    switch (cat) {
        case 'Docs':
            return { category: 'Docs', icon: 'fa-file-lines', label: 'Docs' };
        case 'GitHub':
            return { category: 'GitHub', icon: 'fa-code-branch', label: 'GitHub' };
        case 'Figma':
            return { category: 'Figma', icon: 'fa-pen-ruler', label: 'Design' };
        case 'Video':
            return { category: 'Video', icon: 'fa-circle-play', label: 'Video' };
        case 'Dataset':
            return { category: 'Dataset', icon: 'fa-database', label: 'Dataset' };
        default:
            return { category: 'Link', icon: 'fa-link', label: 'Resource' };
    }
}

export function normalizeResourcesList(rawList = []) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const normalized = [];

    for (let i = 0; i < rawList.length; i += 1) {
        const item = rawList[i];
        if (!item || typeof item !== 'object') continue;
        const urlCheck = sanitizeResourceUrl(item.url);
        if (!urlCheck.valid) continue;

        const title = String(item.title || '').trim() || urlCheck.url;
        const category = normalizeResourceCategory(item.category);
        const notes = String(item.notes || '').trim();
        const dedupeKey = `${urlCheck.url}::${title.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        normalized.push({
            id: String(item.id || `res_${i}_${Math.abs(hashString(dedupeKey))}`),
            title,
            url: urlCheck.url,
            category,
            notes
        });
    }

    return normalized;
}

function hashString(input) {
    let h = 0;
    const str = String(input || '');
    for (let i = 0; i < str.length; i += 1) {
        h = (h << 5) - h + str.charCodeAt(i);
        h |= 0;
    }
    return h;
}

export function getProjectStatusMeta(status) {
    const clean = String(status || 'active').toLowerCase().trim();
    if (clean === 'paused') {
        return {
            key: 'paused',
            label: 'Paused',
            icon: 'fa-pause-circle',
            badgeClass: 'bg-b-surface text-b-muted border-b-border',
            accentClass: 'border-b-border'
        };
    }
    if (clean === 'completed') {
        return {
            key: 'completed',
            label: 'Closed',
            icon: 'fa-lock',
            badgeClass: 'bg-b-bg text-b-muted border-b-border',
            accentClass: 'border-b-border opacity-85'
        };
    }
    return {
        key: 'active',
        label: 'Active',
        icon: 'fa-bolt',
        badgeClass: 'bg-b-primary text-b-bg border-b-primary',
        accentClass: 'border-b-primary/40'
    };
}

export function isProjectTaskOverdue(task, now = new Date()) {
    if (!task || task.status === 'completed' || !task.due_date) {
        return false;
    }
    const dueMs = new Date(task.due_date).getTime();
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (Number.isNaN(dueMs) || Number.isNaN(nowMs)) {
        return false;
    }
    return dueMs < nowMs;
}

export function getEffectiveTaskState(task, now = new Date()) {
    const rawStatus = TASK_STATUSES.includes(String(task?.status || '').toLowerCase())
        ? String(task.status).toLowerCase()
        : 'todo';
    const isCompleted = rawStatus === 'completed';
    const isOverdue = !isCompleted && isProjectTaskOverdue(task, now);

    return {
        status: rawStatus,
        isOverdue,
        isCompleted,
        needsReview: rawStatus === 'in_review',
        needsRevision: rawStatus === 'revision_requested',
        isInProgress: rawStatus === 'in_progress',
        isTodo: rawStatus === 'todo'
    };
}

export function getTaskStatusMeta(task, now = new Date()) {
    const state = getEffectiveTaskState(task, now);
    if (state.isCompleted) {
        return {
            key: 'completed',
            label: 'Completed',
            icon: 'fa-check-circle',
            pillClass: 'bg-b-primary text-b-bg border-b-primary'
        };
    }
    if (state.needsReview) {
        return {
            key: 'in_review',
            label: 'In Review',
            icon: 'fa-hourglass-half',
            pillClass: 'bg-b-surface-card text-white border-b-primary/60'
        };
    }
    if (state.needsRevision) {
        return {
            key: 'revision_requested',
            label: 'Revision Needed',
            icon: 'fa-rotate-left',
            pillClass: 'bg-b-surface-card text-white border-white/50'
        };
    }
    if (state.isInProgress) {
        return {
            key: 'in_progress',
            label: 'In Progress',
            icon: 'fa-spinner',
            pillClass: 'bg-b-surface-card text-b-text border-b-border'
        };
    }
    return {
        key: 'todo',
        label: 'To Do',
        icon: 'fa-circle-dot',
        pillClass: 'bg-b-bg text-b-muted border-b-border'
    };
}

export function getPriorityMeta(priority) {
    const clean = String(priority || 'medium').toLowerCase().trim();
    if (clean === 'urgent') return { key: 'urgent', label: 'Urgent', icon: 'fa-angles-up' };
    if (clean === 'high') return { key: 'high', label: 'High', icon: 'fa-arrow-up' };
    if (clean === 'low') return { key: 'low', label: 'Low', icon: 'fa-arrow-down' };
    return { key: 'medium', label: 'Medium', icon: 'fa-minus' };
}

export function formatDeadlineInfo(dueDate, status = 'todo', now = new Date()) {
    if (!dueDate) {
        return {
            hasDeadline: false,
            isOverdue: false,
            dateText: 'No deadline',
            relativeText: 'Flexible timeline'
        };
    }

    const due = new Date(dueDate);
    const nowDate = now instanceof Date ? now : new Date(now);
    if (Number.isNaN(due.getTime())) {
        return {
            hasDeadline: false,
            isOverdue: false,
            dateText: 'No deadline',
            relativeText: 'Flexible timeline'
        };
    }

    const dateText = due.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
    });

    if (String(status).toLowerCase() === 'completed') {
        return {
            hasDeadline: true,
            isOverdue: false,
            dateText,
            relativeText: 'Completed'
        };
    }

    const diffMs = due.getTime() - nowDate.getTime();
    const absMs = Math.abs(diffMs);
    const mins = Math.max(1, Math.floor(absMs / 60000));
    const hours = Math.floor(absMs / 3600000);
    const days = Math.floor(absMs / 86400000);

    let span;
    if (days >= 1) span = `${days}d`;
    else if (hours >= 1) span = `${hours}h`;
    else span = `${mins}m`;

    if (diffMs < 0) {
        return {
            hasDeadline: true,
            isOverdue: true,
            dateText,
            relativeText: `Overdue by ${span}`
        };
    }

    return {
        hasDeadline: true,
        isOverdue: false,
        dateText,
        relativeText: `Due in ${span}`
    };
}

export function computeProjectProgress(tasks = [], members = [], now = new Date()) {
    const taskList = Array.isArray(tasks) ? tasks : [];
    const memberList = Array.isArray(members) ? members : [];

    let completed = 0;
    let inReview = 0;
    let inProgress = 0;
    let revisionRequested = 0;
    let todo = 0;
    let overdue = 0;

    const perMemberMap = new Map();

    for (const member of memberList) {
        if (!member || !member.id) continue;
        perMemberMap.set(String(member.id), {
            memberId: String(member.id),
            fullName: String(member.full_name || member.name || 'Squad Member').trim(),
            avatarUrl: member.avatar_url || '',
            role: member.role || 'student',
            total: 0,
            completed: 0,
            inReview: 0,
            inProgress: 0,
            revisionRequested: 0,
            todo: 0,
            overdue: 0,
            completionPercent: 0
        });
    }

    for (const task of taskList) {
        if (!task) continue;
        const state = getEffectiveTaskState(task, now);
        if (state.isCompleted) completed += 1;
        else if (state.needsReview) inReview += 1;
        else if (state.needsRevision) revisionRequested += 1;
        else if (state.isInProgress) inProgress += 1;
        else todo += 1;

        if (state.isOverdue) overdue += 1;

        if (task.assigned_to) {
            const uid = String(task.assigned_to);
            if (!perMemberMap.has(uid)) {
                perMemberMap.set(uid, {
                    memberId: uid,
                    fullName: String(task.assignee_name || 'Former Member').trim(),
                    avatarUrl: '',
                    role: 'student',
                    total: 0,
                    completed: 0,
                    inReview: 0,
                    inProgress: 0,
                    revisionRequested: 0,
                    todo: 0,
                    overdue: 0,
                    completionPercent: 0
                });
            }
            const entry = perMemberMap.get(uid);
            entry.total += 1;
            if (state.isCompleted) entry.completed += 1;
            else if (state.needsReview) entry.inReview += 1;
            else if (state.needsRevision) entry.revisionRequested += 1;
            else if (state.isInProgress) entry.inProgress += 1;
            else entry.todo += 1;
            if (state.isOverdue) entry.overdue += 1;
        }
    }

    const memberStats = Array.from(perMemberMap.values())
        .map((entry) => ({
            ...entry,
            active: entry.inProgress + entry.todo + entry.revisionRequested,
            completionPercent: entry.total > 0 ? Math.round((entry.completed / entry.total) * 100) : 0
        }))
        .sort((a, b) => {
            if (b.overdue !== a.overdue) return b.overdue - a.overdue;
            if (b.total !== a.total) return b.total - a.total;
            return a.fullName.localeCompare(b.fullName);
        });

    const total = taskList.length;
    const completionPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
        total,
        completed,
        inReview,
        inProgress,
        revisionRequested,
        todo,
        overdue,
        completionPercent,
        memberStats
    };
}

export function filterProjects(projects = [], statusFilter = 'all') {
    const cleanFilter = String(statusFilter || 'all').toLowerCase().trim();
    const order = { active: 0, paused: 1, completed: 2 };

    return (Array.isArray(projects) ? projects : [])
        .filter((proj) => {
            if (!proj) return false;
            const st = String(proj.status || 'active').toLowerCase();
            if (cleanFilter === 'all') return true;
            return st === cleanFilter;
        })
        .sort((a, b) => {
            const rankA = order[String(a.status || 'active').toLowerCase()] ?? 9;
            const rankB = order[String(b.status || 'active').toLowerCase()] ?? 9;
            if (rankA !== rankB) return rankA - rankB;
            const tA = new Date(a.updated_at || a.created_at || 0).getTime();
            const tB = new Date(b.updated_at || b.created_at || 0).getTime();
            return tB - tA;
        });
}

export function filterProjectTasks(
    tasks = [],
    { projectId = 'all', assigneeId = 'all', statusFilter = 'all', search = '', now = new Date() } = {}
) {
    const cleanStatus = String(statusFilter || 'all').toLowerCase().trim();
    const cleanSearch = String(search || '').toLowerCase().trim();

    return (Array.isArray(tasks) ? tasks : [])
        .filter((task) => {
            if (!task) return false;
            if (projectId !== 'all' && String(task.project_id) !== String(projectId)) return false;
            if (assigneeId !== 'all' && String(task.assigned_to) !== String(assigneeId)) return false;

            const state = getEffectiveTaskState(task, now);
            if (cleanStatus === 'overdue' && !state.isOverdue) return false;
            else if (cleanStatus === 'pending' && state.isCompleted) return false;
            else if (cleanStatus === 'active' && (state.isCompleted || state.needsReview)) return false;
            else if (TASK_STATUSES.includes(cleanStatus) && state.status !== cleanStatus) return false;

            if (cleanSearch) {
                const haystack = `${task.title || ''} ${task.description || ''} ${task.assignee_name || ''}`.toLowerCase();
                if (!haystack.includes(cleanSearch)) return false;
            }
            return true;
        })
        .sort((a, b) => {
            const sA = getEffectiveTaskState(a, now);
            const sB = getEffectiveTaskState(b, now);
            if (sA.isOverdue !== sB.isOverdue) return sA.isOverdue ? -1 : 1;
            if (sA.needsReview !== sB.needsReview) return sA.needsReview ? -1 : 1;
            if (sA.isCompleted !== sB.isCompleted) return sA.isCompleted ? 1 : -1;

            const dueA = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
            const dueB = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;
            if (dueA !== dueB) return dueA - dueB;

            return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        });
}

export function validateProjectPayload(payload = {}) {
    const title = String(payload.title || '').trim();
    if (title.length < 2) {
        return { valid: false, error: 'Project title must be at least 2 characters.' };
    }

    const description = String(payload.description || '').trim();
    const rawStatus = String(payload.status || 'active').toLowerCase().trim();
    const status = PROJECT_STATUSES.includes(rawStatus) ? rawStatus : 'active';

    let due_date = null;
    if (payload.due_date) {
        const parsed = new Date(payload.due_date);
        if (Number.isNaN(parsed.getTime())) {
            return { valid: false, error: 'Invalid project deadline date.' };
        }
        due_date = parsed.toISOString();
    }

    const rawResources = Array.isArray(payload.resources) ? payload.resources : [];
    for (const r of rawResources) {
        if (!r || (!r.url && !r.title)) continue;
        const urlCheck = sanitizeResourceUrl(r.url);
        if (!urlCheck.valid) {
            return {
                valid: false,
                error: `Invalid or unsafe resource URL${r.title ? ` for "${r.title}"` : ''}. Use http:// or https:// links only.`
            };
        }
    }

    return {
        valid: true,
        data: {
            title,
            description,
            status,
            due_date,
            resources: normalizeResourcesList(rawResources)
        }
    };
}

export function validateProjectTaskPayload(payload = {}) {
    const title = String(payload.title || '').trim();
    if (title.length < 2) {
        return { valid: false, error: 'Task title must be at least 2 characters.' };
    }

    const projectId = String(payload.project_id || '').trim();
    if (!projectId) {
        return { valid: false, error: 'Please select a project for this task.' };
    }

    const assigneeList = Array.isArray(payload.assigneeIds)
        ? payload.assigneeIds.map((id) => String(id).trim()).filter(Boolean)
        : payload.assigned_to
            ? [String(payload.assigned_to).trim()]
            : [];
    const uniqueAssignees = Array.from(new Set(assigneeList));
    if (uniqueAssignees.length === 0) {
        return { valid: false, error: 'Please assign this task to at least one squad member.' };
    }

    const rawPriority = String(payload.priority || 'medium').toLowerCase().trim();
    const priority = TASK_PRIORITIES.includes(rawPriority) ? rawPriority : 'medium';

    let due_date = null;
    if (payload.due_date) {
        const parsed = new Date(payload.due_date);
        if (Number.isNaN(parsed.getTime())) {
            return { valid: false, error: 'Invalid task deadline date.' };
        }
        due_date = parsed.toISOString();
    }

    const rawResources = Array.isArray(payload.resources) ? payload.resources : [];
    for (const r of rawResources) {
        if (!r || (!r.url && !r.title)) continue;
        const urlCheck = sanitizeResourceUrl(r.url);
        if (!urlCheck.valid) {
            return {
                valid: false,
                error: `Invalid or unsafe task resource URL${r.title ? ` for "${r.title}"` : ''}.`
            };
        }
    }

    return {
        valid: true,
        data: {
            project_id: projectId,
            title,
            description: String(payload.description || '').trim(),
            assigneeIds: uniqueAssignees,
            priority,
            due_date,
            resources: normalizeResourcesList(rawResources)
        }
    };
}

export function validateSubmissionPayload({ submission_link = '', submission_notes = '' } = {}) {
    const trimmedLink = String(submission_link || '').trim();
    const trimmedNotes = String(submission_notes || '').trim();

    if (!trimmedLink && !trimmedNotes) {
        return { valid: false, error: 'Provide a deliverable link or work notes before submitting.' };
    }

    let safeLink = null;
    if (trimmedLink) {
        const check = sanitizeResourceUrl(trimmedLink);
        if (!check.valid) {
            return { valid: false, error: 'Submission URL must be a valid http:// or https:// link.' };
        }
        safeLink = check.url;
    }

    return {
        valid: true,
        data: {
            submission_link: safeLink,
            submission_notes: trimmedNotes
        }
    };
}

export function toLocalDateTimeInputValue(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const mins = pad(date.getMinutes());
    return `${year}-${month}-${day}T${hours}:${mins}`;
}
