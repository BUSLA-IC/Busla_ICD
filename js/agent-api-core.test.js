import test from 'node:test';
import assert from 'node:assert/strict';
import {
    isValidApiKeyFormat,
    extractKeyPrefix,
    hasAgentScope,
    isCourseAllowedByKey,
    isSafeHttpUrl,
    validateQuizPayload,
    validateProjectPayload,
    validateLinksPayload,
    computeCourseDistributionPlan,
    buildAgentApiManifest,
    buildAgentAutomationPrompt,
    buildQuickCurlTest,
} from './agent-api-core.js';

test('API key format, prefix, scope, and course restriction checks work strictly', () => {
    assert.equal(isValidApiKeyFormat('zdc_ag_1234567890abcdefghijklmno'), true);
    assert.equal(isValidApiKeyFormat('short'), false);
    assert.equal(isValidApiKeyFormat('sk_wrong_prefix_1234567890123456'), false);
    assert.equal(isValidApiKeyFormat('zdc_ag_has spaces in key 123456'), false);

    assert.equal(extractKeyPrefix('zdc_ag_1234567890abcdefghijklmno'), 'zdc_ag_1234567...');

    assert.equal(hasAgentScope(['courses:read', 'quizzes:write'], 'quizzes:write'), true);
    assert.equal(hasAgentScope(['courses:read'], 'quizzes:write'), false);
    assert.equal(hasAgentScope(['*'], 'items:delete'), true);

    assert.equal(isCourseAllowedByKey({ allowed_course_ids: null, allowed_track_ids: null }, 'crs_1', 'trk_1'), true);
    assert.equal(isCourseAllowedByKey({ allowed_course_ids: ['crs_1'] }, 'crs_1', 'trk_1'), true);
    assert.equal(isCourseAllowedByKey({ allowed_course_ids: ['crs_1'] }, 'crs_2', 'trk_1'), false);
    assert.equal(isCourseAllowedByKey({ allowed_track_ids: ['trk_1'] }, 'crs_1', 'trk_2'), false);
});

test('isSafeHttpUrl allows http/https and blocks XSS schemes', () => {
    assert.equal(isSafeHttpUrl('https://github.com/zdc/lab1'), true);
    assert.equal(isSafeHttpUrl('http://localhost:3000/spec.pdf'), true);
    assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
    assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeHttpUrl('not-a-url'), false);
});

test('validateQuizPayload validates required fields, answers, bounds, and target deduplication', () => {
    const invalid = validateQuizPayload({ quiz: { title: '' }, questions: [] });
    assert.equal(invalid.valid, false);
    assert.ok(invalid.errors.some((e) => e.includes('quiz.title')));
    assert.ok(invalid.errors.some((e) => e.includes('questions')));

    const badAnswer = validateQuizPayload({
        quiz: { title: 'Logic Quiz 1' },
        questions: [
            { question_text: 'Q1?', option_a: 'A', option_b: 'B', correct_answer: 'C' },
        ],
    });
    assert.equal(badAnswer.valid, false);
    assert.ok(badAnswer.errors.some((e) => e.includes('option_c')));

    const valid = validateQuizPayload({
        quiz: { title: '  CMOS Quiz 1  ', passing_score: 75, max_xp: 120, attempts_allowed: 2 },
        questions: [
            {
                question_text: 'What is setup time?',
                option_a: 'Before clock edge',
                option_b: 'After clock edge',
                option_c: 'During reset',
                option_d: 'None',
                correct_answer: 'a',
                hint: 'Data must stabilize prior to active edge',
            },
        ],
        targets: [
            { target_type: 'content', target_id: 'cnt_6' },
            { target_type: 'content', target_id: 'cnt_6' },
            { target_type: 'course', target_id: 'crs_logic' },
        ],
        skip_if_exists: true,
        dry_run: true,
    });

    assert.equal(valid.valid, true);
    assert.equal(valid.normalized.quiz.title, 'CMOS Quiz 1');
    assert.equal(valid.normalized.quiz.questions_to_show, 1);
    assert.equal(valid.normalized.questions[0].correct_answer, 'A');
    assert.equal(valid.normalized.targets.length, 2);
    assert.equal(valid.normalized.dry_run, true);
});

test('validateProjectPayload blocks javascript: URLs and normalizes rubric + multi-links', () => {
    const xssAttempt = validateProjectPayload({
        project: {
            title: 'ALU Design',
            description: 'Build a 32-bit ALU',
            requirements_links: [{ title: 'Bad', url: 'javascript:alert(1)' }],
        },
        rubric: [{ aspect: 'RTL', description: 'Clean code', points: 100 }],
    });
    assert.equal(xssAttempt.valid, false);
    assert.ok(xssAttempt.errors.some((e) => e.includes('http:// or https://')));

    const ok = validateProjectPayload({
        project: {
            title: '32-bit Pipelined RISC-V ALU',
            description: 'Design and verify an ALU in SystemVerilog.',
            requirements_links: [
                { title: 'Spec PDF', url: 'https://example.com/spec.pdf' },
                { title: 'Starter Repo', url: 'https://github.com/zdc/alu-starter' },
            ],
            max_points: 200,
            submission_method: 'github_link',
        },
        rubric: [
            { aspect: 'RTL Correctness', description: 'Passes all testbench cases', points: 120 },
            { aspect: 'Synthesis & Timing', description: 'Zero latches, clean timing', points: 80 },
        ],
        targets: [{ target_type: 'course', target_id: 'crs_rtl' }],
    });

    assert.equal(ok.valid, true);
    assert.equal(ok.normalized.project.max_points, 200);
    assert.equal(ok.normalized.rubric.length, 2);
    assert.match(ok.normalized.project.requirements_url, /Spec PDF/);
    assert.match(ok.normalized.project.requirements_url, /Starter Repo/);
});

