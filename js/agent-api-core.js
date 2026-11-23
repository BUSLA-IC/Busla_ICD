/**
 * Pure domain logic for the ZDC Agent Automation API & Customizable Mission Prompt Builder.
 * Zero DOM / browser / network dependencies — fully unit-tested with node:test.
 */

import {
    normalizeBoundedInt,
    resolveVideoUrl,
    resolveDocumentUrl,
    parseProjectLinks,
    serializeProjectLinks,
} from './quiz-prompt-core.js';

export const AGENT_API_PREFIX = 'zdc_ag_';

export const AGENT_API_SCOPES = [
    {
        id: 'courses:read',
        label: 'Read Courses & Materials',
        description: 'List tracks, phases, courses, videos, documents, and existing links',
        defaultEnabled: true,
    },
    {
        id: 'quizzes:write',
        label: 'Create & Edit Quizzes',
        description: 'Create quizzes, insert questions, and attach them to lessons/courses',
        defaultEnabled: true,
    },
    {
        id: 'projects:write',
        label: 'Create & Edit Projects',
        description: 'Create hands-on projects with rubrics, links, and target attachments',
        defaultEnabled: true,
    },
    {
        id: 'links:write',
        label: 'Manage Curriculum Links',
        description: 'Attach or detach quizzes, projects, and documents across targets',
        defaultEnabled: true,
    },
    {
        id: 'items:delete',
        label: 'Delete Quizzes & Projects',
        description: 'Allow removing quizzes or projects (enable only when cleanup is needed)',
        defaultEnabled: false,
    },
];

export const TASK_PRESETS = {
    full_course: {
        id: 'full_course',
        label: 'Full Course Package',
        description: 'Create sequential quizzes + milestone/capstone projects across a course',
        includeQuizzes: true,
        includeProjects: true,
    },
    quizzes_only: {
        id: 'quizzes_only',
        label: 'Quizzes Series Only',
        description: 'Split course videos into chunks and publish a full quiz sequence',
        includeQuizzes: true,
        includeProjects: false,
    },
    projects_only: {
        id: 'projects_only',
        label: 'Projects & Rubrics Only',
        description: 'Create practical checkpoint & capstone projects with structured rubrics',
        includeQuizzes: false,
        includeProjects: true,
    },
    custom: {
        id: 'custom',
        label: 'Custom Automation Task',
        description: 'Define your own custom instructions while giving the agent full API specs',
        includeQuizzes: true,
        includeProjects: true,
    },
};

export const QUIZ_LINK_STRATEGIES = {
    checkpoint_video: 'Attach each quiz to the LAST video of its covered range (checkpoint)',
    all_covered_videos: 'Attach each quiz to ALL videos in its covered range',
    course_and_checkpoint: 'Attach each quiz to both the milestone video AND the course level',
    course_only: 'Attach all quizzes directly to the course level',
};

export const PROJECT_PLACEMENT_STRATEGIES = {
    milestones_plus_capstone: 'Place intermediate projects at milestone videos and the final project as a course capstone',
    course_only: 'Attach all projects at the course level',
    milestone_videos: 'Attach each project to the last video of its corresponding course section',
};

export const VALID_TARGET_TYPES = new Set(['track', 'phase', 'course', 'content']);
export const VALID_ITEM_TYPES = new Set(['quiz', 'project', 'document']);
export const VALID_ANSWERS = new Set(['A', 'B', 'C', 'D']);

/**
 * Validates that an API key string matches expected prefix & minimum entropy length.
 */
export function isValidApiKeyFormat(key) {
    if (typeof key !== 'string') return false;
    const trimmed = key.trim();
    return trimmed.startsWith(AGENT_API_PREFIX) && trimmed.length >= 24 && /^[A-Za-z0-9_-]+$/.test(trimmed);
}

/**
 * Extracts a safe non-secret prefix for display in admin tables.
 */
export function extractKeyPrefix(key) {
    const trimmed = String(key ?? '').trim();
    if (trimmed.length <= 14) return trimmed;
    return `${trimmed.slice(0, 14)}...`;
}

/**
 * Checks whether a key's granted scopes include the required scope.
 */
export function hasAgentScope(grantedScopes, requiredScope) {
    if (!requiredScope) return true;
    if (!Array.isArray(grantedScopes)) return false;
    return grantedScopes.includes(requiredScope) || grantedScopes.includes('*');
}

/**
 * Checks whether a key's optional course/track restrictions permit accessing a given course.
 */
export function isCourseAllowedByKey(keyMeta, courseId, trackId = null) {
    if (!keyMeta) return false;
    const allowedCourses = Array.isArray(keyMeta.allowed_course_ids)
        ? keyMeta.allowed_course_ids.map(String).filter(Boolean)
        : [];
    const allowedTracks = Array.isArray(keyMeta.allowed_track_ids)
        ? keyMeta.allowed_track_ids.map(String).filter(Boolean)
        : [];

    if (allowedCourses.length > 0 && courseId && !allowedCourses.includes(String(courseId))) {
        return false;
    }
    if (allowedTracks.length > 0 && trackId && !allowedTracks.includes(String(trackId))) {
        return false;
    }
    return true;
}

