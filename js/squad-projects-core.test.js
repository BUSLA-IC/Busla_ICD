import test from 'node:test';
import assert from 'node:assert/strict';
import {
    sanitizeResourceUrl,
    normalizeResourcesList,
    isProjectTaskOverdue,
    getEffectiveTaskState,
    getTaskStatusMeta,
    formatDeadlineInfo,
    computeProjectProgress,
    filterProjects,
    filterProjectTasks,
    validateProjectPayload,
    validateProjectTaskPayload,
    validateSubmissionPayload,
    toLocalDateTimeInputValue
} from './squad-projects-core.js';

test('sanitizeResourceUrl allows http/https and rejects unsafe protocols', () => {
    assert.deepEqual(sanitizeResourceUrl('https://github.com/ZDC-org/rtl-core'), {
        valid: true,
        url: 'https://github.com/ZDC-org/rtl-core',
        reason: null
    });

    assert.equal(sanitizeResourceUrl('docs.example.com/spec.pdf').url, 'https://docs.example.com/spec.pdf');
    assert.equal(sanitizeResourceUrl('http://localhost:3000/test').valid, true);

    assert.equal(sanitizeResourceUrl('javascript:alert(1)').valid, false);
    assert.equal(sanitizeResourceUrl('  JaVaScRiPt:alert(1)').valid, false);
    assert.equal(sanitizeResourceUrl('data:text/html,<script>alert(1)</script>').valid, false);
    assert.equal(sanitizeResourceUrl('vbscript:msgbox(1)').valid, false);
    assert.equal(sanitizeResourceUrl('').valid, false);
});

test('normalizeResourcesList deduplicates, normalizes categories, and filters bad links', () => {
    const res = normalizeResourcesList([
        { title: 'RTL Repo', url: 'https://github.com/zdc/alu', category: 'github', notes: 'Main repo' },
        { title: 'RTL Repo', url: 'https://github.com/zdc/alu', category: 'GitHub', notes: 'Dup' },
        { title: 'Bad Link', url: 'javascript:void(0)', category: 'Docs' },
        { title: 'Spec Sheet', url: 'notion.so/spec', category: 'Docs', notes: '' }
    ]);

    assert.equal(res.length, 2);
    assert.equal(res[0].category, 'GitHub');
    assert.equal(res[1].url, 'https://notion.so/spec');
    assert.equal(res[1].category, 'Docs');
});

test('isProjectTaskOverdue and getEffectiveTaskState flag past deadlines only on incomplete tasks', () => {
    const now = new Date('2026-11-22T12:00:00.000Z');

    const pastTodo = { status: 'todo', due_date: '2026-11-22T11:00:00.000Z' };
    const pastDone = { status: 'completed', due_date: '2026-11-22T11:00:00.000Z' };
    const futureProgress = { status: 'in_progress', due_date: '2026-11-23T12:00:00.000Z' };
    const noDeadline = { status: 'todo', due_date: null };

    assert.equal(isProjectTaskOverdue(pastTodo, now), true);
    assert.equal(isProjectTaskOverdue(pastDone, now), false);
    assert.equal(isProjectTaskOverdue(futureProgress, now), false);
    assert.equal(isProjectTaskOverdue(noDeadline, now), false);

    assert.equal(getEffectiveTaskState(pastTodo, now).isOverdue, true);
    assert.equal(getEffectiveTaskState(pastDone, now).isOverdue, false);
    assert.equal(getTaskStatusMeta(pastTodo, now).key, 'todo');
    assert.equal(formatDeadlineInfo(pastTodo.due_date, pastTodo.status, now).isOverdue, true);
    assert.match(formatDeadlineInfo(pastTodo.due_date, pastTodo.status, now).relativeText, /^Overdue by/);
    assert.match(formatDeadlineInfo(futureProgress.due_date, futureProgress.status, now).relativeText, /^Due in/);
});

