// js/overview-tasks-core.js
// Pure, testable overview task categorization, filtering, grouping, and clean card rendering helpers.

export function escapeOverviewHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function buildCourseTitleMap(courses = []) {
    const map = new Map();
    if (!Array.isArray(courses)) return map;

    for (const course of courses) {
        if (!course) continue;
        const title = String(course.title || '').trim();
        if (!title) continue;
        if (course.id !== undefined && course.id !== null) {
            map.set(String(course.id), title);
        }
        if (course.course_id !== undefined && course.course_id !== null) {
            map.set(String(course.course_id), title);
        }
    }
    return map;
}

export function getTaskTypeMeta(type) {
    const normalized = String(type || 'video').toLowerCase().trim();
    if (normalized === 'quiz') {
        return { key: 'quiz', label: 'Quiz', icon: 'fa-clipboard-question' };
    }
    if (normalized === 'project') {
        return { key: 'project', label: 'Project', icon: 'fa-code-branch' };
    }
    if (normalized === 'custom' || normalized === 'task' || normalized === 'text') {
        return { key: 'task', label: 'Task', icon: 'fa-tasks' };
    }
    return { key: 'video', label: 'Video', icon: 'fa-play' };
}

export function formatTaskShortDate(dateValue) {
    if (!dateValue) return '';
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function toSet(input) {
    if (input instanceof Set) return input;
    if (Array.isArray(input)) return new Set(input);
    return new Set();
}

export function prepareOverviewTasks({
    tasks = [],
    completedProjects = new Set(),
    passedQuizzes = new Set(),
    completedMats = new Set(),
    currentWeek = null,
    courses = []
} = {}) {
    const projSet = toSet(completedProjects);
    const quizSet = toSet(passedQuizzes);
    const matSet = toSet(completedMats);
    const courseMap = buildCourseTitleMap(courses);

    const weekId = currentWeek?.id || null;
    const weekStart = currentWeek?.start ? new Date(currentWeek.start) : null;

    const items = [];

    for (const rawTask of Array.isArray(tasks) ? tasks : []) {
        if (!rawTask) continue;
        const rawDate = rawTask.due_date || rawTask.created_at || rawTask.start_date;
        const taskDate = rawDate ? new Date(rawDate) : null;
        if (!taskDate || Number.isNaN(taskDate.getTime())) continue;

        let isCompleted = false;
        if (rawTask.type === 'project') isCompleted = projSet.has(rawTask.content_id);
        else if (rawTask.type === 'quiz') isCompleted = quizSet.has(rawTask.content_id);
        else isCompleted = matSet.has(rawTask.content_id);

        const isCurrentWeek = weekId !== null && rawTask.week_id === weekId;
        const isPastTask = Boolean(weekStart && !Number.isNaN(weekStart.getTime()) && taskDate < weekStart && !isCurrentWeek);

        if (!isCurrentWeek && !(isPastTask && !isCompleted)) {
            continue;
        }

        const isOverdue = !isCurrentWeek && isPastTask && !isCompleted;
        const statusKey = isCompleted ? 'completed' : (isOverdue ? 'overdue' : 'active');
        const resolvedId = rawTask.id || rawTask.task_id || '';
        const hasCourse =
            rawTask.course_id !== undefined &&
            rawTask.course_id !== null &&
            String(rawTask.course_id).trim() !== '' &&
            String(rawTask.course_id) !== 'null' &&
            String(rawTask.course_id) !== 'undefined';

        const courseTitle =
            rawTask.course_title ||
            (hasCourse ? courseMap.get(String(rawTask.course_id)) || '' : '');

        items.push({
            ...rawTask,
            resolvedId,
            isCompleted,
            isOverdue,
            statusKey,
            hasCourse,
            courseTitle,
            dueLabel: rawTask.due_date ? formatTaskShortDate(rawTask.due_date) : '',
            typeMeta: getTaskTypeMeta(rawTask.type)
        });
    }

    items.sort((a, b) => {
        if (a.isOverdue && !b.isOverdue) return -1;
        if (!a.isOverdue && b.isOverdue) return 1;
        if (!a.isCompleted && b.isCompleted) return -1;
        if (a.isCompleted && !b.isCompleted) return 1;
        const timeA = new Date(a.created_at || a.due_date || 0).getTime() || 0;
        const timeB = new Date(b.created_at || b.due_date || 0).getTime() || 0;
        return timeB - timeA;
    });

    const total = items.length;
    const overdue = items.filter((t) => t.isOverdue && !t.isCompleted).length;
    const active = items.filter((t) => !t.isOverdue && !t.isCompleted).length;
    const completed = items.filter((t) => t.isCompleted).length;
    const pending = overdue + active;
    const completionPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
        items,
        counts: {
            total,
            overdue,
            active,
            pending,
            completed,
            completionPercent
        }
    };
}

