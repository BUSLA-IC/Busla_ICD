/**
 * ZDC Admin Control Center — AI Agent Automation & API Hub
 *
 * Provides:
 * 1. Mission Prompt Studio: Customize course target, video slice, quiz & project counts,
 *    linking strategies, rubrics, custom instructions, and transport (REST API / Supabase RPC)
 *    with a live distribution preview and one-click prompt/curl/manifest export.
 * 2. Scoped API Keys & Access: Generate cryptographically hashed (SHA-256) scoped API keys
 *    with optional course restrictions, expiration, instant revocation, and live audit logs.
 * 3. Live API Playground: Test GET/POST endpoints (including safe Dry Run validation) directly
 *    from the admin console.
 */

import { supabase } from '../../js/supabase-config.js';
import { CONFIG } from '../../js/config.js';
import {
    AGENT_API_PREFIX,
    AGENT_API_SCOPES,
    TASK_PRESETS,
    QUIZ_LINK_STRATEGIES,
    PROJECT_PLACEMENT_STRATEGIES,
    extractKeyPrefix,
    computeCourseDistributionPlan,
    buildAgentApiManifest,
    buildAgentAutomationPrompt,
    buildQuickCurlTest,
} from '../../js/agent-api-core.js';

function isCookieGatedHost(hostOrUrl) {
    const raw = String(hostOrUrl || '').toLowerCase();
    return (
        raw.includes('ais-dev-') ||
        raw.includes('ais-pre-') ||
        raw.includes('localhost') ||
        raw.includes('127.0.0.1')
    );
}

const DEFAULT_IS_PREVIEW_HOST = typeof window !== 'undefined' && isCookieGatedHost(window.location.hostname);

const state = {
    initialized: false,
    activeSubtab: 'studio', // 'studio' | 'keys' | 'playground'
    tracks: [],
    phases: [],
    courses: [],
    materials: [],
    documents: [],
    links: [],
    keys: [],
    logs: [],
    dbKeysReady: false,
    rpcReady: false,
    sessionSecrets: new Map(), // key_id -> raw secret (kept ONLY in JS memory for current tab session)
    lastCreatedSecret: null, // { id, name, rawKey, mode }
    selectedSessionKeyId: '',

    // Prompt Studio form state
    form: {
        trackId: 'all',
        phaseId: 'all',
        courseId: '',
        startIndex: 1,
        endIndex: '',
        taskPreset: 'full_course',
        quizCount: 5,
        questionsPerQuiz: 10,
        quizPassingScore: 70,
        quizMaxXp: 100,
        quizAttempts: 3,
        quizLinkStrategy: 'checkpoint_video',
        quizDifficulty: 'Engineering Practical',
        projectCount: 3,
        rubricCriteriaCount: 4,
        projectMaxPoints: 150,
        submissionMethod: 'github_link',
        projectPlacement: 'milestones_plus_capstone',
        language: 'English (Technical)',
        customInstructions: '',
        avoidDuplicates: true,
        includeVideoManifest: true,
        verifyStepByStep: true,
        transport: DEFAULT_IS_PREVIEW_HOST ? 'supabase_rpc' : 'rest',
        customBaseUrl: typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000',
        includeKeyInPrompt: false,
    },

    // Playground state
    playground: {
        endpoint: 'GET /manifest',
        apiKey: '',
        dryRun: true,
        bodyText: '',
        lastResponse: null,
        running: false,
    },
};

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function toast(msg, type = 'info') {
    if (typeof window.showToast === 'function') {
        window.showToast(msg, type);
    }
}

function isMissingTableOrFn(err) {
    if (!err) return false;
    const code = String(err.code || '');
    const msg = String(err.message || '').toLowerCase();
    return (
        code === 'PGRST205' ||
        code === 'PGRST202' ||
        code === '42P01' ||
        code === '42883' ||
        msg.includes('could not find the table') ||
        msg.includes('does not exist')
    );
}

async function generateSecureKey() {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    let b64 = btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    const rawKey = `${AGENT_API_PREFIX}${b64}`;

    const encoded = new TextEncoder().encode(rawKey);
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const keyHash = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

    return {
        rawKey,
        keyHash,
        keyPrefix: extractKeyPrefix(rawKey),
    };
}

function getCourseWithContext(courseId) {
    const course = state.courses.find((c) => String(c.course_id) === String(courseId));
    if (!course) return null;
    const phase = state.phases.find((p) => String(p.phase_id) === String(course.phase_id));
    const track = phase ? state.tracks.find((t) => String(t.id) === String(phase.track_id)) : null;
    return {
        ...course,
        phase_title: phase?.title || '',
        track_id: phase?.track_id || '',
        track_name: track?.name || '',
    };
}

function getCourseMaterials(courseId) {
    return state.materials
        .filter((m) => String(m.course_id) === String(courseId))
        .sort((a, b) => (Number(a.order_index) || 999999) - (Number(b.order_index) || 999999));
}

function getCourseDocuments(courseId, courseMaterials) {
    const contentIds = new Set(courseMaterials.map((m) => String(m.content_id)));
    return state.documents.filter(
        (d) => String(d.course_id) === String(courseId) || (d.lesson_id && contentIds.has(String(d.lesson_id)))
    );
}

function getCourseExistingCounts(courseId, courseMaterials) {
    const contentIds = new Set(courseMaterials.map((m) => String(m.content_id)));
    const quizIds = new Set();
    const projectIds = new Set();

    for (const m of courseMaterials) {
        if (m.ref_quiz_id) quizIds.add(String(m.ref_quiz_id));
        if (m.ref_project_id) projectIds.add(String(m.ref_project_id));
    }
    for (const l of state.links) {
        const matchesCourse = l.target_type === 'course' && String(l.target_id) === String(courseId);
        const matchesContent = l.target_type === 'content' && contentIds.has(String(l.target_id));
        if (matchesCourse || matchesContent) {
            if (l.item_type === 'quiz') quizIds.add(String(l.item_id));
            if (l.item_type === 'project') projectIds.add(String(l.item_id));
        }
    }

    return {
        quizzesCount: quizIds.size,
        projectsCount: projectIds.size,
    };
}

async function copyText(text, successMsg = 'Copied to clipboard') {
    try {
        await navigator.clipboard.writeText(text);
        toast(successMsg, 'success');
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        toast(successMsg, 'success');
    }
}

function downloadFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// ============================================================================
// DATA LOADING
// ============================================================================
async function loadCurriculumContext() {
    const [tracksRes, phasesRes, coursesRes, matsRes, docsRes, linksRes] = await Promise.all([
        supabase.from('tracks').select('id, name, is_active').order('created_at', { ascending: true }),
        supabase.from('phases').select('phase_id, title, track_id'),
        supabase.from('courses').select('course_id, title, phase_id, description, is_active').order('created_at', { ascending: true }),
        supabase.from('course_materials').select('content_id, course_id, title, type, video_id, order_index, ref_quiz_id, ref_project_id').order('order_index', { ascending: true }),
        supabase.from('curriculum_documents').select('id, title, document_type, source_type, source_url, course_id, lesson_id, order_index'),
        supabase.from('curriculum_links').select('target_type, target_id, item_type, item_id'),
    ]);

    state.tracks = tracksRes.data || [];
    state.phases = phasesRes.data || [];
    state.courses = coursesRes.data || [];
    state.materials = matsRes.data || [];
    state.documents = docsRes.error ? [] : (docsRes.data || []);
    state.links = linksRes.error ? [] : (linksRes.data || []);

    if (!state.form.courseId && state.courses.length > 0) {
        // Prefer a course that actually has materials so the default preview is immediately rich
        const courseWithMats = state.courses.find((c) => state.materials.some((m) => m.course_id === c.course_id));
        state.form.courseId = (courseWithMats || state.courses[0]).course_id;
    }
}

async function loadKeysAndHealth(forceCheck = false) {
    // 1. Check Express server health
    let healthReachable = false;
    try {
        const resp = await fetch('/api/agent/v1/health');
        if (resp.ok) {
            const data = await resp.json();
            healthReachable = true;
            state.rpcReady = Boolean(data.supabase_rpc_ready);
        }
    } catch {
        state.rpcReady = false;
    }

    // 2. Check Supabase agent_api_keys table
    // Skip querying Supabase when local Express health already confirmed the SQL migration
    // is not yet installed (avoids noisy 404 console errors until the user clicks Re-check).
    const existingSandbox = state.keys.filter((k) => k.storage_mode === 'sandbox');
    if (healthReachable && !state.rpcReady && !forceCheck) {
        state.dbKeysReady = false;
        state.keys = existingSandbox;
        return;
    }

    try {
        const { data, error } = await supabase
            .from('agent_api_keys')
            .select('id, name, key_prefix, scopes, allowed_course_ids, allowed_track_ids, created_by_name, expires_at, revoked_at, last_used_at, request_count, created_at')
            .order('created_at', { ascending: false });

        if (error) {
            state.dbKeysReady = !isMissingTableOrFn(error);
            state.keys = existingSandbox;
        } else {
            state.dbKeysReady = true;
            const dbKeys = (data || []).map((k) => ({ ...k, storage_mode: 'live' }));
            state.keys = [...dbKeys, ...existingSandbox];
        }
    } catch {
        state.dbKeysReady = false;
        state.keys = existingSandbox;
    }

    // 3. Load recent audit logs if available
    if (state.dbKeysReady) {
        try {
            const { data } = await supabase
                .from('agent_api_logs')
                .select('id, key_name, action, target_type, target_id, status, summary, http_status, created_at')
                .order('created_at', { ascending: false })
                .limit(25);
            if (Array.isArray(data)) state.logs = data;
        } catch {
            // Keep existing logs
        }
    }
}