/**
 * Strictly validates HTTP/HTTPS URLs to prevent javascript:/data: XSS injection.
 */
export function isSafeHttpUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

/**
 * Normalizes and validates target attachment entries.
 */
export function validateTargets(rawTargets) {
    if (rawTargets === undefined || rawTargets === null) {
        return { valid: true, errors: [], targets: [] };
    }
    if (!Array.isArray(rawTargets)) {
        return { valid: false, errors: ['targets must be an array of { target_type, target_id }'], targets: [] };
    }

    const errors = [];
    const targets = [];
    const seen = new Set();

    rawTargets.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') {
            errors.push(`targets[${idx}] must be an object`);
            return;
        }
        const target_type = String(entry.target_type ?? '').trim().toLowerCase();
        const target_id = String(entry.target_id ?? '').trim();
        if (!VALID_TARGET_TYPES.has(target_type)) {
            errors.push(`targets[${idx}].target_type must be one of track, phase, course, content`);
            return;
        }
        if (!target_id) {
            errors.push(`targets[${idx}].target_id is required`);
            return;
        }
        const dedupKey = `${target_type}:${target_id}`;
        if (!seen.has(dedupKey)) {
            seen.add(dedupKey);
            targets.push({ target_type, target_id });
        }
    });

    return { valid: errors.length === 0, errors, targets };
}

/**
 * Validates and normalizes an incoming Agent API Quiz creation payload.
 */
export function validateQuizPayload(payload) {
    const errors = [];
    if (!payload || typeof payload !== 'object') {
        return { valid: false, errors: ['Request body must be a JSON object'], normalized: null };
    }

    const quizInput = payload.quiz && typeof payload.quiz === 'object' ? payload.quiz : payload;
    const title = String(quizInput.title ?? '').trim();
    const description = String(quizInput.description ?? '').trim();

    if (!title) {
        errors.push('quiz.title is required');
    } else if (title.length > 240) {
        errors.push('quiz.title must be at most 240 characters');
    }

    if (!Array.isArray(payload.questions) || payload.questions.length === 0) {
        errors.push('questions must be a non-empty array');
    } else if (payload.questions.length > 100) {
        errors.push('questions array cannot exceed 100 items per quiz');
    }

    const normalizedQuestions = [];
    if (Array.isArray(payload.questions)) {
        payload.questions.forEach((q, idx) => {
            if (!q || typeof q !== 'object') {
                errors.push(`questions[${idx}] must be an object`);
                return;
            }
            const question_text = String(q.question_text ?? '').trim();
            const option_a = String(q.option_a ?? '').trim();
            const option_b = String(q.option_b ?? '').trim();
            const option_c = String(q.option_c ?? '').trim();
            const option_d = String(q.option_d ?? '').trim();
            const correct_answer = String(q.correct_answer ?? '').trim().toUpperCase();
            const hint = String(q.hint ?? '').trim();

            if (!question_text) errors.push(`questions[${idx}].question_text is required`);
            if (!option_a) errors.push(`questions[${idx}].option_a is required`);
            if (!option_b) errors.push(`questions[${idx}].option_b is required`);
            if (!VALID_ANSWERS.has(correct_answer)) {
                errors.push(`questions[${idx}].correct_answer must be one of A, B, C, D`);
            }
            if (correct_answer === 'C' && !option_c) {
                errors.push(`questions[${idx}].option_c is required when correct_answer is C`);
            }
            if (correct_answer === 'D' && !option_d) {
                errors.push(`questions[${idx}].option_d is required when correct_answer is D`);
            }

            normalizedQuestions.push({
                question_text,
                option_a,
                option_b,
                option_c: option_c || null,
                option_d: option_d || null,
                correct_answer,
                hint: hint || null,
            });
        });
    }

    const targetsCheck = validateTargets(payload.targets);
    if (!targetsCheck.valid) {
        errors.push(...targetsCheck.errors);
    }

    if (errors.length > 0) {
        return { valid: false, errors, normalized: null };
    }

    const passing_score = normalizeBoundedInt(quizInput.passing_score, { min: 0, max: 100, fallback: 50 });
    const max_xp = normalizeBoundedInt(quizInput.max_xp, { min: 0, max: 5000, fallback: 100 });
    const attempts_allowed = normalizeBoundedInt(quizInput.attempts_allowed, { min: 1, max: 50, fallback: 3 });
    const questions_to_show = normalizeBoundedInt(quizInput.questions_to_show, {
        min: 1,
        max: normalizedQuestions.length,
        fallback: normalizedQuestions.length,
    });

    return {
        valid: true,
        errors: [],
        normalized: {
            quiz: {
                title,
                description,
                passing_score,
                max_xp,
                attempts_allowed,
                questions_to_show,
            },
            questions: normalizedQuestions,
            targets: targetsCheck.targets,
            skip_if_exists: Boolean(payload.skip_if_exists),
            dry_run: Boolean(payload.dry_run),
        },
    };
}

/**
 * Validates and normalizes an incoming Agent API Project creation payload.
 */
