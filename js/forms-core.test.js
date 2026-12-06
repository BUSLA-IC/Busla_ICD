import test from 'node:test';
import assert from 'node:assert/strict';
import {
    slugifyFormTitle,
    sanitizeSlug,
    createDefaultFormDraft,
    normalizeFormSchema,
    getOperatorsForFieldType,
    getConditionValueInputMode,
    evaluateConditionRule,
    isFieldVisible,
    resolveNextSectionIndex,
    validateFieldValue,
    validateSectionAnswers,
    evaluateFormAccess,
    validateFormDraft,
    filterSubmissions,
    computeQuestionAnalytics,
    buildExportDataset,
    getAvailableExportColumns,
    resolveSubmissionContact,
    getEmailMergeTags,
    interpolateEmailTemplate,
    buildZdcBrandedEmailHtml,
    normalizeWhatsAppPhone,
    buildWhatsAppDirectUrl,
    formatSubmissionForCopy,
    formatMultipleSubmissionsForCopy,
    generateSubmissionUuid,
    formatSubmissionError
} from './forms-core.js';

test('slugifyFormTitle and sanitizeSlug produce clean URL-safe slugs', () => {
    assert.equal(slugifyFormTitle('Summer IC Internship 2026!'), 'summer-ic-internship-2026');
    assert.equal(slugifyFormTitle('   ***   '), 'zdc-form');
    assert.equal(sanitizeSlug('  Team__Feedback--V2  '), 'team-feedback-v2');
});

test('evaluateFormAccess enforces status, schedule, quota, roles, single submission, and edit-response states', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const baseForm = {
        id: 'f1',
        status: 'published',
        access_mode: 'public',
        allowed_roles: [],
        single_submission: false,
        allow_edit_after_submit: false,
        max_responses: null,
        starts_at: null,
        ends_at: null
    };

    assert.equal(evaluateFormAccess(baseForm, { isAuthenticated: false }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess({ ...baseForm, status: 'draft' }, {}, {}, now).reason, 'not_published');
    assert.equal(evaluateFormAccess({ ...baseForm, status: 'closed' }, {}, {}, now).reason, 'closed');

    const notStarted = evaluateFormAccess({ ...baseForm, starts_at: '2026-12-03T00:00:00.000Z' }, {}, {}, now);
    assert.equal(notStarted.reason, 'scheduled_not_started');
    assert.equal(notStarted.startsAt, '2026-12-03T00:00:00.000Z');

    const ended = evaluateFormAccess({ ...baseForm, ends_at: '2026-12-01T00:00:00.000Z' }, {}, {}, now);
    assert.equal(ended.reason, 'ended');
    assert.equal(ended.endsAt, '2026-12-01T00:00:00.000Z');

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

    const singleSubLocked = { ...baseForm, single_submission: true, allow_edit_after_submit: false };
    assert.equal(
        evaluateFormAccess(singleSubLocked, { isAuthenticated: true, role: 'student' }, { already_submitted: true }, now).reason,
        'already_submitted'
    );

    // When allow_edit_after_submit is true, already_submitted user is allowed to edit existing submission
    const singleSubEditable = { ...baseForm, single_submission: true, allow_edit_after_submit: true };
    const editableRes = evaluateFormAccess(
        singleSubEditable,
        { isAuthenticated: true, role: 'student' },
        { already_submitted: true, existing_submission_id: 'sub_99', existing_answers: { q1: 'Hello' } },
        now
    );
    assert.equal(editableRes.allowed, true);
    assert.equal(editableRes.reason, 'already_submitted_editable');
    assert.equal(editableRes.canEditExisting, true);
    assert.equal(editableRes.canSubmitNew, false);
    assert.equal(editableRes.existingSubmissionId, 'sub_99');

    // When multiple submissions are allowed and user already submitted
    const multiSub = { ...baseForm, single_submission: false, allow_edit_after_submit: true };
    const multiRes = evaluateFormAccess(
        multiSub,
        { isAuthenticated: true, role: 'student' },
        { already_submitted: true, user_submission_count: 3, existing_submission_id: 'sub_3' },
        now
    );
    assert.equal(multiRes.allowed, true);
    assert.equal(multiRes.canSubmitNew, true);
    assert.equal(multiRes.canEditExisting, true);
    assert.equal(multiRes.userSubmissionCount, 3);
});