// ============================================================================
// PROMPT COMPUTATION
// ============================================================================
function computeCurrentPromptAndPlan() {
    const f = state.form;
    const course = getCourseWithContext(f.courseId);
    const courseMaterials = course ? getCourseMaterials(course.course_id) : [];
    const courseDocuments = course ? getCourseDocuments(course.course_id, courseMaterials) : [];
    const presetMeta = TASK_PRESETS[f.taskPreset] || TASK_PRESETS.full_course;

    const endIdxNum = f.endIndex !== '' && f.endIndex !== null ? Number(f.endIndex) : null;
    const plan = computeCourseDistributionPlan({
        courseId: course?.course_id || '',
        materials: courseMaterials,
        quizCount: presetMeta.includeQuizzes ? Number(f.quizCount) : 0,
        projectCount: presetMeta.includeProjects ? Number(f.projectCount) : 0,
        startIndex: Number(f.startIndex) || 1,
        endIndex: endIdxNum,
        quizLinkStrategy: f.quizLinkStrategy,
        projectPlacement: f.projectPlacement,
    });

    const selectedSecret = state.selectedSessionKeyId
        ? state.sessionSecrets.get(state.selectedSessionKeyId) || ''
        : '';

    const effectiveBaseUrl = String(f.customBaseUrl || window.location.origin || '').trim().replace(/\/+$/, '');

    const prompt = buildAgentAutomationPrompt({
        transport: f.transport,
        baseUrl: effectiveBaseUrl,
        supabaseUrl: CONFIG.SUPABASE.URL,
        supabaseAnonKey: CONFIG.SUPABASE.ANON_KEY,
        apiKey: selectedSecret,
        includeKeyInPrompt: f.includeKeyInPrompt && Boolean(selectedSecret),
        course,
        materials: courseMaterials,
        documents: courseDocuments,
        taskPreset: f.taskPreset,
        quizCount: f.quizCount,
        questionsPerQuiz: f.questionsPerQuiz,
        quizPassingScore: f.quizPassingScore,
        quizMaxXp: f.quizMaxXp,
        quizAttempts: f.quizAttempts,
        quizLinkStrategy: f.quizLinkStrategy,
        quizDifficulty: f.quizDifficulty,
        projectCount: f.projectCount,
        rubricCriteriaCount: f.rubricCriteriaCount,
        projectMaxPoints: f.projectMaxPoints,
        submissionMethod: f.submissionMethod,
        projectPlacement: f.projectPlacement,
        startIndex: f.startIndex,
        endIndex: endIdxNum,
        language: f.language,
        customInstructions: f.customInstructions,
        avoidDuplicates: f.avoidDuplicates,
        includeVideoManifest: f.includeVideoManifest,
        verifyStepByStep: f.verifyStepByStep,
    });

    const curlCmd = buildQuickCurlTest({
        transport: f.transport,
        baseUrl: effectiveBaseUrl,
        supabaseUrl: CONFIG.SUPABASE.URL,
        supabaseAnonKey: CONFIG.SUPABASE.ANON_KEY,
        apiKey: f.includeKeyInPrompt && selectedSecret ? selectedSecret : '',
        courseId: course?.course_id || '',
    });

    return { course, courseMaterials, courseDocuments, plan, prompt, curlCmd };
}

// ============================================================================
// RENDERING
// ============================================================================
function renderRoot() {
    const container = document.getElementById('agent-automation-root');
    if (!container) return;

    const readinessText = state.dbKeysReady && state.rpcReady
        ? 'Live Database API Connected'
        : 'Sandbox Mode (Run SQL migration for live writes)';

    container.innerHTML = `
        <!-- Workspace Header -->
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-3 sm:p-5 md:p-6 border-b border-white/10 bg-b-surface shrink-0">
            <div class="min-w-0">
                <h2 class="text-base sm:text-xl md:text-2xl font-bold text-white tracking-tight truncate font-display">
                    AI Agent Automation &amp; API
                </h2>
                <div class="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs text-gray-400 mt-1">
                    <span>External Agent Control API</span>
                    <span aria-hidden="true">·</span>
                    <span class="font-mono tabular-nums">${state.courses.length} ${state.courses.length === 1 ? 'course' : 'courses'} indexed</span>
                    <span aria-hidden="true">·</span>
                    <span class="${state.dbKeysReady && state.rpcReady ? 'text-white font-semibold' : 'text-gray-400'}">${escapeHtml(readinessText)}</span>
                </div>
            </div>

            <!-- Sub-view Segmented Control -->
            <div class="flex items-center gap-1 p-1 bg-black border border-white/10 rounded-xl w-full sm:w-auto overflow-x-auto custom-scroll shrink-0" role="tablist" aria-label="Agent Automation Views">
                ${renderSubtabBtn('studio', 'Mission Prompt Studio', 'fa-wand-magic-sparkles')}
                ${renderSubtabBtn('keys', 'API Keys & Access', 'fa-key')}
                ${renderSubtabBtn('playground', 'Live API Playground', 'fa-terminal')}
            </div>
        </div>

        <!-- Active Sub-View Canvas -->
        <div class="flex-1 overflow-y-auto custom-scroll p-3 sm:p-5 md:p-6">
            ${state.activeSubtab === 'studio' ? renderStudioView() : ''}
            ${state.activeSubtab === 'keys' ? renderKeysView() : ''}
            ${state.activeSubtab === 'playground' ? renderPlaygroundView() : ''}
        </div>
    `;

    bindEvents();
}