export function validateProjectPayload(payload) {
    const errors = [];
    if (!payload || typeof payload !== 'object') {
        return { valid: false, errors: ['Request body must be a JSON object'], normalized: null };
    }

    const projInput = payload.project && typeof payload.project === 'object' ? payload.project : payload;
    const title = String(projInput.title ?? '').trim();
    const description = String(projInput.description ?? '').trim();

    if (!title) {
        errors.push('project.title is required');
    } else if (title.length > 240) {
        errors.push('project.title must be at most 240 characters');
    }

    if (!description) {
        errors.push('project.description is required');
    }

    const max_points = normalizeBoundedInt(projInput.max_points, { min: 0, max: 10000, fallback: 100 });
    const submission_method = String(projInput.submission_method ?? 'github_link').trim() || 'github_link';

    // Validate links (blocking javascript: / data: schemes)
    const rawLinks = projInput.requirements_links ?? projInput.requirements_url ?? payload.requirements_links;
    const parsedLinks = parseProjectLinks(rawLinks);
    parsedLinks.forEach((link, idx) => {
        if (!isSafeHttpUrl(link.url)) {
            errors.push(`requirements_links[${idx}].url must be a valid http:// or https:// URL`);
        }
    });

    // Validate rubric
    const rawRubric = payload.rubric ?? projInput.rubric_json ?? [];
    const normalizedRubric = [];
    if (rawRubric !== null && rawRubric !== undefined) {
        if (!Array.isArray(rawRubric)) {
            errors.push('rubric must be an array of { aspect, description, points }');
        } else {
            rawRubric.forEach((item, idx) => {
                if (!item || typeof item !== 'object') {
                    errors.push(`rubric[${idx}] must be an object`);
                    return;
                }
                const aspect = String(item.aspect ?? item.title ?? item.criterion ?? '').trim();
                const itemDesc = String(item.description ?? '').trim();
                const points = Number(item.points);
                if (!aspect) errors.push(`rubric[${idx}].aspect is required`);
                if (!Number.isFinite(points) || points < 0 || points > 10000) {
                    errors.push(`rubric[${idx}].points must be a non-negative number`);
                }
                normalizedRubric.push({
                    aspect,
                    description: itemDesc,
                    points: Math.round(points),
                });
            });
        }
    }

    const targetsCheck = validateTargets(payload.targets);
    if (!targetsCheck.valid) {
        errors.push(...targetsCheck.errors);
    }

    if (errors.length > 0) {
        return { valid: false, errors, normalized: null };
    }

    return {
        valid: true,
        errors: [],
        normalized: {
            project: {
                title,
                description,
                requirements_url: serializeProjectLinks(parsedLinks),
                requirements_links: parsedLinks,
                max_points,
                submission_method,
            },
            rubric: normalizedRubric,
            targets: targetsCheck.targets,
            skip_if_exists: Boolean(payload.skip_if_exists),
            dry_run: Boolean(payload.dry_run),
        },
    };
}

/**
 * Validates an explicit link/unlink payload.
 */
export function validateLinksPayload(payload) {
    const errors = [];
    if (!payload || typeof payload !== 'object') {
        return { valid: false, errors: ['Request body must be a JSON object'], normalized: null };
    }
    const item_type = String(payload.item_type ?? '').trim().toLowerCase();
    const item_id = String(payload.item_id ?? '').trim();

    if (!VALID_ITEM_TYPES.has(item_type)) {
        errors.push('item_type must be one of quiz, project, document');
    }
    if (!item_id) {
        errors.push('item_id is required');
    }
    const targetsCheck = validateTargets(payload.targets);
    if (!targetsCheck.valid) {
        errors.push(...targetsCheck.errors);
    } else if (targetsCheck.targets.length === 0) {
        errors.push('targets must contain at least one target');
    }

    if (errors.length > 0) {
        return { valid: false, errors, normalized: null };
    }
    return {
        valid: true,
        errors: [],
        normalized: {
            item_type,
            item_id,
            targets: targetsCheck.targets,
            dry_run: Boolean(payload.dry_run),
        },
    };
}

/**
 * Splits a course's ordered materials into deterministic sequential chunks
 * for N quizzes and K projects (e.g. 30 videos -> 5 quizzes of 6 videos + 3 milestone/capstone projects).
 */
