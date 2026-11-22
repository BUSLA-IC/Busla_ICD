import test from 'node:test';
import assert from 'node:assert/strict';
import {
    escapeOverviewHtml,
    buildCourseTitleMap,
    getTaskTypeMeta,
    prepareOverviewTasks,
    filterOverviewTasks,
    groupOverviewTasks,
    buildOverviewProgressHtml,
    buildOverviewToolbarHtml,
    buildOverviewTaskCardHtml,
    buildOverviewListHtml
} from './overview-tasks-core.js';

const CURRENT_WEEK = {
    id: '2026-11-21',
    start: new Date('2026-11-21T00:00:00.000Z'),
    end: new Date('2026-11-27T23:59:59.000Z')
};

const COURSES = [
    { id: 'c1', title: 'Digital IC Design Fundamentals' },
    { id: 'c2', course_id: 'c2_alt', title: 'RTL Verilog Bootcamp' }
];

test('prepareOverviewTasks categorizes current, overdue, completed tasks and computes counts', () => {
    const tasks = [
        {
            id: 't1',
            type: 'video',
            content_id: 'm1',
            course_id: 'c1',
            title: 'مقدمة إلى مجال تصميم الدوائر',
            week_id: '2026-11-21',
            due_date: '2026-11-25T12:00:00.000Z',
            created_at: '2026-11-21T10:00:00.000Z'
        },
        {
            id: 't2',
            type: 'quiz',
            content_id: 'q1',
            course_id: 'c1',
            title: 'Introduction to Digital IC Quiz',
            week_id: '2026-11-21',
            due_date: '2026-11-26T12:00:00.000Z',
            created_at: '2026-11-21T11:00:00.000Z'
        },
        {
            id: 't3',
            type: 'project',
            content_id: 'p1',
            course_id: 'c2_alt',
            title: 'ALU RTL Implementation',
            week_id: '2026-11-14',
            due_date: '2026-11-18T12:00:00.000Z',
            created_at: '2026-11-14T10:00:00.000Z'
        },
        {
            id: 't4',
            type: 'video',
            content_id: 'm_old_done',
            course_id: 'c1',
            title: 'Old Completed Lesson',
            week_id: '2026-11-14',
            due_date: '2026-11-16T12:00:00.000Z',
            created_at: '2026-11-14T09:00:00.000Z'
        }
    ];

    const prepared = prepareOverviewTasks({
        tasks,
        completedProjects: new Set(),
        passedQuizzes: new Set(['q1']),
        completedMats: new Set(['m_old_done']),
        currentWeek: CURRENT_WEEK,
        courses: COURSES
    });

    // Old completed lesson is excluded from active overview (matches existing behavior)
    assert.equal(prepared.items.length, 3);
    assert.deepEqual(
        prepared.items.map((t) => t.id),
        ['t3', 't1', 't2'] // Overdue first, then Active, then Completed
    );

    assert.equal(prepared.items[0].statusKey, 'overdue');
    assert.equal(prepared.items[0].courseTitle, 'RTL Verilog Bootcamp');
    assert.equal(prepared.items[1].statusKey, 'active');
    assert.equal(prepared.items[1].courseTitle, 'Digital IC Design Fundamentals');
    assert.equal(prepared.items[2].statusKey, 'completed');

    assert.deepEqual(prepared.counts, {
        total: 3,
        overdue: 1,
        active: 1,
        pending: 2,
        completed: 1,
        completionPercent: 33
    });
});

test('filterOverviewTasks & groupOverviewTasks handle all filter keys', () => {
    const prepared = prepareOverviewTasks({
        tasks: [
            { id: 't1', type: 'video', content_id: 'm1', title: 'Video 1', week_id: '2026-11-21', created_at: '2026-11-21T10:00:00Z' },
            { id: 't2', type: 'quiz', content_id: 'q1', title: 'Quiz 1', week_id: '2026-11-21', created_at: '2026-11-21T11:00:00Z' },
            { id: 't3', type: 'project', content_id: 'p1', title: 'Overdue Project', week_id: '2026-11-14', due_date: '2026-11-18T00:00:00Z', created_at: '2026-11-14T10:00:00Z' }
        ],
        completedMats: new Set(['m1']),
        currentWeek: CURRENT_WEEK
    });

    assert.equal(filterOverviewTasks(prepared.items, 'all').length, 3);
    assert.deepEqual(filterOverviewTasks(prepared.items, 'pending').map((t) => t.id), ['t3', 't2']);
    assert.deepEqual(filterOverviewTasks(prepared.items, 'overdue').map((t) => t.id), ['t3']);
    assert.deepEqual(filterOverviewTasks(prepared.items, 'completed').map((t) => t.id), ['t1']);

    const grouped = groupOverviewTasks(prepared.items);
    assert.equal(grouped.overdue.length, 1);
    assert.equal(grouped.active.length, 1);
    assert.equal(grouped.completed.length, 1);
});