function renderDistributionPreviewInner(plan, f) {
    return `
        <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
            <div>
                <h3 class="text-sm font-bold text-white">Automated Distribution Preview</h3>
                <p class="text-[11px] text-gray-400 mt-0.5">Live breakdown of how the agent will divide and attach assessments across this course.</p>
            </div>
            <div class="text-xs font-mono tabular-nums text-gray-300">
                ${plan.slicedCount} ${plan.slicedCount === 1 ? 'video' : 'videos'} · ${plan.quizChunks.length} ${plan.quizChunks.length === 1 ? 'quiz' : 'quizzes'} · ${plan.projectChunks.length} ${plan.projectChunks.length === 1 ? 'project' : 'projects'}
            </div>
        </div>

        ${(plan.quizChunks.length === 0 && plan.projectChunks.length === 0) ? `
            <p class="text-xs text-gray-400 py-2">No automated quiz or project chunks configured — the prompt will instruct the agent using your custom instructions.</p>
        ` : `
            <div class="overflow-x-auto custom-scroll">
                <table class="w-full text-left text-xs min-w-[480px]">
                    <thead class="text-[11px] text-gray-400 border-b border-white/10">
                        <tr>
                            <th class="py-2 pr-3 font-semibold">Item</th>
                            <th class="py-2 px-3 font-semibold">Covered Range</th>
                            <th class="py-2 pl-3 font-semibold">Attachment Target</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-white/5">
                        ${plan.quizChunks.map((c) => `
                            <tr>
                                <td class="py-2 pr-3 font-semibold text-white whitespace-nowrap">Quiz ${c.index} (${escapeHtml(f.questionsPerQuiz)} Qs)</td>
                                <td class="py-2 px-3 text-gray-300 font-mono tabular-nums whitespace-nowrap">${c.fromVideo !== null ? `Videos #${c.fromVideo}–#${c.toVideo} (${c.videos.length})` : 'Course-wide'}</td>
                                <td class="py-2 pl-3 text-gray-400 font-mono text-[11px] truncate max-w-[260px]">${escapeHtml(c.targets.map((t) => `${t.target_type}:${t.target_id}`).join(', ') || 'Course level')}</td>
                            </tr>
                        `).join('')}
                        ${plan.projectChunks.map((c) => `
                            <tr>
                                <td class="py-2 pr-3 font-semibold text-white whitespace-nowrap">${escapeHtml(c.roleLabel)} (${escapeHtml(f.projectMaxPoints)} XP)</td>
                                <td class="py-2 px-3 text-gray-300 font-mono tabular-nums whitespace-nowrap">${c.fromVideo !== null ? `Videos #${c.fromVideo}–#${c.toVideo}` : 'Full Course'}</td>
                                <td class="py-2 pl-3 text-gray-400 font-mono text-[11px] truncate max-w-[260px]">${escapeHtml(c.targets.map((t) => `${t.target_type}:${t.target_id}`).join(', ') || 'Course level')}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `}
    `;
}

function renderSubtabBtn(id, label, icon) {
    const active = state.activeSubtab === id;
    const cls = active
        ? 'bg-b-primary text-black font-bold shadow-sm'
        : 'text-gray-400 hover:text-white hover:bg-white/5 font-medium';
    return `
        <button
            type="button"
            role="tab"
            aria-selected="${active ? 'true' : 'false'}"
            data-ag-subtab="${id}"
            class="px-3 py-2 rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${cls}"
        >
            <i class="fas ${icon} text-[11px]"></i>
            <span>${label}</span>
        </button>
    `;
}

function renderStudioView() {
    const f = state.form;
    const filteredPhases = f.trackId === 'all'
        ? state.phases
        : state.phases.filter((p) => String(p.track_id) === String(f.trackId));
    const phaseIdSet = new Set(filteredPhases.map((p) => String(p.phase_id)));

    const filteredCourses = state.courses.filter((c) => {
        if (f.phaseId !== 'all') return String(c.phase_id) === String(f.phaseId);
        if (f.trackId !== 'all') return phaseIdSet.has(String(c.phase_id));
        return true;
    });

    const { course, courseMaterials, courseDocuments, plan, prompt } = computeCurrentPromptAndPlan();
    const existingCounts = course ? getCourseExistingCounts(course.course_id, courseMaterials) : { quizzesCount: 0, projectsCount: 0 };
    const presetMeta = TASK_PRESETS[f.taskPreset] || TASK_PRESETS.full_course;
    const hasSessionKeys = state.sessionSecrets.size > 0;

    const inputCls = 'w-full bg-black border border-white/10 focus:border-b-primary rounded-xl px-3 py-2 text-xs sm:text-sm text-white outline-none transition-colors';
    const labelCls = 'block text-[11px] font-semibold text-gray-300 mb-1.5';

    return `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start max-w-[1440px] mx-auto">
            <!-- Left Column: Task Customization Inputs -->
            <div class="lg:col-span-5 space-y-5">
                <!-- 1. Target Course & Video Range -->
                <section class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div class="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                        <div>
                            <h3 class="text-sm font-bold text-white">01. Target Course &amp; Scope</h3>
                            <p class="text-[11px] text-gray-400 mt-0.5">Choose the course and optional video slice the agent will automate.</p>
                        </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label for="ag-track" class="${labelCls}">Track Filter</label>
                            <select id="ag-track" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                <option value="all">All Tracks (${state.tracks.length})</option>
                                ${state.tracks.map((t) => `<option value="${escapeHtml(t.id)}" ${String(f.trackId) === String(t.id) ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
                            </select>
                        </div>
                        <div>
                            <label for="ag-phase" class="${labelCls}">Phase Filter</label>
                            <select id="ag-phase" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                <option value="all">All Phases (${filteredPhases.length})</option>
                                ${filteredPhases.map((p) => `<option value="${escapeHtml(p.phase_id)}" ${String(f.phaseId) === String(p.phase_id) ? 'selected' : ''}>${escapeHtml(p.title)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div>
                        <label for="ag-course" class="${labelCls}">Target Course *</label>
                        <select id="ag-course" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                            ${filteredCourses.length === 0
                                ? '<option value="">No courses available in this filter</option>'
                                : filteredCourses.map((c) => `<option value="${escapeHtml(c.course_id)}" ${String(f.courseId) === String(c.course_id) ? 'selected' : ''}>${escapeHtml(c.title)} (${escapeHtml(c.course_id)})</option>`).join('')}
                        </select>
                        ${course ? `
                            <div class="flex flex-wrap items-center gap-2 text-[11px] text-gray-400 mt-2 font-mono tabular-nums">
                                <span class="text-white font-semibold">${courseMaterials.length} videos</span>
                                <span aria-hidden="true">·</span>
                                <span>${courseDocuments.length} docs</span>
                                <span aria-hidden="true">·</span>
                                <span>${existingCounts.quizzesCount} existing quizzes</span>
                                <span aria-hidden="true">·</span>
                                <span>${existingCounts.projectsCount} existing projects</span>
                            </div>
                        ` : ''}
                    </div>

                    <div class="grid grid-cols-2 gap-3 pt-1">
                        <div>
                            <label for="ag-start-idx" class="${labelCls}">Start Video #</label>
                            <input id="ag-start-idx" type="number" min="1" max="${Math.max(1, courseMaterials.length)}" value="${escapeHtml(f.startIndex)}" class="${inputCls} font-mono tabular-nums" />
                        </div>
                        <div>
                            <label for="ag-end-idx" class="${labelCls}">End Video # (blank = last)</label>
                            <input id="ag-end-idx" type="number" min="1" max="${Math.max(1, courseMaterials.length)}" placeholder="${courseMaterials.length || 'Last'}" value="${escapeHtml(f.endIndex)}" class="${inputCls} font-mono tabular-nums" />
                        </div>
                    </div>
                </section>

                <!-- 2. Task Preset & Deliverables -->
                <section class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div class="pb-3 border-b border-white/10">
                        <h3 class="text-sm font-bold text-white">02. Task Deliverables &amp; Distribution</h3>
                        <p class="text-[11px] text-gray-400 mt-0.5">Configure how many quizzes and projects the agent should build and link.</p>
                    </div>

                    <!-- Preset Segmented Buttons -->
                    <div class="grid grid-cols-2 gap-1.5 p-1 bg-black border border-white/10 rounded-xl">
                        ${Object.values(TASK_PRESETS).map((preset) => {
                            const active = f.taskPreset === preset.id;
                            return `
                                <button
                                    type="button"
                                    data-ag-preset="${preset.id}"
                                    class="px-2.5 py-2 rounded-lg text-xs transition-colors whitespace-nowrap truncate cursor-pointer ${active ? 'bg-b-primary text-black font-bold' : 'text-gray-400 hover:text-white hover:bg-white/5 font-medium'}"
                                >${escapeHtml(preset.label)}</button>
                            `;
                        }).join('')}
                    </div>

                    ${presetMeta.includeQuizzes ? `
                        <div class="space-y-3 pt-2 border-t border-white/10">
                            <div class="flex items-center justify-between">
                                <span class="text-xs font-bold text-white">Quizzes Configuration</span>
                                <span id="ag-quiz-planned-count" class="text-[11px] text-gray-400 font-mono tabular-nums">${plan.quizChunks.length} planned</span>
                            </div>
                            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                <div>
                                    <label for="ag-quiz-count" class="${labelCls}">Quizzes Count</label>
                                    <input id="ag-quiz-count" type="number" min="0" max="50" value="${escapeHtml(f.quizCount)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-q-per-quiz" class="${labelCls}">Questions / Quiz</label>
                                    <input id="ag-q-per-quiz" type="number" min="1" max="100" value="${escapeHtml(f.questionsPerQuiz)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-quiz-xp" class="${labelCls}">Max XP</label>
                                    <input id="ag-quiz-xp" type="number" min="10" max="5000" step="10" value="${escapeHtml(f.quizMaxXp)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-quiz-pass" class="${labelCls}">Pass Score %</label>
                                    <input id="ag-quiz-pass" type="number" min="0" max="100" value="${escapeHtml(f.quizPassingScore)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-quiz-attempts" class="${labelCls}">Attempts</label>
                                    <input id="ag-quiz-attempts" type="number" min="1" max="50" value="${escapeHtml(f.quizAttempts)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-quiz-diff" class="${labelCls}">Difficulty</label>
                                    <select id="ag-quiz-diff" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                        ${['Foundational', 'Engineering Practical', 'Exam-Grade Technical'].map((d) => `<option value="${d}" ${f.quizDifficulty === d ? 'selected' : ''}>${d}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label for="ag-quiz-link-strategy" class="${labelCls}">Quiz Linking Strategy</label>
                                <select id="ag-quiz-link-strategy" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                    ${Object.entries(QUIZ_LINK_STRATEGIES).map(([k, desc]) => `<option value="${k}" ${f.quizLinkStrategy === k ? 'selected' : ''}>${escapeHtml(desc)}</option>`).join('')}
                                </select>
                            </div>
                        </div>
                    ` : ''}

                    ${presetMeta.includeProjects ? `
                        <div class="space-y-3 pt-3 border-t border-white/10">
                            <div class="flex items-center justify-between">
                                <span class="text-xs font-bold text-white">Projects Configuration</span>
                                <span id="ag-proj-planned-count" class="text-[11px] text-gray-400 font-mono tabular-nums">${plan.projectChunks.length} planned</span>
                            </div>
                            <div class="grid grid-cols-2 gap-3">
                                <div>
                                    <label for="ag-proj-count" class="${labelCls}">Projects</label>
                                    <input id="ag-proj-count" type="number" min="0" max="20" value="${escapeHtml(f.projectCount)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-rubric-count" class="${labelCls}">Rubric Items</label>
                                    <input id="ag-rubric-count" type="number" min="1" max="20" value="${escapeHtml(f.rubricCriteriaCount)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-proj-xp" class="${labelCls}">Max Points</label>
                                    <input id="ag-proj-xp" type="number" min="10" max="10000" step="10" value="${escapeHtml(f.projectMaxPoints)}" class="${inputCls} font-mono tabular-nums" />
                                </div>
                                <div>
                                    <label for="ag-sub-method" class="${labelCls}">Submission</label>
                                    <select id="ag-sub-method" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                        ${['github_link', 'drive_link', 'zip_file', 'any_link'].map((m) => `<option value="${m}" ${f.submissionMethod === m ? 'selected' : ''}>${m}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label for="ag-proj-placement" class="${labelCls}">Project Placement Strategy</label>
                                <select id="ag-proj-placement" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                    ${Object.entries(PROJECT_PLACEMENT_STRATEGIES).map(([k, desc]) => `<option value="${k}" ${f.projectPlacement === k ? 'selected' : ''}>${escapeHtml(desc)}</option>`).join('')}
                                </select>
                            </div>
                        </div>
                    ` : ''}
                </section>

                <!-- 3. Custom Instructions & API Transport -->
                <section class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div class="pb-3 border-b border-white/10">
                        <h3 class="text-sm font-bold text-white">03. Custom Instructions &amp; API Access</h3>
                        <p class="text-[11px] text-gray-400 mt-0.5">Tailor tone, constraints, and how the agent authenticates with the platform.</p>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label for="ag-language" class="${labelCls}">Content Language</label>
                            <select id="ag-language" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                ${['English (Technical)', 'Arabic', 'Bilingual (EN Technical + AR Explanations)'].map((lang) => `<option value="${lang}" ${f.language === lang ? 'selected' : ''}>${lang}</option>`).join('')}
                            </select>
                        </div>
                        <div>
                            <label for="ag-transport" class="${labelCls}">API Endpoint Mode</label>
                            <select id="ag-transport" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                <option value="supabase_rpc" ${f.transport === 'supabase_rpc' ? 'selected' : ''}>Direct Supabase RPC (Python / External / Anywhere)</option>
                                <option value="rest" ${f.transport === 'rest' ? 'selected' : ''}>Platform REST API (/api/agent/v1)</option>
                            </select>
                        </div>
                    </div>

                    ${f.transport === 'rest' ? `
                        <div class="space-y-2">
                            <label for="ag-custom-base-url" class="${labelCls}">Public REST Base URL</label>
                            <input id="ag-custom-base-url" type="url" placeholder="https://your-production-domain.com" value="${escapeHtml(f.customBaseUrl)}" class="${inputCls} font-mono text-xs" />
                            ${isCookieGatedHost(f.customBaseUrl) ? `
                                <div class="p-3 rounded-xl bg-black border border-white/15 text-[11px] text-gray-300 space-y-2">
                                    <p><strong>External Agent Note:</strong> Preview/local URLs (<code class="font-mono text-white">ais-dev-*</code> / <code class="font-mono text-white">localhost</code>) require browser cookies, so external Python/curl/n8n scripts are blocked by the proxy. Deploy to your public domain or use <strong>Direct Supabase RPC</strong>.</p>
                                    <button type="button" id="ag-btn-switch-rpc" class="px-3 py-1.5 rounded-lg bg-b-primary hover:bg-white text-black font-bold text-[11px] cursor-pointer">
                                        Switch to Direct Supabase RPC (Recommended for Python / External Agents)
                                    </button>
                                </div>
                            ` : ''}
                        </div>
                    ` : `
                        <div class="p-2.5 rounded-xl bg-black border border-white/10 text-[11px] text-gray-400">
                            Using public gateway <code class="font-mono text-gray-200">${escapeHtml(CONFIG.SUPABASE.URL)}/rest/v1/rpc/agent_api_dispatch</code> — works directly from Python, Pydroid 3, Claude, Cursor, and curl with no browser cookies required.
                        </div>
                    `}

                    <div>
                        <label for="ag-custom-instructions" class="${labelCls}">Custom Task Instructions (Optional)</label>
                        <textarea
                            id="ag-custom-instructions"
                            rows="3"
                            placeholder="e.g. Emphasize timing analysis & FSM edge cases; include at least 2 Verilog code-reading questions per quiz; design Project 3 as a full UART controller capstone."
                            class="${inputCls} resize-y"
                        >${escapeHtml(f.customInstructions)}</textarea>
                    </div>

                    <div class="space-y-2 pt-1">
                        <label class="flex items-center gap-2.5 text-xs text-gray-300 cursor-pointer">
                            <input id="ag-avoid-dupes" type="checkbox" ${f.avoidDuplicates ? 'checked' : ''} class="w-4 h-4 rounded" />
                            <span>Prevent duplicate titles (<code class="font-mono text-[11px] text-white">skip_if_exists: true</code>)</span>
                        </label>
                        <label class="flex items-center gap-2.5 text-xs text-gray-300 cursor-pointer">
                            <input id="ag-verify-step" type="checkbox" ${f.verifyStepByStep ? 'checked' : ''} class="w-4 h-4 rounded" />
                            <span>Enforce sequential create-and-verify loop (Quiz 1 → Quiz 2 → ... → Projects)</span>
                        </label>
                        <label class="flex items-center gap-2.5 text-xs text-gray-300 cursor-pointer">
                            <input id="ag-include-manifest" type="checkbox" ${f.includeVideoManifest ? 'checked' : ''} class="w-4 h-4 rounded" />
                            <span>Embed pre-loaded course materials &amp; content IDs snapshot inside prompt</span>
                        </label>
                    </div>

                    <!-- Optional Key Injection -->
                    <div class="pt-3 border-t border-white/10 space-y-2">
                        <div class="flex items-center justify-between gap-2">
                            <label class="flex items-center gap-2 text-xs text-gray-200 font-semibold cursor-pointer">
                                <input id="ag-inject-key" type="checkbox" ${f.includeKeyInPrompt && hasSessionKeys ? 'checked' : ''} ${!hasSessionKeys ? 'disabled' : ''} class="w-4 h-4 rounded" />
                                <span>Embed active session API key directly in prompt</span>
                            </label>
                            <button type="button" data-ag-goto-keys="true" class="text-[11px] text-gray-300 hover:text-white underline cursor-pointer whitespace-nowrap">
                                ${hasSessionKeys ? 'Manage Keys' : 'Create API Key'}
                            </button>
                        </div>
                        ${hasSessionKeys ? `
                            <select id="ag-session-key-select" data-no-custom-select="true" class="${inputCls} font-mono text-xs cursor-pointer">
                                ${Array.from(state.sessionSecrets.entries()).map(([id, raw]) => {
                                    const meta = state.keys.find((k) => k.id === id);
                                    return `<option value="${escapeHtml(id)}" ${state.selectedSessionKeyId === id ? 'selected' : ''}>${escapeHtml(meta?.name || 'Session Key')} (${escapeHtml(extractKeyPrefix(raw))})</option>`;
                                }).join('')}
                            </select>
                        ` : `
                            <p class="text-[11px] text-gray-500">By default, the prompt uses a safe <code class="font-mono text-gray-300">&lt;PASTE_YOUR_AGENT_API_KEY&gt;</code> placeholder. Generate a key in <strong>API Keys &amp; Access</strong> to inject it here.</p>
                        `}
                    </div>
                </section>
            </div>

            <!-- Right Column: Live Distribution Plan & Ready-to-Paste Agent Mission Prompt -->
            <div class="lg:col-span-7 space-y-5 lg:sticky lg:top-0">
                <!-- Live Distribution Preview -->
                <section id="ag-distribution-preview" class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
                    ${renderDistributionPreviewInner(plan, f)}
                </section>

                <!-- Customized Mission Prompt Output -->
                <section class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                        <div>
                            <h3 class="text-sm font-bold text-white">Customized Agent Mission Prompt</h3>
                            <div id="ag-prompt-stats" class="text-[11px] text-gray-400 font-mono tabular-nums mt-0.5">
                                ${prompt.split('\n').length} lines · ${prompt.length.toLocaleString()} chars · ~${Math.ceil(prompt.length / 4).toLocaleString()} tokens
                            </div>
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
                            <button type="button" id="ag-btn-copy-prompt" class="px-4 py-2 rounded-xl bg-b-primary hover:bg-white text-black font-bold text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer">
                                <i class="fas fa-copy"></i>
                                <span>Copy Prompt</span>
                            </button>
                            <button type="button" id="ag-btn-download-md" class="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-semibold text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer">
                                <i class="fas fa-download"></i>
                                <span>.md</span>
                            </button>
                            <button type="button" id="ag-btn-copy-curl" class="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-semibold text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer">
                                <i class="fas fa-terminal"></i>
                                <span>Copy curl</span>
                            </button>
                            <button type="button" id="ag-btn-download-manifest" class="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-semibold text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer">
                                <i class="fas fa-file-code"></i>
                                <span>Manifest JSON</span>
                            </button>
                        </div>
                    </div>

                    <textarea
                        id="ag-prompt-output"
                        aria-label="Generated Agent Mission Prompt"
                        rows="20"
                        class="w-full bg-black border border-white/10 rounded-xl p-3.5 text-xs text-gray-200 font-mono leading-relaxed outline-none focus:border-b-primary custom-scroll resize-y select-text"
                    >${escapeHtml(prompt)}</textarea>
                </section>
            </div>
        </div>
    `;
}

function renderKeysView() {
    const inputCls = 'w-full bg-black border border-white/10 focus:border-b-primary rounded-xl px-3 py-2 text-xs sm:text-sm text-white outline-none transition-colors';
    const labelCls = 'block text-[11px] font-semibold text-gray-300 mb-1.5';

    return `
        <div class="space-y-5 max-w-[1440px] mx-auto">
            ${(!state.dbKeysReady || !state.rpcReady) ? `
                <div class="bg-b-surface border border-white/15 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div class="space-y-1">
                        <h3 class="text-sm font-bold text-white">One-Time Supabase SQL Migration for Live Agent Writes</h3>
                        <p class="text-xs text-gray-400 leading-relaxed max-w-3xl">
                            Run <code class="font-mono text-gray-200">docs/create_agent_api.sql</code> once in your Supabase SQL Editor to persist keys in <code class="font-mono text-gray-200">agent_api_keys</code> and enable atomic live writes via <code class="font-mono text-gray-200">agent_api_dispatch</code>. Until applied, keys created below operate in <strong>Sandbox Mode</strong> (live course reads + dry-run write validation).
                        </p>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 shrink-0">
                        <button type="button" id="ag-btn-copy-sql" class="px-4 py-2 rounded-xl bg-b-primary hover:bg-white text-black font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5">
                            <i class="fas fa-database"></i>
                            <span>Copy Setup SQL</span>
                        </button>
                        <button type="button" id="ag-btn-recheck-db" class="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5">
                            <i class="fas fa-rotate"></i>
                            <span>Re-check Status</span>
                        </button>
                    </div>
                </div>
            ` : ''}

            ${state.lastCreatedSecret ? `
                <div id="ag-secret-reveal" class="bg-b-surface border border-white/30 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 class="text-sm font-bold text-white">API Key Created: ${escapeHtml(state.lastCreatedSecret.name)}</h3>
                            <p class="text-xs text-gray-300 mt-0.5">Copy this secret key now. Only its SHA-256 hash is stored — it will not be shown again once dismissed.</p>
                        </div>
                        <button type="button" id="ag-dismiss-secret" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-300 cursor-pointer">Dismiss</button>
                    </div>
                    <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <code id="ag-raw-secret-code" class="flex-1 bg-black border border-white/15 rounded-xl px-3.5 py-2.5 font-mono text-xs text-white break-all select-all">${escapeHtml(state.lastCreatedSecret.rawKey)}</code>
                        <button type="button" id="ag-copy-secret" class="px-4 py-2.5 rounded-xl bg-b-primary hover:bg-white text-black font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer">Copy Key</button>
                        <button type="button" id="ag-use-secret-in-studio" class="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer">Use in Prompt Studio</button>
                    </div>
                </div>
            ` : ''}

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <!-- Create Key Form -->
                <form id="ag-create-key-form" class="lg:col-span-5 bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div class="pb-3 border-b border-white/10">
                        <h3 class="text-sm font-bold text-white">Generate Scoped Agent API Key</h3>
                        <p class="text-[11px] text-gray-400 mt-0.5">Grant least-privilege scopes and optionally lock the key to a single course.</p>
                    </div>

                    <div>
                        <label for="ag-key-name" class="${labelCls}">Agent / Key Label *</label>
                        <input id="ag-key-name" type="text" required maxlength="80" placeholder="e.g. Claude Digital Logic Course Builder" class="${inputCls}" />
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label for="ag-key-expiry" class="${labelCls}">Expiration</label>
                            <select id="ag-key-expiry" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                <option value="24h">24 Hours</option>
                                <option value="7d" selected>7 Days</option>
                                <option value="30d">30 Days</option>
                                <option value="90d">90 Days</option>
                                <option value="never">No Expiration</option>
                            </select>
                        </div>
                        <div>
                            <label for="ag-key-course-scope" class="${labelCls}">Course Access Scope</label>
                            <select id="ag-key-course-scope" data-no-custom-select="true" class="${inputCls} cursor-pointer">
                                <option value="all">All Courses</option>
                                ${state.courses.map((c) => `<option value="${escapeHtml(c.course_id)}" ${String(state.form.courseId) === String(c.course_id) ? 'selected' : ''}>Only: ${escapeHtml(c.title)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="space-y-2">
                        <span class="${labelCls}">Granted API Scopes</span>
                        <div class="space-y-2">
                            ${AGENT_API_SCOPES.map((sc) => `
                                <label class="flex items-start gap-2.5 p-2.5 rounded-xl bg-black border border-white/5 hover:border-white/15 cursor-pointer transition-colors">
                                    <input type="checkbox" name="ag-scope" value="${sc.id}" ${sc.defaultEnabled ? 'checked' : ''} class="mt-0.5 w-4 h-4 rounded" />
                                    <div class="min-w-0">
                                        <div class="text-xs font-semibold text-white flex items-center gap-2">
                                            <span>${escapeHtml(sc.label)}</span>
                                            <span class="font-mono text-[10px] text-gray-400">${escapeHtml(sc.id)}</span>
                                        </div>
                                        <p class="text-[11px] text-gray-500 mt-0.5">${escapeHtml(sc.description)}</p>
                                    </div>
                                </label>
                            `).join('')}
                        </div>
                    </div>

                    <button type="submit" id="ag-btn-generate-key" class="w-full py-2.5 px-4 rounded-xl bg-b-primary hover:bg-white text-black font-bold text-xs sm:text-sm transition-colors cursor-pointer">
                        Generate API Key
                    </button>
                </form>

                <!-- Keys List + Activity Log -->
                <div class="lg:col-span-7 space-y-5">
                    <section class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
                        <div class="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                            <div>
                                <h3 class="text-sm font-bold text-white">Issued API Keys</h3>
                                <p class="text-[11px] text-gray-400 font-mono tabular-nums mt-0.5">${state.keys.length} total keys</p>
                            </div>
                            <button type="button" id="ag-btn-refresh-keys" class="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-200 cursor-pointer whitespace-nowrap">
                                <i class="fas fa-sync-alt mr-1"></i>Refresh
                            </button>
                        </div>

                        ${state.keys.length === 0 ? `
                            <div class="py-8 text-center space-y-1">
                                <p class="text-xs font-semibold text-gray-300">No Agent API keys issued yet</p>
                                <p class="text-[11px] text-gray-500">Create a scoped key on the left to authorize Claude, ChatGPT, Cursor, or custom automation scripts.</p>
                            </div>
                        ` : `
                            <div class="divide-y divide-white/5">
                                ${state.keys.map((k) => {
                                    const isRevoked = Boolean(k.revoked_at);
                                    const isExpired = k.expires_at && new Date(k.expires_at).getTime() <= Date.now();
                                    const statusLabel = isRevoked ? 'Revoked' : (isExpired ? 'Expired' : 'Active');
                                    const scopeList = Array.isArray(k.scopes) ? k.scopes.join(', ') : '';
                                    const courseRestriction = Array.isArray(k.allowed_course_ids) && k.allowed_course_ids.length > 0
                                        ? `Course: ${k.allowed_course_ids.join(', ')}`
                                        : 'All courses';
                                    return `
                                        <div class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                            <div class="min-w-0 space-y-1">
                                                <div class="flex flex-wrap items-center gap-2">
                                                    <span class="text-xs sm:text-sm font-bold text-white truncate">${escapeHtml(k.name)}</span>
                                                    <span class="font-mono text-[11px] text-gray-400">${escapeHtml(k.key_prefix)}</span>
                                                </div>
                                                <div class="flex flex-wrap items-center gap-2 text-[11px] text-gray-400 font-mono tabular-nums">
                                                    <span class="${statusLabel === 'Active' ? 'text-white font-semibold' : 'text-gray-500 line-through'}">${statusLabel}</span>
                                                    <span aria-hidden="true">·</span>
                                                    <span>${k.storage_mode === 'sandbox' ? 'Sandbox' : 'Live DB'}</span>
                                                    <span aria-hidden="true">·</span>
                                                    <span>${escapeHtml(courseRestriction)}</span>
                                                    <span aria-hidden="true">·</span>
                                                    <span>${Number(k.request_count || 0)} calls</span>
                                                </div>
                                                <div class="text-[11px] text-gray-500 font-mono truncate">${escapeHtml(scopeList)}</div>
                                            </div>
                                            <div class="flex items-center gap-2 shrink-0">
                                                ${!isRevoked ? `
                                                    <button type="button" data-ag-revoke-key="${escapeHtml(k.id)}" data-ag-key-mode="${escapeHtml(k.storage_mode || 'live')}" aria-label="Revoke key ${escapeHtml(k.name)}" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-xs text-gray-200 font-semibold cursor-pointer whitespace-nowrap">
                                                        Revoke
                                                    </button>
                                                ` : ''}
                                                <button type="button" data-ag-delete-key="${escapeHtml(k.id)}" data-ag-key-mode="${escapeHtml(k.storage_mode || 'live')}" aria-label="Delete key ${escapeHtml(k.name)}" class="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-xs text-gray-400 hover:text-white cursor-pointer whitespace-nowrap">
                                                    Delete
                                                </button>
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        `}
                    </section>

                    <!-- Recent Agent Activity -->
                    <section class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
                        <div class="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                            <h3 class="text-sm font-bold text-white">Recent Agent Activity</h3>
                            <span class="text-[11px] text-gray-400 font-mono tabular-nums">${state.logs.length} events</span>
                        </div>
                        ${state.logs.length === 0 ? `
                            <p class="text-xs text-gray-500 py-4 text-center">No agent API actions recorded yet. When an agent creates quizzes or projects, every action appears here.</p>
                        ` : `
                            <div class="divide-y divide-white/5 max-h-72 overflow-y-auto custom-scroll">
                                ${state.logs.map((log) => `
                                    <div class="py-2.5 flex items-start justify-between gap-3 text-xs">
                                        <div class="min-w-0">
                                            <div class="font-semibold text-white truncate">${escapeHtml(log.action)} · ${escapeHtml(log.key_name || 'Agent')}</div>
                                            <div class="text-[11px] text-gray-400 truncate mt-0.5">${escapeHtml(log.summary || log.target_id || '')}</div>
                                        </div>
                                        <div class="text-right font-mono tabular-nums text-[11px] text-gray-400 shrink-0">
                                            <div>${escapeHtml(log.http_status || 200)} ${escapeHtml(log.status || 'ok')}</div>
                                            <div class="text-[10px] text-gray-500">${log.created_at ? new Date(log.created_at).toLocaleTimeString() : ''}</div>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        `}
                    </section>
                </div>
            </div>
        </div>
    `;
}

function getDefaultPlaygroundBody(endpoint) {
    const course = getCourseWithContext(state.form.courseId);
    const mats = course ? getCourseMaterials(course.course_id) : [];
    const firstContentId = mats[0]?.content_id || 'cnt_sample_1';
    const courseId = course?.course_id || 'crs_sample_1';

    if (endpoint === 'POST /quizzes') {
        return JSON.stringify({
            dry_run: state.playground.dryRun,
            skip_if_exists: true,
            quiz: {
                title: `Sample Agent Quiz — ${course?.title || 'Course'}`,
                description: 'Automated validation quiz created via Agent API',
                passing_score: 70,
                max_xp: 100,
                attempts_allowed: 3,
                questions_to_show: 2,
            },
            questions: [
                {
                    question_text: 'Which hazard can occur when combining asynchronous signals without synchronization?',
                    option_a: 'Metastability',
                    option_b: 'Static power collapse',
                    option_c: 'Zero-delay synthesis',
                    option_d: 'Infinite fan-in',
                    correct_answer: 'A',
                    hint: 'Violating setup/hold windows causes flip-flops to enter a metastable state.',
                },
                {
                    question_text: 'What ensures deterministic state transitions in a synchronous FSM?',
                    option_a: 'Combinational feedback loops',
                    option_b: 'Edge-triggered flip-flops driven by a shared clock',
                    option_c: 'Unclocked latches',
                    option_d: 'Floating reset lines',
                    correct_answer: 'B',
                    hint: 'Synchronous state elements update only on active clock edges.',
                },
            ],
            targets: [{ target_type: 'content', target_id: firstContentId }],
        }, null, 2);
    }

    if (endpoint === 'POST /projects') {
        return JSON.stringify({
            dry_run: state.playground.dryRun,
            skip_if_exists: true,
            project: {
                title: `Sample Agent Capstone — ${course?.title || 'Course'}`,
                description: '<p>Design, simulate, and verify the module covered in this course section.</p><ul><li>Clean synthesizable RTL</li><li>Self-checking testbench</li></ul>',
                requirements_links: [
                    { title: 'Reference Specification', url: 'https://example.com/zdc-spec' },
                ],
                max_points: 150,
                submission_method: 'github_link',
            },
            rubric: [
                { aspect: 'Functional Verification', description: 'Passes all directed and randomized test cases', points: 80 },
                { aspect: 'Architecture & Code Quality', description: 'Modular, lint-clean design with zero unintended latches', points: 70 },
            ],
            targets: [{ target_type: 'course', target_id: courseId }],
        }, null, 2);
    }

    if (endpoint === 'POST /links') {
        return JSON.stringify({
            dry_run: state.playground.dryRun,
            item_type: 'quiz',
            item_id: '00000000-0000-0000-0000-000000000000',
            targets: [{ target_type: 'content', target_id: firstContentId }],
        }, null, 2);
    }

    return '';
}

function renderPlaygroundView() {
    const pg = state.playground;
    const isWrite = pg.endpoint.startsWith('POST ');
    const course = getCourseWithContext(state.form.courseId);
    const endpoints = [
        'GET /manifest',
        'GET /whoami',
        'GET /tracks',
        'GET /courses',
        'GET /courses/:courseId',
        'POST /quizzes',
        'POST /projects',
        'POST /links',
    ];
    const inputCls = 'w-full bg-black border border-white/10 focus:border-b-primary rounded-xl px-3 py-2 text-xs sm:text-sm text-white outline-none transition-colors';

    const manifest = buildAgentApiManifest({
        baseUrl: window.location.origin,
        supabaseUrl: CONFIG.SUPABASE.URL,
    });

    return `
        <div class="space-y-5 max-w-[1440px] mx-auto">
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <!-- Request Builder -->
                <section class="lg:col-span-6 bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div class="pb-3 border-b border-white/10">
                        <h3 class="text-sm font-bold text-white">Live API Request Runner</h3>
                        <p class="text-[11px] text-gray-400 mt-0.5">Verify your API key, inspect real course JSON, or dry-run quiz/project payloads.</p>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label for="ag-pg-endpoint" class="block text-[11px] font-semibold text-gray-300 mb-1.5">Endpoint</label>
                            <select id="ag-pg-endpoint" data-no-custom-select="true" class="${inputCls} font-mono text-xs cursor-pointer">
                                ${endpoints.map((ep) => `<option value="${ep}" ${pg.endpoint === ep ? 'selected' : ''}>${ep}</option>`).join('')}
                            </select>
                        </div>
                        <div>
                            <label for="ag-pg-key" class="block text-[11px] font-semibold text-gray-300 mb-1.5">Agent API Key (Bearer)</label>
                            <input id="ag-pg-key" type="password" autocomplete="off" placeholder="zdc_ag_..." value="${escapeHtml(pg.apiKey)}" class="${inputCls} font-mono text-xs" />
                        </div>
                    </div>

                    ${pg.endpoint === 'GET /courses/:courseId' ? `
                        <div class="text-xs text-gray-400 font-mono">
                            Resolved URL: <span class="text-white">/api/agent/v1/courses/${escapeHtml(course?.course_id || '<courseId>')}</span>
                        </div>
                    ` : ''}

                    ${isWrite ? `
                        <div class="space-y-2">
                            <div class="flex items-center justify-between gap-2">
                                <label for="ag-pg-body" class="text-[11px] font-semibold text-gray-300">JSON Payload</label>
                                <label class="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                                    <input id="ag-pg-dry-run" type="checkbox" ${pg.dryRun ? 'checked' : ''} class="w-4 h-4 rounded" />
                                    <span>Dry Run (Validate only, no DB write)</span>
                                </label>
                            </div>
                            <textarea id="ag-pg-body" rows="14" class="${inputCls} font-mono text-xs custom-scroll resize-y">${escapeHtml(pg.bodyText || getDefaultPlaygroundBody(pg.endpoint))}</textarea>
                        </div>
                    ` : ''}

                    <button type="button" id="ag-pg-run" ${pg.running ? 'disabled' : ''} class="w-full py-2.5 px-4 rounded-xl bg-b-primary hover:bg-white text-black font-bold text-xs sm:text-sm transition-colors cursor-pointer">
                        ${pg.running ? 'Running Request...' : 'Send API Request'}
                    </button>
                </section>

                <!-- Live Response Viewer -->
                <section class="lg:col-span-6 bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div class="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                        <div>
                            <h3 class="text-sm font-bold text-white">HTTP Response</h3>
                            <div id="ag-pg-meta" class="text-[11px] text-gray-400 font-mono tabular-nums mt-0.5">
                                ${pg.lastResponse
                                    ? `HTTP ${pg.lastResponse.status} · ${pg.lastResponse.durationMs} ms · ${escapeHtml(pg.lastResponse.url)}`
                                    : 'No request sent yet'}
                            </div>
                        </div>
                        ${pg.lastResponse ? `
                            <button type="button" id="ag-pg-copy-resp" class="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-200 cursor-pointer">Copy JSON</button>
                        ` : ''}
                    </div>
                    <pre id="ag-pg-output" class="bg-black border border-white/10 rounded-xl p-3.5 text-xs font-mono text-gray-200 overflow-auto max-h-[420px] custom-scroll select-text whitespace-pre-wrap">${escapeHtml(pg.lastResponse ? JSON.stringify(pg.lastResponse.body, null, 2) : '// Click "Send API Request" to inspect the live response.')}</pre>
                </section>
            </div>

            <!-- Concise Endpoint Reference -->
            <section class="bg-b-surface border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
                <div class="pb-3 border-b border-white/10">
                    <h3 class="text-sm font-bold text-white">Endpoint Reference</h3>
                    <p class="text-[11px] text-gray-400 font-mono mt-0.5">Base URL: ${escapeHtml(manifest.base_url)}</p>
                </div>
                <div class="overflow-x-auto custom-scroll">
                    <table class="w-full text-left text-xs min-w-[600px]">
                        <thead class="text-[11px] text-gray-400 border-b border-white/10">
                            <tr>
                                <th class="py-2 pr-3 font-semibold">Method</th>
                                <th class="py-2 px-3 font-semibold">Path</th>
                                <th class="py-2 px-3 font-semibold">Required Scope</th>
                                <th class="py-2 pl-3 font-semibold">Description</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-white/5">
                            ${manifest.endpoints.map((ep) => `
                                <tr>
                                    <td class="py-2 pr-3 font-mono font-bold text-white whitespace-nowrap">${escapeHtml(ep.method)}</td>
                                    <td class="py-2 px-3 font-mono text-gray-200 whitespace-nowrap">${escapeHtml(ep.path)}</td>
                                    <td class="py-2 px-3 font-mono text-gray-400 whitespace-nowrap">${escapeHtml(ep.scope || 'public')}</td>
                                    <td class="py-2 pl-3 text-gray-300">${escapeHtml(ep.summary)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    `;
}

// ============================================================================
// EVENT BINDING & ACTIONS
// ============================================================================
function bindEvents() {
    const root = document.getElementById('agent-automation-root');
    if (!root) return;

    // Subtab switcher
    root.querySelectorAll('[data-ag-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.activeSubtab = btn.getAttribute('data-ag-subtab') || 'studio';
            if (state.activeSubtab === 'playground' && !state.playground.bodyText) {
                state.playground.bodyText = getDefaultPlaygroundBody(state.playground.endpoint);
            }
            renderRoot();
        });
    });

    // Studio bindings
    if (state.activeSubtab === 'studio') {
        const bindSelect = (id, key, onChangeExtra) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('change', (e) => {
                state.form[key] = e.target.value;
                if (onChangeExtra) onChangeExtra(e.target.value);
                renderRoot();
            });
        };

        bindSelect('ag-track', 'trackId', () => {
            state.form.phaseId = 'all';
            const phases = state.form.trackId === 'all'
                ? state.phases
                : state.phases.filter((p) => String(p.track_id) === String(state.form.trackId));
            const pSet = new Set(phases.map((p) => String(p.phase_id)));
            const firstCourse = state.courses.find((c) => state.form.trackId === 'all' || pSet.has(String(c.phase_id)));
            if (firstCourse) state.form.courseId = firstCourse.course_id;
        });

        bindSelect('ag-phase', 'phaseId', () => {
            const firstCourse = state.courses.find((c) => state.form.phaseId === 'all' || String(c.phase_id) === String(state.form.phaseId));
            if (firstCourse) state.form.courseId = firstCourse.course_id;
        });

        bindSelect('ag-course', 'courseId', () => {
            state.form.startIndex = 1;
            state.form.endIndex = '';
        });

        bindSelect('ag-quiz-diff', 'quizDifficulty');
        bindSelect('ag-quiz-link-strategy', 'quizLinkStrategy');
        bindSelect('ag-sub-method', 'submissionMethod');
        bindSelect('ag-proj-placement', 'projectPlacement');
        bindSelect('ag-language', 'language');
        bindSelect('ag-transport', 'transport');

        document.getElementById('ag-btn-switch-rpc')?.addEventListener('click', () => {
            state.form.transport = 'supabase_rpc';
            renderRoot();
        });

        const bindInputLive = (id, key) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('input', (e) => {
                state.form[key] = e.target.value;
                updateStudioOutputs();
            });
        };

        bindInputLive('ag-start-idx', 'startIndex');
        bindInputLive('ag-end-idx', 'endIndex');
        bindInputLive('ag-quiz-count', 'quizCount');
        bindInputLive('ag-q-per-quiz', 'questionsPerQuiz');
        bindInputLive('ag-quiz-xp', 'quizMaxXp');
        bindInputLive('ag-quiz-pass', 'quizPassingScore');
        bindInputLive('ag-quiz-attempts', 'quizAttempts');
        bindInputLive('ag-proj-count', 'projectCount');
        bindInputLive('ag-rubric-count', 'rubricCriteriaCount');
        bindInputLive('ag-proj-xp', 'projectMaxPoints');
        bindInputLive('ag-custom-instructions', 'customInstructions');
        bindInputLive('ag-custom-base-url', 'customBaseUrl');

        const bindCheck = (id, key) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('change', (e) => {
                state.form[key] = e.target.checked;
                renderRoot();
            });
        };
        bindCheck('ag-avoid-dupes', 'avoidDuplicates');
        bindCheck('ag-verify-step', 'verifyStepByStep');
        bindCheck('ag-include-manifest', 'includeVideoManifest');
        bindCheck('ag-inject-key', 'includeKeyInPrompt');

        document.getElementById('ag-session-key-select')?.addEventListener('change', (e) => {
            state.selectedSessionKeyId = e.target.value;
            renderRoot();
        });

        root.querySelectorAll('[data-ag-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.form.taskPreset = btn.getAttribute('data-ag-preset') || 'full_course';
                renderRoot();
            });
        });

        root.querySelector('[data-ag-goto-keys]')?.addEventListener('click', () => {
            state.activeSubtab = 'keys';
            renderRoot();
        });

        document.getElementById('ag-btn-copy-prompt')?.addEventListener('click', () => {
            const text = document.getElementById('ag-prompt-output')?.value || computeCurrentPromptAndPlan().prompt;
            copyText(text, 'Agent Mission Prompt copied!');
        });

        document.getElementById('ag-btn-download-md')?.addEventListener('click', () => {
            const { course, prompt } = computeCurrentPromptAndPlan();
            const slug = (course?.course_id || 'course').replace(/[^a-zA-Z0-9_-]+/g, '_');
            downloadFile(`zdc-agent-mission-${slug}.md`, prompt, 'text/markdown;charset=utf-8');
            toast('Downloaded Agent Mission .md file', 'success');
        });

        document.getElementById('ag-btn-copy-curl')?.addEventListener('click', () => {
            const { curlCmd } = computeCurrentPromptAndPlan();
            copyText(curlCmd, 'Quick curl test command copied!');
        });

        document.getElementById('ag-btn-download-manifest')?.addEventListener('click', () => {
            const manifest = buildAgentApiManifest({
                baseUrl: window.location.origin,
                supabaseUrl: CONFIG.SUPABASE.URL,
            });
            downloadFile('zdc-agent-api-manifest.json', JSON.stringify(manifest, null, 2), 'application/json;charset=utf-8');
            toast('Downloaded Agent API manifest JSON', 'success');
        });
    }

    // Keys bindings
    if (state.activeSubtab === 'keys') {
        document.getElementById('ag-btn-copy-sql')?.addEventListener('click', async () => {
            try {
                const resp = await fetch('../../docs/create_agent_api.sql');
                if (!resp.ok) throw new Error('Could not load SQL file');
                const sql = await resp.text();
                await copyText(sql, 'Setup SQL copied! Paste into Supabase SQL Editor.');
            } catch {
                toast('Open docs/create_agent_api.sql in your repository to copy the SQL migration.', 'warning');
            }
        });

        document.getElementById('ag-btn-recheck-db')?.addEventListener('click', async () => {
            await loadKeysAndHealth(true);
            renderRoot();
            toast(state.dbKeysReady && state.rpcReady ? 'Live Supabase Agent API is active!' : 'SQL migration not detected yet.', state.dbKeysReady && state.rpcReady ? 'success' : 'info');
        });

        document.getElementById('ag-btn-refresh-keys')?.addEventListener('click', async () => {
            await loadKeysAndHealth(true);
            renderRoot();
        });

        document.getElementById('ag-dismiss-secret')?.addEventListener('click', () => {
            state.lastCreatedSecret = null;
            renderRoot();
        });

        document.getElementById('ag-copy-secret')?.addEventListener('click', () => {
            if (state.lastCreatedSecret?.rawKey) {
                copyText(state.lastCreatedSecret.rawKey, 'Secret Agent API key copied!');
            }
        });

        document.getElementById('ag-use-secret-in-studio')?.addEventListener('click', () => {
            if (state.lastCreatedSecret) {
                state.selectedSessionKeyId = state.lastCreatedSecret.id;
                state.form.includeKeyInPrompt = true;
                state.playground.apiKey = state.lastCreatedSecret.rawKey;
                state.activeSubtab = 'studio';
                renderRoot();
                toast('API key selected for Mission Prompt & Playground', 'success');
            }
        });

        document.getElementById('ag-create-key-form')?.addEventListener('submit', handleCreateKeySubmit);

        root.querySelectorAll('[data-ag-revoke-key]').forEach((btn) => {
            btn.addEventListener('click', () => handleRevokeKey(btn.getAttribute('data-ag-revoke-key'), btn.getAttribute('data-ag-key-mode')));
        });

        root.querySelectorAll('[data-ag-delete-key]').forEach((btn) => {
            btn.addEventListener('click', () => handleDeleteKey(btn.getAttribute('data-ag-delete-key'), btn.getAttribute('data-ag-key-mode')));
        });
    }

    // Playground bindings
    if (state.activeSubtab === 'playground') {
        document.getElementById('ag-pg-endpoint')?.addEventListener('change', (e) => {
            state.playground.endpoint = e.target.value;
            state.playground.bodyText = getDefaultPlaygroundBody(state.playground.endpoint);
            renderRoot();
        });

        document.getElementById('ag-pg-key')?.addEventListener('input', (e) => {
            state.playground.apiKey = e.target.value;
        });

        document.getElementById('ag-pg-dry-run')?.addEventListener('change', (e) => {
            state.playground.dryRun = e.target.checked;
            try {
                const parsed = JSON.parse(state.playground.bodyText || getDefaultPlaygroundBody(state.playground.endpoint));
                parsed.dry_run = state.playground.dryRun;
                state.playground.bodyText = JSON.stringify(parsed, null, 2);
            } catch {
                // Keep user's custom JSON untouched
            }
            renderRoot();
        });

        document.getElementById('ag-pg-body')?.addEventListener('input', (e) => {
            state.playground.bodyText = e.target.value;
        });

        document.getElementById('ag-pg-run')?.addEventListener('click', handleRunPlayground);

        document.getElementById('ag-pg-copy-resp')?.addEventListener('click', () => {
            if (state.playground.lastResponse) {
                copyText(JSON.stringify(state.playground.lastResponse.body, null, 2), 'Response JSON copied!');
            }
        });
    }
}

function updateStudioOutputs() {
    const { plan, prompt } = computeCurrentPromptAndPlan();

    const out = document.getElementById('ag-prompt-output');
    if (out) out.value = prompt;

    const statsEl = document.getElementById('ag-prompt-stats');
    if (statsEl) {
        statsEl.textContent = `${prompt.split('\n').length} lines · ${prompt.length.toLocaleString()} chars · ~${Math.ceil(prompt.length / 4).toLocaleString()} tokens`;
    }

    const previewEl = document.getElementById('ag-distribution-preview');
    if (previewEl) {
        previewEl.innerHTML = renderDistributionPreviewInner(plan, state.form);
    }

    const quizPlannedEl = document.getElementById('ag-quiz-planned-count');
    if (quizPlannedEl) quizPlannedEl.textContent = `${plan.quizChunks.length} planned`;

    const projPlannedEl = document.getElementById('ag-proj-planned-count');
    if (projPlannedEl) projPlannedEl.textContent = `${plan.projectChunks.length} planned`;
}

async function handleCreateKeySubmit(e) {
    e.preventDefault();
    const nameInput = document.getElementById('ag-key-name');
    const expirySelect = document.getElementById('ag-key-expiry');
    const courseScopeSelect = document.getElementById('ag-key-course-scope');
    const scopeBoxes = Array.from(document.querySelectorAll('input[name="ag-scope"]:checked'));

    const name = String(nameInput?.value || '').trim();
    if (!name) {
        toast('Please enter a label for this API key', 'warning');
        return;
    }
    const scopes = scopeBoxes.map((b) => b.value);
    if (scopes.length === 0) {
        toast('Select at least one API scope', 'warning');
        return;
    }

    const expVal = expirySelect?.value || '7d';
    let expires_at = null;
    if (expVal !== 'never') {
        const msMap = { '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3, '90d': 90 * 86400e3 };
        expires_at = new Date(Date.now() + (msMap[expVal] || 7 * 86400e3)).toISOString();
    }

    const courseVal = courseScopeSelect?.value || 'all';
    const allowed_course_ids = courseVal !== 'all' ? [courseVal] : null;

    const { rawKey, keyHash, keyPrefix } = await generateSecureKey();
    const profile = typeof window.getAdminProfile === 'function' ? window.getAdminProfile() : null;

    let createdRecord = null;
    let storageMode = 'live';

    if (state.dbKeysReady) {
        const { data, error } = await supabase
            .from('agent_api_keys')
            .insert([{
                name,
                key_prefix: keyPrefix,
                key_hash: keyHash,
                scopes,
                allowed_course_ids,
                expires_at,
                created_by: profile?.id || null,
                created_by_name: profile?.full_name || profile?.email || 'Admin',
            }])
            .select('id, name, key_prefix, scopes, allowed_course_ids, allowed_track_ids, created_by_name, expires_at, revoked_at, last_used_at, request_count, created_at')
            .single();

        if (!error && data) {
            createdRecord = { ...data, storage_mode: 'live' };
        }
    }

    // Register in local Express sandbox store when DB table is not installed yet
    if (!createdRecord) {
        storageMode = 'sandbox';
        const { data: sessData } = await supabase.auth.getSession();
        const accessToken = sessData?.session?.access_token || '';
        const localId = crypto.randomUUID ? crypto.randomUUID() : `sb_${Date.now()}`;

        try {
            const resp = await fetch('/api/agent/v1/sandbox-keys', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
                },
                body: JSON.stringify({
                    id: localId,
                    name,
                    key_prefix: keyPrefix,
                    key_hash: keyHash,
                    scopes,
                    allowed_course_ids,
                    expires_at,
                }),
            });
            if (resp.ok) {
                const body = await resp.json();
                createdRecord = body.key;
            }
        } catch {
            // Ignore network error if running purely static
        }

        if (!createdRecord) {
            createdRecord = {
                id: localId,
                name,
                key_prefix: keyPrefix,
                scopes,
                allowed_course_ids,
                expires_at,
                revoked_at: null,
                request_count: 0,
                created_at: new Date().toISOString(),
                storage_mode: 'sandbox',
            };
        }
    }

    state.sessionSecrets.set(createdRecord.id, rawKey);
    state.selectedSessionKeyId = createdRecord.id;
    state.playground.apiKey = rawKey;
    state.lastCreatedSecret = { id: createdRecord.id, name, rawKey, mode: storageMode };
    state.keys = [createdRecord, ...state.keys.filter((k) => k.id !== createdRecord.id)];

    if (typeof window.logAdminAction === 'function') {
        window.logAdminAction('create_agent_api_key', name, `Scopes: ${scopes.join(', ')} (${storageMode})`);
    }

    toast(`API key "${name}" created (${storageMode === 'live' ? 'Live DB' : 'Sandbox'})`, 'success');
    renderRoot();
}

async function handleRevokeKey(keyId, mode) {
    if (!keyId) return;
    if (mode === 'live' && state.dbKeysReady) {
        const { error } = await supabase
            .from('agent_api_keys')
            .update({ revoked_at: new Date().toISOString() })
            .eq('id', keyId);
        if (error) {
            toast(`Failed to revoke key: ${error.message}`, 'error');
            return;
        }
    } else {
        try {
            const { data: sessData } = await supabase.auth.getSession();
            const accessToken = sessData?.session?.access_token || '';
            await fetch(`/api/agent/v1/sandbox-keys/${encodeURIComponent(keyId)}`, {
                method: 'DELETE',
                headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
            });
        } catch {
            // Local cleanup below still runs
        }
    }

    state.keys = state.keys.map((k) => (k.id === keyId ? { ...k, revoked_at: new Date().toISOString() } : k));
    state.sessionSecrets.delete(keyId);
    if (state.selectedSessionKeyId === keyId) state.selectedSessionKeyId = '';
    toast('API key revoked', 'success');
    renderRoot();
}

async function handleDeleteKey(keyId, mode) {
    if (!keyId) return;
    if (mode === 'live' && state.dbKeysReady) {
        const { error } = await supabase.from('agent_api_keys').delete().eq('id', keyId);
        if (error) {
            toast(`Failed to delete key: ${error.message}`, 'error');
            return;
        }
    } else {
        try {
            const { data: sessData } = await supabase.auth.getSession();
            const accessToken = sessData?.session?.access_token || '';
            await fetch(`/api/agent/v1/sandbox-keys/${encodeURIComponent(keyId)}`, {
                method: 'DELETE',
                headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
            });
        } catch {
            // Local cleanup below still runs
        }
    }

    state.keys = state.keys.filter((k) => k.id !== keyId);
    state.sessionSecrets.delete(keyId);
    if (state.selectedSessionKeyId === keyId) state.selectedSessionKeyId = '';
    toast('API key deleted', 'success');
    renderRoot();
}

async function handleRunPlayground() {
    const pg = state.playground;
    const [method, rawPath] = pg.endpoint.split(' ');
    let resolvedPath = rawPath;
    if (resolvedPath.includes(':courseId')) {
        const cid = state.form.courseId || state.courses[0]?.course_id || '';
        resolvedPath = resolvedPath.replace(':courseId', encodeURIComponent(cid));
    }
    const url = `/api/agent/v1${resolvedPath}`;

    let parsedBody = null;
    if (method === 'POST') {
        try {
            parsedBody = JSON.parse(pg.bodyText || getDefaultPlaygroundBody(pg.endpoint));
        } catch (err) {
            toast(`Invalid JSON payload: ${err.message}`, 'error');
            return;
        }
    }

    pg.running = true;
    renderRoot();

    const started = performance.now();
    try {
        const headers = { 'Content-Type': 'application/json' };
        if (pg.apiKey && pg.apiKey.trim()) {
            headers['Authorization'] = `Bearer ${pg.apiKey.trim()}`;
        }
        const resp = await fetch(url, {
            method,
            headers,
            body: parsedBody ? JSON.stringify(parsedBody) : undefined,
        });
        const text = await resp.text();
        let body = null;
        try {
            body = text ? JSON.parse(text) : {};
        } catch {
            body = { raw: text };
        }
        pg.lastResponse = {
            status: resp.status,
            durationMs: Math.round(performance.now() - started),
            url,
            body,
        };
    } catch (err) {
        pg.lastResponse = {
            status: 0,
            durationMs: Math.round(performance.now() - started),
            url,
            body: { ok: false, error: err?.message || 'Network request failed' },
        };
    } finally {
        pg.running = false;
        renderRoot();
    }
}

// ============================================================================
// PUBLIC INITIALIZER (called by admin-dash.js when tab opens)
// ============================================================================
window.initAgentAutomation = async function initAgentAutomation(options = {}) {
    if (options && options.courseId) {
        state.form.courseId = String(options.courseId);
        state.activeSubtab = 'studio';
    }
    if (!state.initialized) {
        state.initialized = true;
        renderRoot();
    }
    await Promise.all([loadCurriculumContext(), loadKeysAndHealth()]);
    renderRoot();
};

window.openAgentAutomationForCourse = function openAgentAutomationForCourse(courseId = '') {
    const activeCourseFilter = courseId || document.getElementById('filter-course')?.value || '';
    const resolvedCourseId = activeCourseFilter && activeCourseFilter !== 'all' ? activeCourseFilter : '';
    const navBtn = document.querySelector('.nav-btn[data-target="agent-automation"]');
    if (navBtn) {
        navBtn.click();
    }
    if (resolvedCourseId) {
        setTimeout(() => {
            window.initAgentAutomation({ courseId: resolvedCourseId });
        }, 50);
    }
};