export function computeCourseDistributionPlan({
    courseId = '',
    materials = [],
    quizCount = 5,
    projectCount = 3,
    startIndex = 1,
    endIndex = null,
    quizLinkStrategy = 'checkpoint_video',
    projectPlacement = 'milestones_plus_capstone',
} = {}) {
    const sorted = [...(Array.isArray(materials) ? materials : [])].sort((a, b) => {
        const oa = Number.isFinite(Number(a?.order_index)) ? Number(a.order_index) : 999999;
        const ob = Number.isFinite(Number(b?.order_index)) ? Number(b.order_index) : 999999;
        if (oa !== ob) return oa - ob;
        return String(a?.content_id || '').localeCompare(String(b?.content_id || ''));
    });

    const totalAvailable = sorted.length;
    const cleanStart = totalAvailable > 0 ? normalizeBoundedInt(startIndex, { min: 1, max: totalAvailable, fallback: 1 }) : 1;
    const cleanEnd = totalAvailable > 0
        ? normalizeBoundedInt(endIndex ?? totalAvailable, { min: cleanStart, max: totalAvailable, fallback: totalAvailable })
        : 0;

    const sliced = totalAvailable > 0 ? sorted.slice(cleanStart - 1, cleanEnd) : [];
    const safeQuizCount = normalizeBoundedInt(quizCount, { min: 0, max: 50, fallback: 0 });
    const safeProjectCount = normalizeBoundedInt(projectCount, { min: 0, max: 20, fallback: 0 });

    const sliceIntoChunks = (items, count) => {
        if (count <= 0) return [];
        if (items.length === 0) {
            return Array.from({ length: count }, (_, idx) => ({
                index: idx + 1,
                fromVideo: null,
                toVideo: null,
                videos: [],
            }));
        }
        const effectiveCount = Math.min(count, items.length);
        const baseSize = Math.floor(items.length / effectiveCount);
        const remainder = items.length % effectiveCount;
        const chunks = [];
        let cursor = 0;

        for (let i = 0; i < effectiveCount; i++) {
            const size = baseSize + (i < remainder ? 1 : 0);
            const group = items.slice(cursor, cursor + size);
            chunks.push({
                index: i + 1,
                fromVideo: cleanStart + cursor,
                toVideo: cleanStart + cursor + group.length - 1,
                videos: group,
            });
            cursor += size;
        }
        return chunks;
    };

    const quizChunks = sliceIntoChunks(sliced, safeQuizCount).map((chunk) => {
        const lastVideo = chunk.videos[chunk.videos.length - 1] || null;
        let targets = [];

        if (quizLinkStrategy === 'course_only' || chunk.videos.length === 0) {
            if (courseId) targets = [{ target_type: 'course', target_id: String(courseId) }];
        } else if (quizLinkStrategy === 'all_covered_videos') {
            targets = chunk.videos.map((v) => ({ target_type: 'content', target_id: String(v.content_id) }));
        } else if (quizLinkStrategy === 'course_and_checkpoint') {
            if (lastVideo?.content_id) targets.push({ target_type: 'content', target_id: String(lastVideo.content_id) });
            if (courseId) targets.push({ target_type: 'course', target_id: String(courseId) });
        } else {
            // checkpoint_video (default)
            if (lastVideo?.content_id) targets = [{ target_type: 'content', target_id: String(lastVideo.content_id) }];
        }

        return {
            ...chunk,
            checkpointVideo: lastVideo,
            targets,
        };
    });

    const projectChunks = sliceIntoChunks(sliced, safeProjectCount).map((chunk, idx, all) => {
        const lastVideo = chunk.videos[chunk.videos.length - 1] || null;
        const isFinal = idx === all.length - 1;
        let targets = [];
        let roleLabel = isFinal ? 'Final Capstone Project' : `Milestone Project ${idx + 1}`;

        if (projectPlacement === 'course_only' || chunk.videos.length === 0) {
            if (courseId) targets = [{ target_type: 'course', target_id: String(courseId) }];
        } else if (projectPlacement === 'milestone_videos') {
            if (lastVideo?.content_id) targets = [{ target_type: 'content', target_id: String(lastVideo.content_id) }];
        } else {
            // milestones_plus_capstone (default)
            if (isFinal) {
                if (courseId) targets.push({ target_type: 'course', target_id: String(courseId) });
                if (lastVideo?.content_id) targets.push({ target_type: 'content', target_id: String(lastVideo.content_id) });
            } else if (lastVideo?.content_id) {
                targets.push({ target_type: 'content', target_id: String(lastVideo.content_id) });
            }
        }

        return {
            ...chunk,
            isFinal,
            roleLabel,
            checkpointVideo: lastVideo,
            targets,
        };
    });

    return {
        totalAvailable,
        slicedCount: sliced.length,
        startIndex: cleanStart,
        endIndex: cleanEnd,
        quizChunks,
        projectChunks,
    };
}

/**
 * Builds the self-describing Agent API manifest (served at GET /api/agent/v1/manifest
 * and downloadable as JSON from the Admin UI).
 */
