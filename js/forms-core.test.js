import test from 'node:test';
import assert from 'node:assert/strict';
import {
    slugifyFormTitle,
    sanitizeSlug,
    createDefaultFormDraft,
    normalizeFormSchema,
    evaluateConditionRule,
    isFieldVisible,
    resolveNextSectionIndex,
    validateFieldValue,
    validateSectionAnswers,
    evaluateFormAccess,
    validateFormDraft,
    filterSubmissions,
    computeQuestionAnalytics,
    buildExportDataset
} from './forms-core.js';

test('slugifyFormTitle and sanitizeSlug produce clean URL-safe slugs', () => {
    assert.equal(slugifyFormTitle('Summer IC Internship 2026!'), 'summer-ic-internship-2026');
    assert.equal(slugifyFormTitle('   ***   '), 'zdc-form');
    assert.equal(sanitizeSlug('  Team__Feedback--V2  '), 'team-feedback-v2');
});

test('evaluateFormAccess enforces status, schedule, quota, roles, and single submission', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const baseForm = {
        id: 'f1',
        status: 'published',
        access_mode: 'public',
        allowed_roles: [],
        single_submission: false,
        max_responses: null,
        starts_at: null,
        ends_at: null
    };

    assert.equal(evaluateFormAccess(baseForm, { isAuthenticated: false }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess({ ...baseForm, status: 'draft' }, {}, {}, now).reason, 'not_published');
    assert.equal(evaluateFormAccess({ ...baseForm, status: 'closed' }, {}, {}, now).reason, 'closed');

    assert.equal(
        evaluateFormAccess({ ...baseForm, starts_at: '2026-12-03T00:00:00.000Z' }, {}, {}, now).reason,
        'scheduled_not_started'
    );
    assert.equal(
        evaluateFormAccess({ ...baseForm, ends_at: '2026-12-01T00:00:00.000Z' }, {}, {}, now).reason,
        'ended'
    );
    assert.equal(
        evaluateFormAccess({ ...baseForm, max_responses: 5 }, {}, { total_responses: 5 }, now).reason,
        'quota_reached'
    );

    const leadersOnly = { ...baseForm, access_mode: 'roles', allowed_roles: ['leader'] };
    assert.equal(evaluateFormAccess(leadersOnly, { isAuthenticated: false }, {}, now).reason, 'login_required');
    assert.equal(
        evaluateFormAccess(leadersOnly, { isAuthenticated: true, role: 'student' }, {}, now).reason,
        'role_forbidden'
    );
    assert.equal(
        evaluateFormAccess(leadersOnly, { isAuthenticated: true, role: 'leader' }, {}, now).allowed,
        true
    );

    const adminsOnly = { ...baseForm, access_mode: 'roles', allowed_roles: ['admin'] };
    assert.equal(
        evaluateFormAccess(adminsOnly, { isAuthenticated: true, role: 'Master Admin' }, {}, now).allowed,
        true
    );
    assert.equal(
        evaluateFormAccess(adminsOnly, { isAuthenticated: true, role: 'student' }, {}, now).reason,
        'role_forbidden'
    );

    const singleSub = { ...baseForm, single_submission: true };
    assert.equal(
        evaluateFormAccess(singleSub, { isAuthenticated: true, role: 'student' }, { already_submitted: true }, now).reason,
        'already_submitted'
    );
});

test('conditional logic controls field visibility and section branching', () => {
    const sections = [
        {
            id: 's1',
            title: 'Intro',
            next_section_rule: {
                default_target: 's2',
                branches: [
                    { fieldId: 'q_role', operator: 'equals', value: 'Skip', target: 'submit' },
                    { fieldId: 'q_role', operator: 'equals', value: 'Leader', target: 's3' }
                ]
            },
            fields: [
                { id: 'q_role', type: 'radio', label: 'Role', required: true, options: ['Student', 'Leader', 'Skip'] },
                {
                    id: 'q_team',
                    type: 'short_text',
                    label: 'Team Name',
                    required: true,
                    conditional_logic: {
                        enabled: true,
                        match: 'all',
                        rules: [{ fieldId: 'q_role', operator: 'equals', value: 'Leader' }]
                    }
                }
            ]
        },
        { id: 's2', title: 'Student Details', fields: [] },
        { id: 's3', title: 'Leader Details', fields: [] }
    ];

    assert.equal(evaluateConditionRule({ fieldId: 'q_role', operator: 'equals', value: 'Leader' }, { q_role: 'Leader' }), true);
    assert.equal(isFieldVisible(sections[0].fields[1], { q_role: 'Student' }), false);
    assert.equal(isFieldVisible(sections[0].fields[1], { q_role: 'Leader' }), true);

    // Hidden required field does NOT fail section validation
    const studentCheck = validateSectionAnswers(sections[0], { q_role: 'Student', q_team: '' });
    assert.equal(studentCheck.valid, true);

    // Visible required field DOES fail validation if empty
    const leaderFail = validateSectionAnswers(sections[0], { q_role: 'Leader', q_team: '' });
    assert.equal(leaderFail.valid, false);
    assert.ok(leaderFail.errors.q_team);

    assert.equal(resolveNextSectionIndex(sections, 0, { q_role: 'Student' }), 1);
    assert.equal(resolveNextSectionIndex(sections, 0, { q_role: 'Leader' }), 2);
    assert.equal(resolveNextSectionIndex(sections, 0, { q_role: 'Skip' }), -1);
});