test('conditional logic controls field visibility, multi-choice operators, date rules, and section branching', () => {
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

    // Multi-choice operators: in_list, all_in_list, not_in_list
    assert.equal(
        evaluateConditionRule(
            { fieldId: 'q_track', operator: 'in_list', value: ['Digital RTL', 'Analog IC'] },
            { q_track: 'Analog IC' }
        ),
        true
    );
    assert.equal(
        evaluateConditionRule(
            { fieldId: 'q_track', operator: 'in_list', value: ['Digital RTL', 'Analog IC'] },
            { q_track: 'Embedded' }
        ),
        false
    );
    assert.equal(
        evaluateConditionRule(
            { fieldId: 'q_tools', operator: 'all_in_list', value: ['Vivado', 'Verilator'] },
            { q_tools: ['Vivado', 'Verilator', 'GTKWave'] }
        ),
        true
    );
    assert.equal(
        evaluateConditionRule(
            { fieldId: 'q_tools', operator: 'all_in_list', value: ['Vivado', 'Verilator'] },
            { q_tools: ['Vivado'] }
        ),
        false
    );
    assert.equal(
        evaluateConditionRule(
            { fieldId: 'q_tools', operator: 'not_in_list', value: ['Cadence'] },
            { q_tools: ['Vivado'] }
        ),
        true
    );

    // Date and Time comparisons
    assert.equal(
        evaluateConditionRule(
            { fieldId: 'q_grad', operator: 'greater_than', value: '2026-06-01' },
            { q_grad: '2026-09-15' }
        ),
        true
    );
    assert.equal(
        evaluateConditionRule(
            { fieldId: 'q_grad', operator: 'less_than', value: '2026-06-01' },
            { q_grad: '2025-05-01' }
        ),
        true
    );

    // Transitive visibility: if parent field is hidden, child dependent field is also hidden
    const parentFld = {
        id: 'f_parent',
        type: 'radio',
        options: ['A', 'B'],
        conditional_logic: { enabled: true, match: 'all', rules: [{ fieldId: 'f_root', operator: 'equals', value: 'Yes' }] }
    };
    const childFld = {
        id: 'f_child',
        type: 'short_text',
        conditional_logic: { enabled: true, match: 'all', rules: [{ fieldId: 'f_parent', operator: 'equals', value: 'A' }] }
    };
    const map = new Map([['f_parent', parentFld], ['f_child', childFld]]);
    assert.equal(isFieldVisible(childFld, { f_root: 'No', f_parent: 'A' }, map), false);
    assert.equal(isFieldVisible(childFld, { f_root: 'Yes', f_parent: 'A' }, map), true);

    // Field-aware condition input mode
    assert.equal(getConditionValueInputMode({ type: 'radio', options: ['X', 'Y'] }, 'in_list'), 'choice_multi');
    assert.equal(getConditionValueInputMode({ type: 'radio', options: ['X', 'Y'] }, 'equals'), 'choice_single');
    assert.equal(getConditionValueInputMode({ type: 'date' }, 'greater_than'), 'date');
    assert.equal(getConditionValueInputMode({ type: 'short_text' }, 'is_empty'), 'none');
    assert.equal(getConditionValueInputMode({ type: 'short_text' }, 'contains'), 'text');
    assert.ok(getOperatorsForFieldType('checkbox').some((op) => op.id === 'all_in_list'));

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

test('normalizeFormSchema preserves header banner, ZDC icon, question image, and option images', () => {
    const raw = {
        header: {
            cover_image_url: 'https://example.com/banner.png',
            icon_mode: 'zdc',
            icon_value: 'fa-microchip'
        },
        sections: [
            {
                id: 'sec1',
                title: 'Visual Section',
                fields: [
                    {
                        id: 'f1',
                        type: 'radio',
                        label: 'Pick Circuit',
                        image_url: 'https://example.com/q1.png',
                        options: ['CMOS Inverter', 'NAND Gate'],
                        option_images: ['https://example.com/opt1.png', 'https://example.com/opt2.png'],
                        conditional_logic: {
                            enabled: true,
                            match: 'any',
                            rules: [{ fieldId: 'f0', operator: 'in_list', value: ['A', 'B'] }]
                        }
                    }
                ]
            }
        ]
    };
    const norm = normalizeFormSchema(raw);
    assert.equal(norm.header.cover_image_url, 'https://example.com/banner.png');
    assert.equal(norm.header.icon_mode, 'zdc');
    assert.equal(norm.sections[0].fields[0].image_url, 'https://example.com/q1.png');
    assert.deepEqual(norm.sections[0].fields[0].option_images, ['https://example.com/opt1.png', 'https://example.com/opt2.png']);
    assert.deepEqual(norm.sections[0].fields[0].conditional_logic.rules[0].value, ['A', 'B']);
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

test('evaluateFormAccess strictly enforces public, authenticated, and specific role access modes', () => {
    const now = new Date('2026-12-03T12:00:00.000Z');
    const published = {
        id: 'f-access',
        status: 'published',
        single_submission: false,
        allow_edit_after_submit: false,
        max_responses: null,
        starts_at: null,
        ends_at: null
    };

    // 1. Public mode: guests AND all signed-in roles are allowed
    const publicForm = { ...published, access_mode: 'public', allowed_roles: [] };
    assert.equal(evaluateFormAccess(publicForm, { isAuthenticated: false, role: 'guest' }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess(publicForm, { isAuthenticated: true, role: 'student' }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess(publicForm, { isAuthenticated: true, role: 'leader' }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess(publicForm, { isAuthenticated: true, role: 'admin' }, {}, now).allowed, true);

    // 2. Authenticated mode: guests MUST sign in; any signed-in role is allowed
    const authForm = { ...published, access_mode: 'authenticated', allowed_roles: [] };
    const guestOnAuth = evaluateFormAccess(authForm, { isAuthenticated: false, role: 'guest' }, {}, now);
    assert.equal(guestOnAuth.allowed, false);
    assert.equal(guestOnAuth.reason, 'login_required');
    assert.equal(evaluateFormAccess(authForm, { isAuthenticated: true, role: 'student' }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess(authForm, { isAuthenticated: true, role: 'leader' }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess(authForm, { isAuthenticated: true, role: 'owner' }, {}, now).allowed, true);

    // 3. Roles mode (student only): guest -> login_required; student -> allowed; leader/admin -> role_forbidden
    const studentsOnly = { ...published, access_mode: 'roles', allowed_roles: ['student'] };
    assert.equal(evaluateFormAccess(studentsOnly, { isAuthenticated: false }, {}, now).reason, 'login_required');
    assert.equal(evaluateFormAccess(studentsOnly, { isAuthenticated: true, role: 'Student' }, {}, now).allowed, true);
    assert.equal(evaluateFormAccess(studentsOnly, { isAuthenticated: true, role: 'leader' }, {}, now).reason, 'role_forbidden');
    assert.equal(evaluateFormAccess(studentsOnly, { isAuthenticated: true, role: 'admin' }, {}, now).reason, 'role_forbidden');

    // 4. Roles mode (leader + admin): student -> role_forbidden; leader & custom admin role -> allowed
    const leaderOrAdmin = { ...published, access_mode: 'roles', allowed_roles: ['leader', 'admin'] };
    assert.equal(evaluateFormAccess(leaderOrAdmin, { isAuthenticated: true, role: 'student' }, {}, now).reason, 'role_forbidden');
    assert.equal(evaluateFormAccess(leaderOrAdmin, { isAuthenticated: true, role: 'leader' }, {}, now).allowed, true);
    assert.equal(
        evaluateFormAccess(
            leaderOrAdmin,
            { isAuthenticated: true, role: 'Curriculum Lead' },
            {},
            now,
            { customAdminRoles: ['Curriculum Lead'] }
        ).allowed,
        true
    );

    // 5. Roles mode with empty allowed_roles denies everyone
    const emptyRoles = { ...published, access_mode: 'roles', allowed_roles: [] };
    assert.equal(evaluateFormAccess(emptyRoles, { isAuthenticated: true, role: 'admin' }, {}, now).reason, 'role_forbidden');
});

test('generateSubmissionUuid produces unique valid v4 UUIDs and formatSubmissionError explains RLS failures clearly', () => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const id1 = generateSubmissionUuid();
    const id2 = generateSubmissionUuid();
    assert.match(id1, uuidRegex);
    assert.match(id2, uuidRegex);
    assert.notEqual(id1, id2);

    const rlsErr = new Error('new row violates row-level security policy for table "form_submissions"');
    const authMsg = formatSubmissionError(rlsErr, { access_mode: 'authenticated' }, { isAuthenticated: false });
    assert.match(authMsg, /signed-in ZDC account/i);

    const roleMsg = formatSubmissionError(
        rlsErr,
        { access_mode: 'roles', allowed_roles: ['leader'] },
        { isAuthenticated: true, role: 'student' }
    );
    assert.match(roleMsg, /not permitted/i);
    assert.match(roleMsg, /Leader/);

    const dupMsg = formatSubmissionError(new Error('Only one submission per user is allowed for this form.'));
    assert.match(dupMsg, /already submitted/i);
});

test('getAvailableExportColumns and buildExportDataset support custom column subsets and ordering', () => {
    const form = {
        title: 'Digital IC Design Orientation: Event Registration | ZDC',
        schema_json: {
            sections: [
                {
                    id: 's1',
                    title: 'Main',
                    fields: [
                        { id: 'q_name', type: 'short_text', label: 'Full Name' },
                        { id: 'q_email', type: 'email', label: 'Email Address' },
                        { id: 'q_phone', type: 'phone', label: 'Phone' },
                        { id: 'q_uni', type: 'short_text', label: 'University' },
                        { id: 'q_year', type: 'select', label: 'Academic Year' }
                    ]
                }
            ]
        }
    };

    const subs = [
        {
            id: 'sub_belal',
            submitted_at: '2026-12-05T15:26:00.000Z',
            respondent_name: 'Guest',
            respondent_email: '',
            respondent_role: 'guest',
            review_status: 'pending',
            answers_json: {
                q_name: 'Belal Hatem Arafat',
                q_email: 'belal.hatem14@gmail.com',
                q_phone: '01120619243',
                q_uni: 'Zagazig University',
                q_year: '1st Year'
            }
        },
        {
            id: 'sub_fares',
            submitted_at: '2026-12-05T14:07:00.000Z',
            respondent_name: 'Guest',
            respondent_email: '',
            respondent_role: 'guest',
            review_status: 'accepted',
            answers_json: {
                q_name: 'فارس محمود',
                q_email: 'engfares30@gmail.com',
                q_phone: '01141695893',
                q_uni: 'Zagazig University',
                q_year: '2nd Year'
            }
        }
    ];

    const availableCols = getAvailableExportColumns(form);
    assert.equal(availableCols.filter((c) => c.category === 'meta').length, 7);
    assert.equal(availableCols.filter((c) => c.category === 'question').length, 5);

    // Custom subset and custom order (only Full Name, Email Address, Academic Year, Review Status)
    const customExport = buildExportDataset(form, subs, {
        selectedColumnKeys: ['field:q_name', 'field:q_email', 'field:q_year', 'meta:review_status']
    });

    assert.deepEqual(customExport.headers, ['Full Name', 'Email Address', 'Academic Year', 'Review Status']);
    assert.deepEqual(customExport.rows[0], ['Belal Hatem Arafat', 'belal.hatem14@gmail.com', '1st Year', 'pending']);
    assert.deepEqual(customExport.rows[1], ['فارس محمود', 'engfares30@gmail.com', '2nd Year', 'accepted']);

    // Also verify guest contact resolution populates meta:respondent_name and meta:respondent_email from question fields
    const defaultExport = buildExportDataset(form, subs);
    assert.equal(defaultExport.rows[0][2], 'Belal Hatem Arafat');
    assert.equal(defaultExport.rows[0][3], 'belal.hatem14@gmail.com');
});

test('resolveSubmissionContact, interpolateEmailTemplate, and buildZdcBrandedEmailHtml personalize emails per respondent', () => {
    const form = {
        title: 'Digital IC Design Orientation: Event Registration | ZDC',
        schema_json: {
            sections: [
                {
                    id: 's1',
                    title: 'Registration',
                    fields: [
                        { id: 'q_name', type: 'short_text', label: 'Full Name' },
                        { id: 'q_email', type: 'email', label: 'Email Address' },
                        { id: 'q_uni', type: 'short_text', label: 'University' },
                        { id: 'q_year', type: 'select', label: 'Academic Year' }
                    ]
                }
            ]
        }
    };

    const subBelal = {
        id: 'sub_1',
        submitted_at: '2026-12-05T15:26:00.000Z',
        respondent_name: 'Guest',
        respondent_email: '',
        review_status: 'accepted',
        answers_json: {
            q_name: 'Belal Hatem Arafat',
            q_email: 'belal.hatem14@gmail.com',
            q_uni: 'Zagazig University',
            q_year: '1st Year'
        }
    };

    const contact = resolveSubmissionContact(form, subBelal);
    assert.equal(contact.name, 'Belal Hatem Arafat');
    assert.equal(contact.email, 'belal.hatem14@gmail.com');

    const tags = getEmailMergeTags(form);
    assert.ok(tags.some((t) => t.tag === '{{name}}'));
    assert.ok(tags.some((t) => t.tag === '{{Full Name}}'));
    assert.ok(tags.some((t) => t.tag === '{{Academic Year}}'));

    const text = interpolateEmailTemplate(
        'Welcome {{name}} ({{email}}) from {{University}} - {{Academic Year}}! Status: {{status}}',
        form,
        subBelal
    );
    assert.equal(
        text,
        'Welcome Belal Hatem Arafat (belal.hatem14@gmail.com) from Zagazig University - 1st Year! Status: ACCEPTED'
    );

    const rendered = buildZdcBrandedEmailHtml({
        form,
        submission: subBelal,
        subject: 'Registration Confirmed for {{name}} — ZDC',
        badgeText: 'Event Confirmation',
        heading: 'Welcome aboard, {{Full Name}}!',
        bodyText: 'Your seat for {{form_title}} is confirmed.\n\nWe look forward to seeing you from {{University}} ({{Academic Year}}).',
        ctaLabel: 'Join Event Channel',
        ctaUrl: 'https://chat.whatsapp.com/example',
        includeSummaryBox: true,
        summaryFieldIds: ['q_name', 'q_email', 'q_uni', 'q_year']
    });

    assert.equal(rendered.subject, 'Registration Confirmed for Belal Hatem Arafat — ZDC');
    assert.equal(rendered.recipientName, 'Belal Hatem Arafat');
    assert.equal(rendered.recipientEmail, 'belal.hatem14@gmail.com');
    assert.match(rendered.html, /Welcome aboard, Belal Hatem Arafat!/);
    assert.match(rendered.html, /Recorded Submission Details/);
    assert.match(rendered.html, /1st Year/);
    assert.match(rendered.html, /Join Event Channel/);
});

test('normalizeWhatsAppPhone and buildWhatsAppDirectUrl handle local Egyptian, Arabic-Indic, and international numbers', () => {
    assert.equal(normalizeWhatsAppPhone('01069087162'), '201069087162');
    assert.equal(normalizeWhatsAppPhone('010-6908-7162'), '201069087162');
    assert.equal(normalizeWhatsAppPhone('٠١٠٦٩٠٨٧١٦٢'), '201069087162');
    assert.equal(normalizeWhatsAppPhone('+20 106 908 7162'), '201069087162');
    assert.equal(normalizeWhatsAppPhone('+20 01069087162'), '201069087162');
    assert.equal(normalizeWhatsAppPhone('00201120619243'), '201120619243');
    assert.equal(normalizeWhatsAppPhone('1069087162'), '201069087162');
    assert.equal(normalizeWhatsAppPhone('+966 55 123 4567', '20'), '966551234567');
    assert.equal(normalizeWhatsAppPhone('0551234567', '966'), '966551234567');
    assert.equal(normalizeWhatsAppPhone('12345'), '');
    assert.equal(normalizeWhatsAppPhone('not a phone'), '');

    assert.equal(buildWhatsAppDirectUrl('01069087162'), 'https://wa.me/201069087162');
    const urlWithMsg = buildWhatsAppDirectUrl('01069087162', 'أهلاً Mohamed Afifi! تم تأكيد تسجيلك.');
    assert.ok(urlWithMsg.startsWith('https://wa.me/201069087162?text='));
    assert.equal(decodeURIComponent(urlWithMsg.split('?text=')[1]), 'أهلاً Mohamed Afifi! تم تأكيد تسجيلك.');
    assert.equal(buildWhatsAppDirectUrl('bad', 'hi'), '');
});

test('formatSubmissionForCopy and formatMultipleSubmissionsForCopy format single and bulk responses cleanly', () => {
    const form = {
        title: 'Digital IC Design Orientation | ZDC',
        schema_json: {
            sections: [
                {
                    id: 's1',
                    title: 'Registration',
                    fields: [
                        { id: 'q_name', type: 'short_text', label: 'Full Name' },
                        { id: 'q_email', type: 'email', label: 'Email Address' },
                        { id: 'q_phone', type: 'phone', label: 'Phone' },
                        { id: 'q_uni', type: 'short_text', label: 'University' }
                    ]
                }
            ]
        }
    };

    const sub1 = {
        id: '3c7c379b-96f7-45cf-95e8-317a5d7af0d5',
        submitted_at: '2026-12-06T01:34:24.000Z',
        respondent_name: 'Guest',
        respondent_email: '',
        respondent_role: 'guest',
        review_status: 'pending',
        review_notes: 'Needs follow-up',
        answers_json: {
            q_name: 'Mohamed Afifi Hassan',
            q_email: 'mohamedafifi6464@gmail.com',
            q_phone: '01069087162',
            q_uni: 'Zagazig University'
        }
    };

    const sub2 = {
        id: 'sub-2',
        submitted_at: '2026-12-06T02:10:00.000Z',
        respondent_name: 'Guest',
        respondent_email: '',
        respondent_role: 'student',
        review_status: 'accepted',
        answers_json: {
            q_name: 'Belal Hatem Arafat',
            q_email: 'belal.hatem14@gmail.com',
            q_phone: '01120619243',
            q_uni: 'Zagazig University'
        }
    };

    const contact1 = resolveSubmissionContact(form, sub1);
    assert.equal(contact1.phone, '01069087162');
    assert.equal(contact1.whatsappPhone, '201069087162');

    const singleText = formatSubmissionForCopy(form, sub1);
    assert.match(singleText, /Form: Digital IC Design Orientation \| ZDC/);
    assert.match(singleText, /Respondent: Mohamed Afifi Hassan/);
    assert.match(singleText, /Email: mohamedafifi6464@gmail\.com/);
    assert.match(singleText, /Phone: 01069087162/);
    assert.match(singleText, /University: Zagazig University/);
    assert.match(singleText, /Reviewer Notes: Needs follow-up/);

    const bulkText = formatMultipleSubmissionsForCopy(form, [sub1, sub2]);
    assert.match(bulkText, /Selected Responses: 2/);
    assert.match(bulkText, /#1\nRespondent: Mohamed Afifi Hassan/);
    assert.match(bulkText, /#2\nRespondent: Belal Hatem Arafat/);
    assert.match(bulkText, /========================================/);
    assert.equal(formatMultipleSubmissionsForCopy(form, []), '');
});