export function buildAgentApiManifest({ baseUrl = '', supabaseUrl = '' } = {}) {
    const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
    const apiRoot = cleanBase ? `${cleanBase}/api/agent/v1` : '/api/agent/v1';
    const cleanSupa = String(supabaseUrl || '').replace(/\/+$/, '');

    return {
        name: 'ZDC Curriculum Automation Agent API',
        version: '1.0.0',
        description: 'Authenticated REST + Supabase RPC API allowing authorized AI agents to inspect courses, videos, and documents, and create/link quizzes and hands-on projects autonomously.',
        base_url: apiRoot,
        direct_supabase_rpc: cleanSupa ? `${cleanSupa}/rest/v1/rpc/agent_api_dispatch` : null,
        authentication: {
            rest: {
                type: 'http_bearer',
                header: 'Authorization: Bearer <AGENT_API_KEY>',
                alternative_header: 'X-Agent-Api-Key: <AGENT_API_KEY>',
            },
            supabase_rpc: {
                headers: ['apikey: <SUPABASE_PUBLISHABLE_KEY>', 'Content-Type: application/json'],
                body: '{ "p_api_key": "<AGENT_API_KEY>", "p_action": "<action>", "p_payload": {} }',
            },
        },
        scopes: AGENT_API_SCOPES.map((s) => s.id),
        endpoints: [
            { method: 'GET', path: '/manifest', scope: null, summary: 'Read API contract & JSON schemas' },
            { method: 'GET', path: '/whoami', scope: null, summary: 'Verify API key identity, scopes, and course restrictions' },
            { method: 'GET', path: '/tracks', scope: 'courses:read', summary: 'List all tracks accessible to this key' },
            { method: 'GET', path: '/courses', scope: 'courses:read', query: ['track_id', 'phase_id', 'search'], summary: 'List courses with material & document counts' },
            { method: 'GET', path: '/courses/:courseId', scope: 'courses:read', summary: 'Inspect full course: ordered videos with direct URLs, documents, existing quizzes/projects, and links' },
            {
                method: 'POST',
                path: '/quizzes',
                scope: 'quizzes:write',
                summary: 'Atomically create a quiz, insert all questions, and attach it to target lessons/courses',
                body_schema: {
                    quiz: { title: 'string', description: 'string', passing_score: 70, max_xp: 100, attempts_allowed: 3, questions_to_show: 10 },
                    questions: [{ question_text: 'string', option_a: 'string', option_b: 'string', option_c: 'string', option_d: 'string', correct_answer: 'A|B|C|D', hint: 'string' }],
                    targets: [{ target_type: 'content|course|phase|track', target_id: 'string' }],
                    skip_if_exists: true,
                    dry_run: false,
                },
            },
            {
                method: 'POST',
                path: '/projects',
                scope: 'projects:write',
                summary: 'Atomically create a hands-on project with rubric criteria, links, and attach it to target lessons/courses',
                body_schema: {
                    project: { title: 'string', description: 'string (supports clean HTML)', requirements_links: [{ title: 'string', url: 'https://...' }], max_points: 150, submission_method: 'github_link' },
                    rubric: [{ aspect: 'string', description: 'string', points: 40 }],
                    targets: [{ target_type: 'content|course|phase|track', target_id: 'string' }],
                    skip_if_exists: true,
                    dry_run: false,
                },
            },
            { method: 'POST', path: '/links', scope: 'links:write', summary: 'Attach an existing quiz, project, or document to targets' },
            { method: 'DELETE', path: '/links', scope: 'links:write', summary: 'Detach links for an item' },
            { method: 'DELETE', path: '/quizzes/:quizId', scope: 'items:delete', summary: 'Delete a quiz and clean up its links' },
            { method: 'DELETE', path: '/projects/:projectId', scope: 'items:delete', summary: 'Delete a project and clean up its links' },
            { method: 'POST', path: '/batch', scope: 'quizzes:write|projects:write', summary: 'Run multiple create_quiz / create_project operations sequentially' },
        ],
    };
}

/**
 * Generates a ready-to-paste, fully customized Agent Mission Prompt combining:
 * - API connection details (REST API or Direct Supabase RPC)
 * - Target course metadata & ordered video/document context
 * - Exact quiz & project counts, parameters, chunking plan, and target-linking rules
 * - Custom user instructions & safety guardrails
 */