export function filterOverviewTasks(items = [], filterKey = 'all') {
    const list = Array.isArray(items) ? items : [];
    if (filterKey === 'pending') return list.filter((t) => !t.isCompleted);
    if (filterKey === 'overdue') return list.filter((t) => t.isOverdue && !t.isCompleted);
    if (filterKey === 'completed') return list.filter((t) => t.isCompleted);
    return list;
}

export function groupOverviewTasks(items = []) {
    const overdue = [];
    const active = [];
    const completed = [];

    for (const item of Array.isArray(items) ? items : []) {
        if (item.isCompleted) completed.push(item);
        else if (item.isOverdue) overdue.push(item);
        else active.push(item);
    }

    return { overdue, active, completed };
}

export function buildOverviewProgressHtml(counts) {
    if (!counts || counts.total <= 0) return '';
    const allDone = counts.completed === counts.total;
    const pillClass = allDone
        ? 'bg-b-primary text-b-bg border-b-primary'
        : 'bg-white/5 text-gray-200 border-white/10';
    const icon = allDone ? 'fa-check-circle' : 'fa-list-check';

    return `
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap shrink-0 ${pillClass}">
            <i class="fas ${icon} text-[10px]"></i>
            <span>${counts.completed}/${counts.total} Done</span>
        </span>
    `;
}

export function buildOverviewToolbarHtml(counts, activeFilter = 'all') {
    if (!counts || counts.total <= 0) return '';

    const tabs = [
        { key: 'all', label: 'All', count: counts.total },
        { key: 'pending', label: 'To Do', count: counts.pending }
    ];

    if (counts.overdue > 0) {
        tabs.push({ key: 'overdue', label: 'Overdue', count: counts.overdue });
    }

    tabs.push({ key: 'completed', label: 'Done', count: counts.completed });

    return `
        <div class="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Filter weekly tasks">
            ${tabs
                .map((tab) => {
                    const isActive = activeFilter === tab.key;
                    const btnClasses = isActive
                        ? 'bg-b-primary text-b-bg border-b-primary shadow-sm'
                        : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10 border-white/10';
                    const countClasses = isActive
                        ? 'bg-black/15 text-b-bg'
                        : 'bg-black/40 text-gray-300';

                    return `
                        <button type="button"
                                role="tab"
                                aria-selected="${isActive ? 'true' : 'false'}"
                                onclick="window.setOverviewTaskFilter('${tab.key}')"
                                class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all whitespace-nowrap shrink-0 ${btnClasses}">
                            <span>${tab.label}</span>
                            <span class="px-1.5 py-0.5 rounded-md text-[10px] leading-none font-mono ${countClasses}">${tab.count}</span>
                        </button>
                    `;
                })
                .join('')}
        </div>
    `;
}