test('validateFieldValue handles email, url, number bounds, and file limits', () => {
    assert.equal(validateFieldValue({ id: 'f1', type: 'email', label: 'Email', required: true }, 'bad-email').valid, false);
    assert.equal(validateFieldValue({ id: 'f1', type: 'email', label: 'Email', required: true }, 'ali@zdc.org').valid, true);

    assert.equal(validateFieldValue({ id: 'f2', type: 'url', label: 'Portfolio' }, 'javascript:alert(1)').valid, false);
    assert.equal(validateFieldValue({ id: 'f2', type: 'url', label: 'Portfolio' }, 'github.com/zdc').valid, true);

    assert.equal(
        validateFieldValue({ id: 'f3', type: 'number', label: 'Age', validation: { min: 16, max: 35 } }, 12).valid,
        false
    );

    const fileField = {
        id: 'f4',
        type: 'file',
        label: 'CV',
        required: true,
        validation: { maxFileSizeMb: 2, allowedExtensions: ['.pdf'] }
    };
    assert.equal(validateFieldValue(fileField, { name: 'cv.exe', size: 1000 }).valid, false);
    assert.equal(validateFieldValue(fileField, { name: 'cv.pdf', size: 5 * 1024 * 1024 }).valid, false);
    assert.equal(validateFieldValue(fileField, { name: 'cv.pdf', size: 500 * 1024 }).valid, true);
});

test('validateFormDraft validates form structure and access constraints', () => {
    const draft = createDefaultFormDraft();
    assert.equal(validateFormDraft(draft).valid, true);

    const badRoleDraft = { ...draft, access_mode: 'roles', allowed_roles: [] };
    assert.equal(validateFormDraft(badRoleDraft).valid, false);

    const normalized = normalizeFormSchema(draft.schema_json);
    assert.equal(normalized.sections.length, 1);
    assert.equal(normalized.sections[0].fields.length, 2);
});

test('filterSubmissions, computeQuestionAnalytics, and buildExportDataset aggregate and sanitize data', () => {
    const form = {
        schema_json: {
            sections: [
                {
                    id: 's1',
                    title: 'Main',
                    fields: [
                        { id: 'f_track', type: 'radio', label: 'Track', options: ['RTL', 'DV'] },
                        { id: 'f_rate', type: 'rating', label: 'Rating', validation: { min: 1, max: 5 } },
                        { id: 'f_note', type: 'short_text', label: 'Note' }
                    ]
                }
            ]
        }
    };

    const subs = [
        {
            id: 'sub1',
            submitted_at: '2026-12-01T10:00:00.000Z',
            respondent_name: 'Omar',
            respondent_email: 'omar@zdc.org',
            respondent_role: 'student',
            review_status: 'accepted',
            answers_json: { f_track: 'RTL', f_rate: 5, f_note: '=cmd()' }
        },
        {
            id: 'sub2',
            submitted_at: '2026-12-02T10:00:00.000Z',
            respondent_name: 'Sara',
            respondent_email: 'sara@zdc.org',
            respondent_role: 'leader',
            review_status: 'pending',
            answers_json: { f_track: 'DV', f_rate: 3, f_note: 'Great program' }
        }
    ];

    const filtered = filterSubmissions(subs, { search: 'omar', reviewStatus: 'accepted' });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, 'sub1');

    const analytics = computeQuestionAnalytics(form, subs);
    assert.equal(analytics.totalResponses, 2);
    assert.equal(analytics.statusCounts.accepted, 1);
    assert.equal(analytics.statusCounts.pending, 1);
    const rateQ = analytics.questions.find((q) => q.fieldId === 'f_rate');
    assert.equal(rateQ.average, 4);

    const exported = buildExportDataset(form, subs);
    assert.equal(exported.headers.includes('Track'), true);
    assert.equal(exported.rows.length, 2);
    // CSV formula injection must be neutralized with leading single quote inside quotes
    assert.match(exported.csvWithBom, /"'=cmd\(\)"/);
});