export function buildAgentAutomationPrompt({
    transport = 'rest', // 'rest' | 'supabase_rpc'
    baseUrl = 'http://localhost:3000',
    supabaseUrl = '',
    supabaseAnonKey = '',
    apiKey = '',
    includeKeyInPrompt = false,
    course = null,
    materials = [],
    documents = [],
    taskPreset = 'full_course',
    quizCount = 5,
    questionsPerQuiz = 10,
    quizPassingScore = 70,
    quizMaxXp = 100,
    quizAttempts = 3,
    quizLinkStrategy = 'checkpoint_video',
    quizDifficulty = 'Engineering Practical',
    projectCount = 3,
    rubricCriteriaCount = 4,
    projectMaxPoints = 150,
    submissionMethod = 'github_link',
    projectPlacement = 'milestones_plus_capstone',
    startIndex = 1,
    endIndex = null,
    language = 'English (Technical)',
    customInstructions = '',
    avoidDuplicates = true,
    includeVideoManifest = true,
    verifyStepByStep = true,
} = {}) {
    const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
    const apiRoot = `${cleanBase}/api/agent/v1`;
    const cleanSupa = String(supabaseUrl || '').replace(/\/+$/, '');
    const keyToken = includeKeyInPrompt && apiKey ? apiKey.trim() : '<PASTE_YOUR_AGENT_API_KEY>';

    const presetMeta = TASK_PRESETS[taskPreset] || TASK_PRESETS.full_course;
    const effectiveQuizCount = presetMeta.includeQuizzes
        ? normalizeBoundedInt(quizCount, { min: 0, max: 50, fallback: 5 })
        : 0;
    const effectiveProjectCount = presetMeta.includeProjects
        ? normalizeBoundedInt(projectCount, { min: 0, max: 20, fallback: 3 })
        : 0;

    const cleanQuestions = normalizeBoundedInt(questionsPerQuiz, { min: 1, max: 100, fallback: 10 });
    const cleanPassing = normalizeBoundedInt(quizPassingScore, { min: 0, max: 100, fallback: 70 });
    const cleanQuizXp = normalizeBoundedInt(quizMaxXp, { min: 10, max: 5000, fallback: 100 });
    const cleanAttempts = normalizeBoundedInt(quizAttempts, { min: 1, max: 50, fallback: 3 });
    const cleanRubricCount = normalizeBoundedInt(rubricCriteriaCount, { min: 1, max: 20, fallback: 4 });
    const cleanProjPoints = normalizeBoundedInt(projectMaxPoints, { min: 10, max: 10000, fallback: 150 });

    const courseId = course?.course_id || '<COURSE_ID>';
    const courseTitle = course?.title || '[Select Target Course]';
    const trackLabel = course?.track_name ? `${course.track_name} / ` : '';
    const phaseLabel = course?.phase_title ? `${course.phase_title} / ` : '';

    const plan = computeCourseDistributionPlan({
        courseId,
        materials,
        quizCount: effectiveQuizCount,
        projectCount: effectiveProjectCount,
        startIndex,
        endIndex,
        quizLinkStrategy,
        projectPlacement,
    });

    const authBlock = transport === 'supabase_rpc'
        ? `### API Connection (Direct Supabase RPC Gateway)
- **Endpoint**: \`POST ${cleanSupa}/rest/v1/rpc/agent_api_dispatch\`
- **Required Headers**:
  - \`apikey: ${supabaseAnonKey || '<SUPABASE_PUBLISHABLE_KEY>'}\`
  - \`Content-Type: application/json\`
- **Request Body Envelope**:
  \`\`\`json
  {
    "p_api_key": "${keyToken}",
    "p_action": "<get_course | create_quiz | create_project | attach_links>",
    "p_payload": { ... }
  }
  \`\`\`
- **Step 1 Inspect Call**:
  \`\`\`bash
  curl -s -X POST "${cleanSupa}/rest/v1/rpc/agent_api_dispatch" \\
    -H "apikey: ${supabaseAnonKey || '<SUPABASE_PUBLISHABLE_KEY>'}" \\
    -H "Content-Type: application/json" \\
    -d '{"p_api_key":"${keyToken}","p_action":"get_course","p_payload":{"course_id":"${courseId}"}}'
  \`\`\``
        : `### API Connection (ZDC Platform REST API)
- **Base URL**: \`${apiRoot}\`
- **API Manifest**: \`GET ${apiRoot}/manifest\`
- **Auth Header**: \`Authorization: Bearer ${keyToken}\`
- **Content-Type**: \`application/json\`
- **Key Endpoints**:
  - \`GET  ${apiRoot}/whoami\` — verify API key & scopes
  - \`GET  ${apiRoot}/courses/${courseId}\` — inspect ordered videos, direct URLs, documents & existing quizzes/projects
  - \`POST ${apiRoot}/quizzes\` — create quiz + questions + link targets atomically
  - \`POST ${apiRoot}/projects\` — create project + rubric + links + link targets atomically
  - \`POST ${apiRoot}/links\` — attach/update additional curriculum links`;

    const deliverablesLines = [];
    if (effectiveQuizCount > 0) {
        deliverablesLines.push(`- **Quizzes to Create**: \`${effectiveQuizCount}\` quizzes`);
        deliverablesLines.push(`  - Questions per quiz: exactly \`${cleanQuestions}\` MCQs (\`questions_to_show = ${cleanQuestions}\`, 4 options A–D, helpful \`hint\` on every question)`);
        deliverablesLines.push(`  - Quiz Settings: \`passing_score = ${cleanPassing}\`, \`max_xp = ${cleanQuizXp}\`, \`attempts_allowed = ${cleanAttempts}\``);
        deliverablesLines.push(`  - Difficulty & Style: ${quizDifficulty}`);
        deliverablesLines.push(`  - Linking Rule: ${QUIZ_LINK_STRATEGIES[quizLinkStrategy] || QUIZ_LINK_STRATEGIES.checkpoint_video}`);
    }
    if (effectiveProjectCount > 0) {
        deliverablesLines.push(`- **Hands-On Projects to Create**: \`${effectiveProjectCount}\` projects`);
        deliverablesLines.push(`  - Rubric: exactly \`${cleanRubricCount}\` criteria whose \`points\` sum to exactly \`${cleanProjPoints}\``);
        deliverablesLines.push(`  - Project Settings: \`max_points = ${cleanProjPoints}\`, \`submission_method = "${submissionMethod}"\``);
        deliverablesLines.push(`  - Placement Rule: ${PROJECT_PLACEMENT_STRATEGIES[projectPlacement] || PROJECT_PLACEMENT_STRATEGIES.milestones_plus_capstone}`);
    }
    if (deliverablesLines.length === 0) {
        deliverablesLines.push('- Follow the custom task instructions below using the API endpoints.');
    }

    const planLines = [];
    if (plan.quizChunks.length > 0) {
        planLines.push('#### Planned Quiz Sequence');
        plan.quizChunks.forEach((chunk) => {
            const rangeText = chunk.fromVideo !== null ? `Videos #${chunk.fromVideo}–#${chunk.toVideo} (${chunk.videos.length} items)` : 'Course-wide';
            const targetsJson = JSON.stringify(chunk.targets);
            const sampleTitles = chunk.videos.slice(0, 3).map((v) => v.title).join(', ');
            const more = chunk.videos.length > 3 ? ` (+${chunk.videos.length - 3} more)` : '';
            planLines.push(`${chunk.index}. **Quiz ${chunk.index}** — Cover ${rangeText}${sampleTitles ? ` [${sampleTitles}${more}]` : ''} -> attach \`targets: ${targetsJson}\``);
        });
    }
    if (plan.projectChunks.length > 0) {
        if (planLines.length > 0) planLines.push('');
        planLines.push('#### Planned Project Sequence');
        plan.projectChunks.forEach((chunk) => {
            const rangeText = chunk.fromVideo !== null ? `Videos #${chunk.fromVideo}–#${chunk.toVideo}` : 'Full Course';
            const targetsJson = JSON.stringify(chunk.targets);
            planLines.push(`${chunk.index}. **${chunk.roleLabel}** — Synthesize skills from ${rangeText} -> attach \`targets: ${targetsJson}\``);
        });
    }

    let videoCatalogBlock = '';
    if (includeVideoManifest && plan.slicedCount > 0) {
        const sortedSlice = [...materials]
            .sort((a, b) => (Number(a?.order_index) || 999999) - (Number(b?.order_index) || 999999))
            .slice(plan.startIndex - 1, plan.endIndex);
        const lines = sortedSlice.map((m, i) => {
            const num = plan.startIndex + i;
            const url = resolveVideoUrl(m?.video_id);
            return `${num}. \`${m.content_id}\` — ${m.title}${url ? ` (${url})` : ''}`;
        });
        videoCatalogBlock = `\n### Pre-Loaded Course Materials Snapshot (#${plan.startIndex}–#${plan.endIndex})\n${lines.join('\n')}`;

        if (Array.isArray(documents) && documents.length > 0) {
            const docLines = documents.map((d, idx) => {
                const url = resolveDocumentUrl(d?.source_url, d?.source_type);
                return `${idx + 1}. ${d.title} [${d.document_type || 'Doc'}]${url ? ` (${url})` : ''}`;
            });
            videoCatalogBlock += `\n\n### Attached Course Documents (${documents.length})\n${docLines.join('\n')}`;
        }
    }

    const quizPayloadExample = transport === 'supabase_rpc'
        ? `{
  "p_api_key": "${keyToken}",
  "p_action": "create_quiz",
  "p_payload": {
    "skip_if_exists": ${avoidDuplicates},
    "quiz": {
      "title": "Quiz 1: <Topic Title>",
      "description": "Tests concepts from videos #1-#6",
      "passing_score": ${cleanPassing},
      "max_xp": ${cleanQuizXp},
      "attempts_allowed": ${cleanAttempts},
      "questions_to_show": ${cleanQuestions}
    },
    "questions": [
      {
        "question_text": "Technical question?",
        "option_a": "Option A",
        "option_b": "Option B",
        "option_c": "Option C",
        "option_d": "Option D",
        "correct_answer": "A",
        "hint": "Concise technical explanation"
      }
    ],
    "targets": [{ "target_type": "content", "target_id": "<content_id>" }]
  }
}`
        : `{
  "skip_if_exists": ${avoidDuplicates},
  "quiz": {
    "title": "Quiz 1: <Topic Title>",
    "description": "Tests concepts from videos #1-#6",
    "passing_score": ${cleanPassing},
    "max_xp": ${cleanQuizXp},
    "attempts_allowed": ${cleanAttempts},
    "questions_to_show": ${cleanQuestions}
  },
  "questions": [
    {
      "question_text": "Technical question?",
      "option_a": "Option A",
      "option_b": "Option B",
      "option_c": "Option C",
      "option_d": "Option D",
      "correct_answer": "A",
      "hint": "Concise technical explanation"
    }
  ],
  "targets": [{ "target_type": "content", "target_id": "<content_id>" }]
}`;

    const projectPayloadExample = transport === 'supabase_rpc'
        ? `{
  "p_api_key": "${keyToken}",
  "p_action": "create_project",
  "p_payload": {
    "skip_if_exists": ${avoidDuplicates},
    "project": {
      "title": "Project 1: <Hands-On Engineering Deliverable>",
      "description": "<p>Structured brief...</p><ul><li>Deliverable 1</li></ul>",
      "requirements_links": [{ "title": "Reference Spec", "url": "https://..." }],
      "max_points": ${cleanProjPoints},
      "submission_method": "${submissionMethod}"
    },
    "rubric": [
      { "aspect": "Architecture & Correctness", "description": "Meets functional spec", "points": ${Math.round(cleanProjPoints / cleanRubricCount)} }
    ],
    "targets": [{ "target_type": "content", "target_id": "<content_id>" }]
  }
}`
        : `{
  "skip_if_exists": ${avoidDuplicates},
  "project": {
    "title": "Project 1: <Hands-On Engineering Deliverable>",
    "description": "<p>Structured brief...</p><ul><li>Deliverable 1</li></ul>",
    "requirements_links": [{ "title": "Reference Spec", "url": "https://..." }],
    "max_points": ${cleanProjPoints},
    "submission_method": "${submissionMethod}"
  },
  "rubric": [
    { "aspect": "Architecture & Correctness", "description": "Meets functional spec", "points": ${Math.round(cleanProjPoints / cleanRubricCount)} }
  ],
  "targets": [{ "target_type": "content", "target_id": "<content_id>" }]
}`;

    const guardrails = [
        `1. **Inspect First**: Always fetch the live course structure (${transport === 'supabase_rpc' ? '`p_action: "get_course"`' : `\`GET ${apiRoot}/courses/${courseId}\``}) before creating anything so you have exact \`content_id\`s, video titles/URLs, documents, and existing items.`,
        verifyStepByStep
            ? `2. **Execute Sequentially & Verify**: Create items **one at a time** (Quiz 1 -> check HTTP 201 & \`quiz_id\` -> Quiz 2 -> ... -> Project 1 -> check HTTP 201 & \`project_id\` -> ...). Never skip error checking.`
            : `2. **Execute & Verify**: Create all planned quizzes and projects (sequentially or via \`/batch\`) and confirm every response returns \`ok: true\`.`,
        avoidDuplicates
            ? `3. **Idempotency**: Pass \`"skip_if_exists": true\` and check existing linked quizzes/projects returned by \`get_course\` so you never create duplicate assessments.`
            : `3. **Fresh Creation**: Create all requested items even if similarly titled items already exist.`,
        `4. **Strict Language & Quality**: Write all content in **${language}**. Every quiz question must test genuine understanding from its covered lessons (avoid trivial recall). Every project rubric must sum to exactly \`${cleanProjPoints}\` points.`,
        `5. **Final Report**: When finished, output a concise Markdown summary table listing every created \`quiz_id\` / \`project_id\`, title, question/rubric count, and linked \`target_type:target_id\`.`,
    ];

    const customSection = String(customInstructions ?? '').trim()
        ? `\n### Custom Task Instructions\n${String(customInstructions).trim()}\n`
        : '';

    return `# ZDC Autonomous Curriculum Agent Mission

You are an autonomous curriculum engineering agent operating on the **ZDC Learning Platform** via its official Agent API.

## Target Course
- **Course**: ${trackLabel}${phaseLabel}**${courseTitle}**
- **Course ID**: \`${courseId}\`
- **Scope**: ${plan.slicedCount > 0 ? `Videos #${plan.startIndex} to #${plan.endIndex} (${plan.slicedCount} of ${plan.totalAvailable} total materials)` : `Full course (${plan.totalAvailable} materials)`}
- **Task Preset**: ${presetMeta.label}