export function buildOverviewTaskCardHtml(task, { allowDelete = false } = {}) {
    const taskId = String(task.resolvedId || task.id || task.task_id || '');
    const escapedTaskId = escapeOverviewHtml(taskId);
    const title = String(task.title || 'Untitled Task');
    const escapedTitle = escapeOverviewHtml(title);
    const typeMeta = task.typeMeta || getTaskTypeMeta(task.type);

    const hasCourse =
        Boolean(task.hasCourse) ||
        (task.course_id !== undefined &&
            task.course_id !== null &&
            String(task.course_id).trim() !== '' &&
            String(task.course_id) !== 'null' &&
            String(task.course_id) !== 'undefined');

    let cardTone = 'bg-[#121212] border-white/10 hover:border-white/25';
    let statusBadge = `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-white/10 text-white border border-white/20 text-[11px] font-bold whitespace-nowrap shrink-0"><i class="fas fa-clock text-[10px]"></i><span>Active</span></span>`;

    if (task.isCompleted) {
        cardTone = 'bg-black/40 border-white/5 hover:border-white/20 opacity-75 hover:opacity-100';
        statusBadge = `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-white/5 text-gray-300 border border-white/15 text-[11px] font-bold whitespace-nowrap shrink-0"><i class="fas fa-check text-[10px]"></i><span>Completed</span></span>`;
    } else if (task.isOverdue) {
        cardTone = 'bg-[#161616] border-white/30 hover:border-white/50 shadow-sm';
        statusBadge = `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-b-primary text-b-bg text-[11px] font-black whitespace-nowrap shrink-0"><i class="fas fa-exclamation-triangle text-[10px]"></i><span>Overdue</span></span>`;
    }

    const metaParts = [];
    if (task.courseTitle) {
        metaParts.push(
            `<span class="inline-flex items-center gap-1.5 min-w-0 max-w-full text-gray-400"><i class="fas fa-book-open text-[9px] text-gray-500 shrink-0"></i><span dir="auto" class="truncate">${escapeOverviewHtml(task.courseTitle)}</span></span>`
        );
    }
    if (task.dueLabel) {
        metaParts.push(
            `<span class="inline-flex items-center gap-1.5 whitespace-nowrap text-gray-500"><i class="far fa-calendar text-[9px] shrink-0"></i><span>Due ${escapeOverviewHtml(task.dueLabel)}</span></span>`
        );
    }

    const metaHtml =
        metaParts.length > 0
            ? `<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-tight">${metaParts.join('')}</div>`
            : '';

    const hasStarted = task.stats && (task.stats.started_count > 0 || task.stats.completed_count > 0);
    const deleteTitle = hasStarted
        ? 'Delete Task (Warning: some students already started)'
        : 'Delete Task';

    const deleteBtn = allowDelete
        ? `<button type="button"
                   onclick="event.stopPropagation(); window.unassignTask('${escapedTaskId}')"
                   class="h-7 px-2.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-400 hover:text-white inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold transition-all whitespace-nowrap shrink-0"
                   aria-label="Delete Task"
                   title="${escapeOverviewHtml(deleteTitle)}">
                <i class="fas fa-trash-alt text-[10px]"></i>
                <span class="hidden sm:inline">Remove</span>
           </button>`
        : '';

    const hasValidContent =
        task.content_id !== undefined &&
        task.content_id !== null &&
        String(task.content_id) !== 'null' &&
        String(task.content_id) !== 'undefined';

    const openAction = hasCourse
        ? `<a href="course-player.html?id=${encodeURIComponent(task.course_id)}${hasValidContent ? `&content=${encodeURIComponent(task.content_id)}` : ''}&task_id=${encodeURIComponent(taskId)}"
              onclick="event.stopPropagation();"
              class="h-7 px-3 rounded-lg bg-white/10 hover:bg-b-primary border border-white/15 hover:border-b-primary text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0">
              <span>${task.isCompleted ? 'Review' : 'Open'}</span>
              <i class="fas fa-external-link-alt text-[10px]"></i>
           </a>`
        : `<button type="button"
                   onclick="event.stopPropagation(); window.openUnifiedTaskModal('${escapedTaskId}')"
                   class="h-7 px-3 rounded-lg bg-white/10 hover:bg-b-primary border border-white/15 hover:border-b-primary text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0">
               <span>${task.isCompleted ? 'Review' : 'View'}</span>
               <i class="fas fa-arrow-right text-[10px]"></i>
           </button>`;

    return `
        <article onclick="window.openUnifiedTaskModal('${escapedTaskId}')"
                 class="rounded-xl border p-3 sm:p-3.5 transition-all cursor-pointer group ${cardTone}">
            <div class="flex items-center justify-between gap-2 mb-2">
                <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[11px] font-semibold text-gray-200 whitespace-nowrap shrink-0">
                    <i class="fas ${typeMeta.icon} text-[10px] text-b-primary"></i>
                    <span>${typeMeta.label}</span>
                </span>
                ${statusBadge}
            </div>

            <div class="min-w-0">
                <h4 class="font-bold text-[14px] sm:text-[15px] leading-snug break-words transition-colors ${task.isCompleted ? 'line-through text-gray-400' : 'text-white group-hover:text-b-primary'}"
                    dir="auto"
                    title="${escapedTitle}">
                    ${escapedTitle}
                </h4>
                ${metaHtml}
            </div>

            <div class="mt-2.5 pt-2 border-t border-white/5 flex items-center justify-between gap-2">
                <button type="button"
                        onclick="event.stopPropagation(); window.openUnifiedTaskModal('${escapedTaskId}')"
                        class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-400 hover:text-white py-1 px-2 -ml-2 rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap shrink-0">
                    <i class="fas fa-info-circle text-[10px]"></i>
                    <span>Details</span>
                </button>
                <div class="flex items-center gap-2 shrink-0">
                    ${deleteBtn}
                    ${openAction}
                </div>
            </div>
        </article>
    `;
}

function buildSectionHeaderHtml(label, count, extraRightHtml = '') {
    return `
        <div class="flex items-center justify-between gap-2 pt-0.5 pb-1">
            <div class="flex items-center gap-2 min-w-0">
                <span class="text-[10px] font-black uppercase tracking-[0.14em] text-gray-400 whitespace-nowrap">${escapeOverviewHtml(label)}</span>
                <span class="px-1.5 py-0.5 rounded-md bg-white/5 border border-white/10 text-[10px] font-mono text-gray-300 leading-none">${count}</span>
            </div>
            ${extraRightHtml}
        </div>
    `;
}