test('validateLinksPayload rejects invalid item types and empty targets', () => {
    assert.equal(validateLinksPayload({ item_type: 'invalid', item_id: '123', targets: [] }).valid, false);
    const ok = validateLinksPayload({
        item_type: 'quiz',
        item_id: 'uuid-1',
        targets: [{ target_type: 'content', target_id: 'cnt_10' }],
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.normalized.targets.length, 1);
});

test('computeCourseDistributionPlan cleanly splits 30 videos into 5 quizzes and 3 projects', () => {
    const materials = Array.from({ length: 30 }, (_, i) => ({
        content_id: `cnt_${i + 1}`,
        order_index: i + 1,
        title: `Lecture ${i + 1}`,
        video_id: `yt_${i + 1}`,
    }));

    const plan = computeCourseDistributionPlan({
        courseId: 'crs_verilog',
        materials,
        quizCount: 5,
        projectCount: 3,
        quizLinkStrategy: 'checkpoint_video',
        projectPlacement: 'milestones_plus_capstone',
    });

    assert.equal(plan.totalAvailable, 30);
    assert.equal(plan.slicedCount, 30);
    assert.equal(plan.quizChunks.length, 5);
    assert.deepEqual(
        plan.quizChunks.map((c) => [c.fromVideo, c.toVideo, c.targets[0].target_id]),
        [
            [1, 6, 'cnt_6'],
            [7, 12, 'cnt_12'],
            [13, 18, 'cnt_18'],
            [19, 24, 'cnt_24'],
            [25, 30, 'cnt_30'],
        ]
    );

    assert.equal(plan.projectChunks.length, 3);
    assert.equal(plan.projectChunks[0].targets[0].target_id, 'cnt_10');
    assert.equal(plan.projectChunks[1].targets[0].target_id, 'cnt_20');
    assert.equal(plan.projectChunks[2].isFinal, true);
    assert.equal(plan.projectChunks[2].targets.length, 2); // course + final video
    assert.equal(plan.projectChunks[2].targets[0].target_type, 'course');
});

test('buildAgentAutomationPrompt and buildAgentApiManifest include all customized parameters', () => {
    const materials = Array.from({ length: 12 }, (_, i) => ({
        content_id: `cnt_${i + 1}`,
        order_index: i + 1,
        title: `Lesson ${i + 1}: Logic`,
        video_id: `vid_${i + 1}`,
    }));

    const prompt = buildAgentAutomationPrompt({
        transport: 'rest',
        baseUrl: 'https://zdc.example.com',
        apiKey: 'zdc_ag_secret1234567890abcdefghij',
        includeKeyInPrompt: false,
        course: { course_id: 'crs_dig_1', title: 'Digital IC Design 101', track_name: 'Digital IC', phase_title: 'Phase 1' },
        materials,
        taskPreset: 'full_course',
        quizCount: 4,
        questionsPerQuiz: 12,
        projectCount: 2,
        rubricCriteriaCount: 5,
        projectMaxPoints: 200,
        customInstructions: 'Emphasize FSM coding guidelines and metastability.',
    });

    assert.match(prompt, /Digital IC Design 101/);
    assert.match(prompt, /`crs_dig_1`/);
    assert.match(prompt, /https:\/\/zdc\.example\.com\/api\/agent\/v1/);
    assert.match(prompt, /<PASTE_YOUR_AGENT_API_KEY>/);
    assert.doesNotMatch(prompt, /zdc_ag_secret1234567890abcdefghij/);
    assert.match(prompt, /`4` quizzes/);
    assert.match(prompt, /exactly `12` MCQs/);
    assert.match(prompt, /`2` projects/);
    assert.match(prompt, /Emphasize FSM coding guidelines and metastability/);
    assert.match(prompt, /cnt_3/);
    assert.match(prompt, /cnt_12/);

    const rpcPrompt = buildAgentAutomationPrompt({
        transport: 'supabase_rpc',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'sb_pub_123',
        apiKey: 'zdc_ag_secret1234567890abcdefghij',
        includeKeyInPrompt: true,
        course: { course_id: 'crs_dig_1', title: 'Digital IC Design 101' },
        materials,
    });
    assert.match(rpcPrompt, /https:\/\/demo\.supabase\.co\/rest\/v1\/rpc\/agent_api_dispatch/);
    assert.match(rpcPrompt, /zdc_ag_secret1234567890abcdefghij/);

    const manifest = buildAgentApiManifest({ baseUrl: 'https://zdc.example.com', supabaseUrl: 'https://demo.supabase.co' });
    assert.equal(manifest.base_url, 'https://zdc.example.com/api/agent/v1');
    assert.ok(manifest.endpoints.some((e) => e.method === 'POST' && e.path === '/quizzes'));
    assert.ok(manifest.endpoints.some((e) => e.method === 'POST' && e.path === '/projects'));

    const curl = buildQuickCurlTest({ baseUrl: 'https://zdc.example.com', courseId: 'crs_dig_1', apiKey: 'zdc_ag_demo' });
    assert.match(curl, /Authorization: Bearer zdc_ag_demo/);
    assert.match(curl, /\/api\/agent\/v1\/courses\/crs_dig_1/);
});