test('computeProjectProgress computes overall stats and per-member breakdown accurately', () => {
    const now = new Date('2026-11-22T12:00:00.000Z');
    const members = [
        { id: 'u1', full_name: 'Omar Hassan', role: 'student' },
        { id: 'u2', full_name: 'Salma Ali', role: 'student' },
        { id: 'u3', full_name: 'Ziad Tarek', role: 'student' }
    ];
    const tasks = [
        { id: 't1', assigned_to: 'u1', status: 'completed', due_date: '2026-11-21T12:00:00.000Z' },
        { id: 't2', assigned_to: 'u1', status: 'in_review', due_date: '2026-11-24T12:00:00.000Z' },
        { id: 't3', assigned_to: 'u2', status: 'todo', due_date: '2026-11-21T12:00:00.000Z' },
        { id: 't4', assigned_to: 'u2', status: 'completed', due_date: '2026-11-24T12:00:00.000Z' }
    ];

    const summary = computeProjectProgress(tasks, members, now);
    assert.equal(summary.total, 4);
    assert.equal(summary.completed, 2);
    assert.equal(summary.inReview, 1);
    assert.equal(summary.todo, 1);
    assert.equal(summary.overdue, 1);
    assert.equal(summary.completionPercent, 50);

    const salma = summary.memberStats.find((m) => m.memberId === 'u2');
    const omar = summary.memberStats.find((m) => m.memberId === 'u1');
    const ziad = summary.memberStats.find((m) => m.memberId === 'u3');

    assert.equal(salma.overdue, 1);
    assert.equal(salma.completionPercent, 50);
    assert.equal(omar.inReview, 1);
    assert.equal(omar.completionPercent, 50);
    assert.equal(ziad.total, 0);
    assert.equal(ziad.completionPercent, 0);
});

test('filterProjects prioritizes active -> paused -> completed and respects filters', () => {
    const projects = [
        { id: 'p1', status: 'completed', updated_at: '2026-11-22T10:00:00Z' },
        { id: 'p2', status: 'paused', updated_at: '2026-11-22T11:00:00Z' },
        { id: 'p3', status: 'active', updated_at: '2026-11-22T09:00:00Z' },
        { id: 'p4', status: 'active', updated_at: '2026-11-22T12:00:00Z' }
    ];

    const all = filterProjects(projects, 'all');
    assert.deepEqual(all.map((p) => p.id), ['p4', 'p3', 'p2', 'p1']);

    const pausedOnly = filterProjects(projects, 'paused');
    assert.deepEqual(pausedOnly.map((p) => p.id), ['p2']);
});

test('filterProjectTasks orders overdue first, then in_review, then active, then completed', () => {
    const now = new Date('2026-11-22T12:00:00.000Z');
    const tasks = [
        { id: 'done', project_id: 'p1', assigned_to: 'u1', status: 'completed', due_date: '2026-11-20T00:00:00Z' },
        { id: 'future', project_id: 'p1', assigned_to: 'u1', status: 'todo', due_date: '2026-11-25T00:00:00Z' },
        { id: 'review', project_id: 'p1', assigned_to: 'u1', status: 'in_review', due_date: '2026-11-24T00:00:00Z' },
        { id: 'late', project_id: 'p1', assigned_to: 'u1', status: 'in_progress', due_date: '2026-11-21T00:00:00Z' }
    ];

    const sorted = filterProjectTasks(tasks, { projectId: 'p1', assigneeId: 'u1', statusFilter: 'all', now });
    assert.deepEqual(sorted.map((t) => t.id), ['late', 'review', 'future', 'done']);

    const overdueOnly = filterProjectTasks(tasks, { statusFilter: 'overdue', now });
    assert.deepEqual(overdueOnly.map((t) => t.id), ['late']);
});

test('validateProjectPayload, validateProjectTaskPayload, and validateSubmissionPayload enforce constraints', () => {
    assert.equal(validateProjectPayload({ title: 'A' }).valid, false);
    assert.equal(
        validateProjectPayload({
            title: 'RISC-V Core',
            resources: [{ title: 'XSS', url: 'javascript:alert(1)' }]
        }).valid,
        false
    );

    const validProj = validateProjectPayload({
        title: 'RISC-V Pipeline',
        status: 'paused',
        resources: [{ title: 'Spec', url: 'riscv.org/specs', category: 'Docs' }]
    });
    assert.equal(validProj.valid, true);
    assert.equal(validProj.data.status, 'paused');
    assert.equal(validProj.data.resources[0].url, 'https://riscv.org/specs');

    assert.equal(validateProjectTaskPayload({ title: 'ALU', project_id: 'p1', assigneeIds: [] }).valid, false);
    const validTask = validateProjectTaskPayload({
        title: 'Write ALU Testbench',
        project_id: 'p1',
        assigneeIds: ['u1', 'u2', 'u1'],
        priority: 'high',
        due_date: '2026-11-25T18:00'
    });
    assert.equal(validTask.valid, true);
    assert.deepEqual(validTask.data.assigneeIds, ['u1', 'u2']);

    assert.equal(validateSubmissionPayload({ submission_link: '', submission_notes: '' }).valid, false);
    assert.equal(validateSubmissionPayload({ submission_link: 'javascript:alert(1)' }).valid, false);
    assert.equal(
        validateSubmissionPayload({ submission_link: 'github.com/org/pr/12', submission_notes: 'All sims pass' }).valid,
        true
    );

    assert.match(toLocalDateTimeInputValue('2026-11-25T18:30:00.000Z'), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
});