export function buildOverviewListHtml({ prepared, activeFilter = 'all', allowDelete = false } = {}) {
    const items = prepared?.items || [];
    const filtered = filterOverviewTasks(items, activeFilter);

    if (filtered.length === 0) {
        if (activeFilter === 'pending' && items.length > 0) {
            return `
                <div class="text-center text-gray-400 py-10 px-4 border border-dashed border-white/10 rounded-2xl bg-black/25">
                    <i class="fas fa-check-circle text-b-primary text-3xl mb-2.5"></i>
                    <p class="font-bold text-base text-white">All caught up!</p>
                    <p class="text-xs text-gray-400 mt-1">You have no pending tasks left in this cycle.</p>
                    <button type="button"
                            onclick="window.setOverviewTaskFilter('all')"
                            class="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-all">
                        <span>Show Completed Tasks</span>
                    </button>
                </div>
            `;
        }

        return `
            <div class="text-center text-gray-400 py-10 px-4 border border-dashed border-white/10 rounded-2xl bg-black/25">
                <i class="fas fa-filter text-gray-500 text-2xl mb-2.5"></i>
                <p class="font-bold text-sm text-white">No tasks in this view</p>
                <button type="button"
                        onclick="window.setOverviewTaskFilter('all')"
                        class="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-all">
                    <span>Show All Tasks</span>
                </button>
            </div>
        `;
    }

    const clearOverdueBtn = allowDelete
        ? `<button type="button"
                   onclick="window.clearOverdueTasks()"
                   class="inline-flex items-center gap-1.5 text-[11px] bg-white/10 hover:bg-b-primary text-gray-200 border border-white/15 px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap shrink-0">
                <i class="fas fa-trash-alt text-[10px]"></i>
                <span>Clear Overdue</span>
           </button>`
        : '';

    if (activeFilter !== 'all') {
        let headerHtml = '';
        if (activeFilter === 'overdue' && allowDelete) {
            headerHtml = `
                <div class="flex items-center justify-between gap-2 bg-white/5 border border-white/15 rounded-xl px-3.5 py-2 mb-2.5">
                    <span class="text-xs text-gray-200 font-bold inline-flex items-center gap-1.5">
                        <i class="fas fa-exclamation-triangle text-b-primary"></i>
                        <span>${filtered.length} overdue ${filtered.length === 1 ? 'task' : 'tasks'} from previous cycles</span>
                    </span>
                    ${clearOverdueBtn}
                </div>
            `;
        }
        return `<div class="space-y-2.5">${headerHtml}${filtered.map((t) => buildOverviewTaskCardHtml(t, { allowDelete })).join('')}</div>`;
    }

    const grouped = groupOverviewTasks(filtered);
    const hasMultipleGroups =
        [grouped.overdue.length > 0, grouped.active.length > 0, grouped.completed.length > 0].filter(Boolean).length > 1;

    const sections = [];

    if (grouped.overdue.length > 0) {
        const overdueBanner = `
            <div class="flex flex-wrap items-center justify-between gap-2 bg-white/5 border border-white/15 rounded-xl px-3.5 py-2 mb-2">
                <span class="text-xs text-gray-200 font-bold inline-flex items-center gap-1.5">
                    <i class="fas fa-exclamation-triangle text-b-primary"></i>
                    <span>Overdue (${grouped.overdue.length})</span>
                </span>
                ${clearOverdueBtn}
            </div>
        `;
        sections.push(
            `<div class="space-y-2">${overdueBanner}${grouped.overdue
                .map((t) => buildOverviewTaskCardHtml(t, { allowDelete }))
                .join('')}</div>`
        );
    }

    if (grouped.active.length > 0) {
        const activeHeader = hasMultipleGroups ? buildSectionHeaderHtml('This Week', grouped.active.length) : '';
        sections.push(
            `<div class="space-y-2">${activeHeader}${grouped.active
                .map((t) => buildOverviewTaskCardHtml(t, { allowDelete }))
                .join('')}</div>`
        );
    }

    if (grouped.completed.length > 0) {
        const completedHeader = hasMultipleGroups ? buildSectionHeaderHtml('Completed', grouped.completed.length) : '';
        sections.push(
            `<div class="space-y-2">${completedHeader}${grouped.completed
                .map((t) => buildOverviewTaskCardHtml(t, { allowDelete }))
                .join('')}</div>`
        );
    }

    return `<div class="space-y-3.5">${sections.join('')}</div>`;
}