test('buildOverviewTaskCardHtml enforces single-line badges, dir=auto, XSS escaping, and role buttons', () => {
    const task = {
        resolvedId: 'task-99',
        id: 'task-99',
        type: 'quiz',
        content_id: 'q99',
        course_id: 'c1',
        courseTitle: 'Course <A> & "B"',
        title: 'مقدمة <script>alert(1)</script> تصميم الدوائر',
        dueLabel: 'Nov 26',
        isCompleted: false,
        isOverdue: false,
        hasCourse: true,
        typeMeta: getTaskTypeMeta('quiz')
    };

    const studentHtml = buildOverviewTaskCardHtml(task, { allowDelete: false });
    assert.ok(studentHtml.includes('dir="auto"'));
    assert.ok(studentHtml.includes('whitespace-nowrap'));
    assert.ok(studentHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!studentHtml.includes('<script>alert(1)</script>'));
    assert.ok(studentHtml.includes('Course &lt;A&gt; &amp; &quot;B&quot;'));
    assert.ok(!studentHtml.includes('unassignTask'));
    assert.ok(studentHtml.includes('course-player.html?id=c1&content=q99&task_id=task-99'));

    const leaderHtml = buildOverviewTaskCardHtml(task, { allowDelete: true });
    assert.ok(leaderHtml.includes("window.unassignTask('task-99')"));
});

test('buildOverviewToolbarHtml and buildOverviewProgressHtml render concise controls', () => {
    const toolbarWithOverdue = buildOverviewToolbarHtml({ total: 4, pending: 3, overdue: 1, completed: 1 }, 'pending');
    assert.ok(toolbarWithOverdue.includes("setOverviewTaskFilter('overdue')"));
    assert.ok(toolbarWithOverdue.includes('aria-selected="true"'));

    const toolbarNoOverdue = buildOverviewToolbarHtml({ total: 2, pending: 1, overdue: 0, completed: 1 }, 'all');
    assert.ok(!toolbarNoOverdue.includes("setOverviewTaskFilter('overdue')"));

    const progressHtml = buildOverviewProgressHtml({ total: 4, completed: 4 });
    assert.ok(progressHtml.includes('4/4 Done'));
    assert.equal(buildOverviewProgressHtml({ total: 0, completed: 0 }), '');
});

test('buildOverviewListHtml includes grouped section headers & clear overdue action for leader only', () => {
    const prepared = prepareOverviewTasks({
        tasks: [
            { id: 't1', type: 'video', content_id: 'm1', title: 'Done Task', week_id: '2026-11-21', created_at: '2026-11-21T10:00:00Z' },
            { id: 't2', type: 'quiz', content_id: 'q1', title: 'Active Task', week_id: '2026-11-21', created_at: '2026-11-21T11:00:00Z' },
            { id: 't3', type: 'project', content_id: 'p1', title: 'Past Task', week_id: '2026-11-14', due_date: '2026-11-18T00:00:00Z', created_at: '2026-11-14T10:00:00Z' }
        ],
        completedMats: new Set(['m1']),
        currentWeek: CURRENT_WEEK
    });

    const leaderHtml = buildOverviewListHtml({ prepared, activeFilter: 'all', allowDelete: true });
    assert.ok(leaderHtml.includes('Overdue (1)'));
    assert.ok(leaderHtml.includes('This Week'));
    assert.ok(leaderHtml.includes('Completed'));
    assert.ok(leaderHtml.includes('clearOverdueTasks()'));

    const studentHtml = buildOverviewListHtml({ prepared, activeFilter: 'all', allowDelete: false });
    assert.ok(studentHtml.includes('Overdue (1)'));
    assert.ok(!studentHtml.includes('clearOverdueTasks()'));
});

test('escapeOverviewHtml and buildCourseTitleMap handle empty/null inputs safely', () => {
    assert.equal(escapeOverviewHtml(null), '');
    const map = buildCourseTitleMap([{ id: 12, course_id: 'c12', title: 'VLSI' }, null]);
    assert.equal(map.get('12'), 'VLSI');
    assert.equal(map.get('c12'), 'VLSI');
});