${authBlock}

## Deliverables & Requirements
${deliverablesLines.join('\n')}
${customSection}
${planLines.length > 0 ? `## Sequential Execution Plan\n${planLines.join('\n')}\n` : ''}${videoCatalogBlock}

## Exact Payload Contracts

${effectiveQuizCount > 0 ? `### Create Quiz Payload (${transport === 'supabase_rpc' ? 'p_action: "create_quiz"' : 'POST /quizzes'})\n\`\`\`json\n${quizPayloadExample}\n\`\`\`\n` : ''}${effectiveProjectCount > 0 ? `### Create Project Payload (${transport === 'supabase_rpc' ? 'p_action: "create_project"' : 'POST /projects'})\n\`\`\`json\n${projectPayloadExample}\n\`\`\`\n` : ''}
## Execution Protocol
${guardrails.join('\n')}
`;
}

/**
 * Generates a copyable 1-line curl command to verify API connectivity against the selected course.
 */
export function buildQuickCurlTest({
    transport = 'rest',
    baseUrl = 'http://localhost:3000',
    supabaseUrl = '',
    supabaseAnonKey = '',
    apiKey = '',
    courseId = '',
} = {}) {
    const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
    const cleanSupa = String(supabaseUrl || '').replace(/\/+$/, '');
    const token = apiKey && apiKey.trim() ? apiKey.trim() : '<YOUR_AGENT_API_KEY>';
    const targetCourse = courseId && courseId.trim() ? courseId.trim() : '';

    if (transport === 'supabase_rpc') {
        const action = targetCourse ? 'get_course' : 'list_courses';
        const payload = targetCourse ? { course_id: targetCourse } : {};
        return `curl -s -X POST "${cleanSupa}/rest/v1/rpc/agent_api_dispatch" -H "apikey: ${supabaseAnonKey || '<SUPABASE_KEY>'}" -H "Content-Type: application/json" -d '${JSON.stringify({ p_api_key: token, p_action: action, p_payload: payload })}'`;
    }

    const endpoint = targetCourse
        ? `${cleanBase}/api/agent/v1/courses/${encodeURIComponent(targetCourse)}`
        : `${cleanBase}/api/agent/v1/courses`;
    return `curl -s "${endpoint}" -H "Authorization: Bearer ${token}"`;
}
