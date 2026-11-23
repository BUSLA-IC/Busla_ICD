/**
 * ZDC Agent Automation REST API Router (/api/agent/v1)
 *
 * Bridges external AI Agents (Claude, ChatGPT, Cursor, n8n, custom scripts)
 * to the ZDC Supabase curriculum database with cryptographic SHA-256 API key
 * verification, scope & course-level authorization, strict payload validation,
 * dry-run preview mode, and atomic Postgres RPC dispatch.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ADMIN_ROLES = new Set([
    'owner',
    'master admin',
    'admin',
    'content manager',
    'leader supervisor',
]);

const VALID_SCOPES = new Set([
    'courses:read',
    'quizzes:write',
    'projects:write',
    'links:write',
    'items:delete',
]);

const VALID_TARGET_TYPES = new Set(['track', 'phase', 'course', 'content']);
const VALID_ITEM_TYPES = new Set(['quiz', 'project', 'document']);
const VALID_ANSWERS = new Set(['A', 'B', 'C', 'D']);

function isJwtFormat(token) {
    return typeof token === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token.trim());
}

function decodeBase64UrlJson(segment) {
    try {
        const raw = Buffer.from(String(segment || ''), 'base64url').toString('utf8');
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function verifyAsymmetricJwtWithJwks(token, jwksKeys, expectedIssuer) {
    if (!isJwtFormat(token) || !Array.isArray(jwksKeys) || jwksKeys.length === 0) {
        return { ok: false, reason: 'invalid_format_or_empty_jwks' };
    }
    const parts = token.trim().split('.');
    const [headerB64, payloadB64, sigB64] = parts;
    const header = decodeBase64UrlJson(headerB64);
    const payload = decodeBase64UrlJson(payloadB64);
    if (!header || !payload) {
        return { ok: false, reason: 'malformed_jwt' };
    }
    if (header.alg !== 'ES256' && header.alg !== 'RS256') {
        return { ok: false, reason: 'unsupported_alg' };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp <= nowSec) {
        return { ok: false, reason: 'expired' };
    }
    if (expectedIssuer && payload.iss && String(payload.iss).replace(/\/+$/, '') !== String(expectedIssuer).replace(/\/+$/, '')) {
        return { ok: false, reason: 'issuer_mismatch' };
    }

    const matchingJwk = header.kid
        ? jwksKeys.find((k) => k && k.kid === header.kid)
        : (jwksKeys.length === 1 ? jwksKeys[0] : null);
    if (!matchingJwk) {
        return { ok: false, reason: 'kid_not_found' };
    }

    try {
        const pubKey = crypto.createPublicKey({ key: matchingJwk, format: 'jwk' });
        const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
        const sigBuf = Buffer.from(sigB64, 'base64url');
        const verified = header.alg === 'ES256'
            ? crypto.verify('sha256', signingInput, { key: pubKey, dsaEncoding: 'ieee-p1363' }, sigBuf)
            : crypto.verify('sha256', signingInput, pubKey, sigBuf);
        if (!verified) {
            return { ok: false, reason: 'signature_invalid' };
        }
        return { ok: true, payload };
    } catch {
        return { ok: false, reason: 'verification_error' };
    }
}

function loadDefaultSupabasePublicConfig() {
    let url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    let anonKey =
        process.env.SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        '';
    if (url && anonKey) return { url: url.replace(/\/+$/, ''), anonKey };

    try {
        const cfgPath = path.join(__dirname, '..', 'js', 'config.js');
        const raw = fs.readFileSync(cfgPath, 'utf8');
        if (!url) {
            const urlMatch = raw.match(/URL:\s*["']([^"']+)["']/);
            if (urlMatch) url = urlMatch[1];
        }
        if (!anonKey) {
            const keyMatch = raw.match(/ANON_KEY:\s*["']([^"']+)["']/);
            if (keyMatch) anonKey = keyMatch[1];
        }
    } catch {
        // Fallback stays empty if config file is unavailable
    }
    return { url: url.replace(/\/+$/, ''), anonKey };
}

function sha256Hex(value) {
    return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function timingSafeHexEqual(a, b) {
    const bufA = Buffer.from(String(a || ''), 'utf8');
    const bufB = Buffer.from(String(b || ''), 'utf8');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function extractApiKeyFromReq(req) {
    const authHeader = String(req.headers['authorization'] || '').trim();
    if (/^Bearer\s+/i.test(authHeader)) {
        return authHeader.replace(/^Bearer\s+/i, '').trim();
    }
    const alt = String(req.headers['x-agent-api-key'] || '').trim();
    return alt || '';
}

function isSafeHttpUrl(rawUrl) {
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

function resolveVideoUrl(videoIdOrUrl) {
    const raw = String(videoIdOrUrl || '').trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    return `https://www.youtube.com/watch?v=${raw}`;
}

function resolveDocumentUrl(sourceUrl, sourceType = '') {
    const raw = String(sourceUrl || '').trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    if (String(sourceType || '').toLowerCase().includes('drive')) {
        return `https://drive.google.com/file/d/${raw}/view`;
    }
    return raw;
}

function normalizeBoundedInt(val, min, max, fallback) {
    const parsed = parseInt(String(val ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed < min) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

function validateTargets(rawTargets) {
    if (rawTargets === undefined || rawTargets === null) {
        return { valid: true, errors: [], targets: [] };
    }
    if (!Array.isArray(rawTargets)) {
        return { valid: false, errors: ['targets must be an array'], targets: [] };
    }
    const errors = [];
    const targets = [];
    const seen = new Set();

    rawTargets.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') {
            errors.push(`targets[${idx}] must be an object`);
            return;
        }
        const target_type = String(entry.target_type || '').trim().toLowerCase();
        const target_id = String(entry.target_id || '').trim();
        if (!VALID_TARGET_TYPES.has(target_type)) {
            errors.push(`targets[${idx}].target_type must be track, phase, course, or content`);
            return;
        }
        if (!target_id) {
            errors.push(`targets[${idx}].target_id is required`);
            return;
        }
        const k = `${target_type}:${target_id}`;
        if (!seen.has(k)) {
            seen.add(k);
            targets.push({ target_type, target_id });
        }
    });

    return { valid: errors.length === 0, errors, targets };
}

function validateQuizPayload(body) {
    const errors = [];
    if (!body || typeof body !== 'object') {
        return { valid: false, errors: ['Request body must be a JSON object'] };
    }
    const quizInput = body.quiz && typeof body.quiz === 'object' ? body.quiz : body;
    const title = String(quizInput.title || '').trim();
    const description = String(quizInput.description || '').trim();

    if (!title) errors.push('quiz.title is required');
    if (title.length > 240) errors.push('quiz.title must be at most 240 characters');

    if (!Array.isArray(body.questions) || body.questions.length === 0) {
        errors.push('questions must be a non-empty array');
    } else if (body.questions.length > 100) {
        errors.push('questions cannot exceed 100 items');
    }

    const questions = [];
    if (Array.isArray(body.questions)) {
        body.questions.forEach((q, idx) => {
            if (!q || typeof q !== 'object') {
                errors.push(`questions[${idx}] must be an object`);
                return;
            }
            const question_text = String(q.question_text || '').trim();
            const option_a = String(q.option_a || '').trim();
            const option_b = String(q.option_b || '').trim();
            const option_c = String(q.option_c || '').trim();
            const option_d = String(q.option_d || '').trim();
            const correct_answer = String(q.correct_answer || '').trim().toUpperCase();
            const hint = String(q.hint || '').trim();

            if (!question_text) errors.push(`questions[${idx}].question_text is required`);
            if (!option_a) errors.push(`questions[${idx}].option_a is required`);
            if (!option_b) errors.push(`questions[${idx}].option_b is required`);
            if (!VALID_ANSWERS.has(correct_answer)) errors.push(`questions[${idx}].correct_answer must be A, B, C, or D`);
            if (correct_answer === 'C' && !option_c) errors.push(`questions[${idx}].option_c is required for correct_answer C`);
            if (correct_answer === 'D' && !option_d) errors.push(`questions[${idx}].option_d is required for correct_answer D`);

            questions.push({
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

    const targetsRes = validateTargets(body.targets);
    if (!targetsRes.valid) errors.push(...targetsRes.errors);

    if (errors.length > 0) return { valid: false, errors };

    return {
        valid: true,
        errors: [],
        normalized: {
            quiz: {
                title,
                description,
                passing_score: normalizeBoundedInt(quizInput.passing_score, 0, 100, 50),
                max_xp: normalizeBoundedInt(quizInput.max_xp, 0, 5000, 100),
                attempts_allowed: normalizeBoundedInt(quizInput.attempts_allowed, 1, 50, 3),
                questions_to_show: normalizeBoundedInt(quizInput.questions_to_show, 1, questions.length, questions.length),
            },
            questions,
            targets: targetsRes.targets,
            skip_if_exists: Boolean(body.skip_if_exists),
            dry_run: Boolean(body.dry_run),
        },
    };
}

function validateProjectPayload(body) {
    const errors = [];
    if (!body || typeof body !== 'object') {
        return { valid: false, errors: ['Request body must be a JSON object'] };
    }
    const projInput = body.project && typeof body.project === 'object' ? body.project : body;
    const title = String(projInput.title || '').trim();
    const description = String(projInput.description || '').trim();

    if (!title) errors.push('project.title is required');
    if (title.length > 240) errors.push('project.title must be at most 240 characters');
    if (!description) errors.push('project.description is required');

    const rawLinks = projInput.requirements_links ?? projInput.requirements_url ?? body.requirements_links;
    const links = [];
    if (Array.isArray(rawLinks)) {
        rawLinks.forEach((entry, idx) => {
            const url = typeof entry === 'string' ? entry.trim() : String(entry?.url || '').trim();
            const linkTitle = typeof entry === 'object' ? String(entry?.title || '').trim() : '';
            if (!url) return;
            if (!isSafeHttpUrl(url)) {
                errors.push(`requirements_links[${idx}].url must be a valid http:// or https:// URL`);
            } else {
                links.push({ title: linkTitle || `Attached Link ${idx + 1}`, url });
            }
        });
    } else if (typeof rawLinks === 'string' && rawLinks.trim()) {
        const trimmed = rawLinks.trim();
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    parsed.forEach((entry, idx) => {
                        const url = String(entry?.url || '').trim();
                        if (url && !isSafeHttpUrl(url)) {
                            errors.push(`requirements_links[${idx}].url must be a valid http:// or https:// URL`);
                        } else if (url) {
                            links.push({ title: String(entry?.title || `Attached Link ${idx + 1}`), url });
                        }
                    });
                }
            } catch {
                errors.push('requirements_url contains malformed JSON');
            }
        } else if (!isSafeHttpUrl(trimmed)) {
            errors.push('requirements_url must be a valid http:// or https:// URL');
        } else {
            links.push({ title: 'Project Guide & Attachments', url: trimmed });
        }
    }

    const rawRubric = body.rubric ?? projInput.rubric_json ?? [];
    const rubric = [];
    if (rawRubric !== null && rawRubric !== undefined) {
        if (!Array.isArray(rawRubric)) {
            errors.push('rubric must be an array');
        } else {
            rawRubric.forEach((item, idx) => {
                if (!item || typeof item !== 'object') {
                    errors.push(`rubric[${idx}] must be an object`);
                    return;
                }
                const aspect = String(item.aspect || item.title || item.criterion || '').trim();
                const itemDesc = String(item.description || '').trim();
                const points = Number(item.points);
                if (!aspect) errors.push(`rubric[${idx}].aspect is required`);
                if (!Number.isFinite(points) || points < 0 || points > 10000) {
                    errors.push(`rubric[${idx}].points must be a non-negative number`);
                }
                rubric.push({ aspect, description: itemDesc, points: Math.round(points) });
            });
        }
    }

    const targetsRes = validateTargets(body.targets);
    if (!targetsRes.valid) errors.push(...targetsRes.errors);

    if (errors.length > 0) return { valid: false, errors };

    let serializedReqUrl = null;
    if (links.length === 1 && links[0].title === 'Project Guide & Attachments') {
        serializedReqUrl = links[0].url;
    } else if (links.length > 0) {
        serializedReqUrl = JSON.stringify(links);
    }

    return {
        valid: true,
        errors: [],
        normalized: {
            project: {
                title,
                description,
                requirements_url: serializedReqUrl,
                requirements_links: links,
                max_points: normalizeBoundedInt(projInput.max_points, 0, 10000, 100),
                submission_method: String(projInput.submission_method || 'github_link').trim() || 'github_link',
            },
            rubric,
            targets: targetsRes.targets,
            skip_if_exists: Boolean(body.skip_if_exists),
            dry_run: Boolean(body.dry_run),
        },
    };
}

function validateLinksPayload(body) {
    const errors = [];
    if (!body || typeof body !== 'object') {
        return { valid: false, errors: ['Request body must be a JSON object'] };
    }
    const item_type = String(body.item_type || '').trim().toLowerCase();
    const item_id = String(body.item_id || '').trim();
    if (!VALID_ITEM_TYPES.has(item_type)) errors.push('item_type must be quiz, project, or document');
    if (!item_id) errors.push('item_id is required');
    const targetsRes = validateTargets(body.targets);
    if (!targetsRes.valid) errors.push(...targetsRes.errors);
    if (targetsRes.targets.length === 0) errors.push('targets must contain at least one item');
    if (errors.length > 0) return { valid: false, errors };
    return {
        valid: true,
        errors: [],
        normalized: {
            item_type,
            item_id,
            targets: targetsRes.targets,
            dry_run: Boolean(body.dry_run),
        },
    };
}

function buildManifest(req, supabaseUrl) {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
    const baseUrl = `${proto}://${host}`;
    return {
        name: 'ZDC Curriculum Automation Agent API',
        version: '1.0.0',
        base_url: `${baseUrl}/api/agent/v1`,
        direct_supabase_rpc: supabaseUrl ? `${supabaseUrl}/rest/v1/rpc/agent_api_dispatch` : null,
        authentication: {
            header: 'Authorization: Bearer <AGENT_API_KEY>',
            alternative_header: 'X-Agent-Api-Key: <AGENT_API_KEY>',
        },
        scopes: Array.from(VALID_SCOPES),
        endpoints: [
            { method: 'GET', path: '/manifest', scope: null, summary: 'Read API schema & endpoint catalog' },
            { method: 'GET', path: '/health', scope: null, summary: 'Check API and Supabase RPC readiness' },
            { method: 'GET', path: '/whoami', scope: null, summary: 'Verify API key scopes and restrictions' },
            { method: 'GET', path: '/tracks', scope: 'courses:read', summary: 'List accessible tracks' },
            { method: 'GET', path: '/courses', scope: 'courses:read', summary: 'List courses with material counts' },
            { method: 'GET', path: '/courses/:courseId', scope: 'courses:read', summary: 'Inspect course videos, direct URLs, documents, and links' },
            { method: 'POST', path: '/quizzes', scope: 'quizzes:write', summary: 'Create quiz + questions + attach targets (supports dry_run)' },
            { method: 'DELETE', path: '/quizzes/:quizId', scope: 'items:delete', summary: 'Delete quiz and clean links' },
            { method: 'POST', path: '/projects', scope: 'projects:write', summary: 'Create project + rubric + links + attach targets (supports dry_run)' },
            { method: 'DELETE', path: '/projects/:projectId', scope: 'items:delete', summary: 'Delete project and clean links' },
            { method: 'POST', path: '/links', scope: 'links:write', summary: 'Attach quiz/project/document to targets' },
            { method: 'DELETE', path: '/links', scope: 'links:write', summary: 'Detach links' },
            { method: 'POST', path: '/batch', scope: 'quizzes:write|projects:write', summary: 'Execute sequential operations (supports dry_run)' },
        ],
    };
}

function createAgentApiRouter(express, options = {}) {
    const router = express.Router();
    const defaults = loadDefaultSupabasePublicConfig();
    const supabaseUrl = (options.supabaseUrl ?? defaults.url).replace(/\/+$/, '');
    const supabaseAnonKey = options.supabaseAnonKey ?? defaults.anonKey;
    const supabaseServiceKey =
        options.supabaseServiceKey ??
        (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '');
    const fetchImpl = options.fetchImpl || global.fetch;

    // Cached JWKS public keys from `${supabaseUrl}/auth/v1/.well-known/jwks.json`
    const jwksCache = { keys: [], fetchedAt: 0 };
    const JWKS_TTL_MS = 10 * 60 * 1000;

    async function getSupabaseJwks(forceRefresh = false) {
        if (!supabaseUrl) return [];
        const now = Date.now();
        if (!forceRefresh && jwksCache.keys.length > 0 && (now - jwksCache.fetchedAt) < JWKS_TTL_MS) {
            return jwksCache.keys;
        }
        try {
            const resp = await fetchImpl(`${supabaseUrl}/auth/v1/.well-known/jwks.json`, { method: 'GET' });
            if (!resp.ok) return jwksCache.keys;
            const body = await resp.json();
            if (Array.isArray(body?.keys)) {
                jwksCache.keys = body.keys;
                jwksCache.fetchedAt = now;
            }
        } catch {
            // Keep previously cached keys if transient network error occurs
        }
        return jwksCache.keys;
    }

    // In-memory sandbox keys (only populated via verified Supabase Admin JWT or injected in unit tests)
    const sandboxKeys = new Map();
    if (Array.isArray(options.initialSandboxKeys)) {
        for (const k of options.initialSandboxKeys) {
            if (k && k.key_hash) sandboxKeys.set(k.id || k.key_hash, k);
        }
    }

    function findSandboxKey(rawKey) {
        const incomingHash = sha256Hex(rawKey);
        for (const rec of sandboxKeys.values()) {
            if (rec.revoked_at) continue;
            if (rec.expires_at && new Date(rec.expires_at).getTime() <= Date.now()) continue;
            if (timingSafeHexEqual(rec.key_hash, incomingHash)) {
                return rec;
            }
        }
        return null;
    }

    async function supabaseRestFetch(restPath, { method = 'GET', body = null, bearer = null, useServiceKey = false } = {}) {
        if (!supabaseUrl || (!supabaseAnonKey && !supabaseServiceKey)) {
            return { ok: false, status: 503, data: { error: 'Supabase URL/Key not configured on server' } };
        }
        const apiKey = useServiceKey && supabaseServiceKey ? supabaseServiceKey : (supabaseAnonKey || supabaseServiceKey);
        const headers = {
            apikey: apiKey,
            'Content-Type': 'application/json',
        };
        if (bearer) {
            headers['Authorization'] = `Bearer ${bearer}`;
        } else if (useServiceKey && supabaseServiceKey && isJwtFormat(supabaseServiceKey)) {
            // Legacy JWT service_role keys use Authorization Bearer; modern `sb_secret_...` keys authenticate via `apikey` only
            headers['Authorization'] = `Bearer ${supabaseServiceKey}`;
        }
        const resp = await fetchImpl(`${supabaseUrl}${restPath}`, {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined,
        });
        const text = await resp.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = { raw: text };
        }
        return { ok: resp.ok, status: resp.status, data };
    }

    async function callSupabaseRpc(rawApiKey, action, payload = {}) {
        const res = await supabaseRestFetch('/rest/v1/rpc/agent_api_dispatch', {
            method: 'POST',
            useServiceKey: Boolean(supabaseServiceKey),
            body: {
                p_api_key: rawApiKey,
                p_action: action,
                p_payload: payload,
            },
        });
        const errCode = String(res.data?.code || '');
        const errMsg = String(res.data?.message || '').toLowerCase();
        const missingRpc = !res.ok && (
            errCode === 'PGRST202' ||
            errCode === '42883' ||
            errMsg.includes('could not find the function') ||
            errMsg.includes('agent_api_dispatch')
        );
        return { ...res, missingRpc };
    }

    async function verifyAdminJwt(req) {
        const authHeader = String(req.headers['authorization'] || '').trim();
        if (!/^Bearer\s+/i.test(authHeader)) {
            return { ok: false, status: 401, error: 'Admin Supabase Bearer token required' };
        }
        const token = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (!token) return { ok: false, status: 401, error: 'Empty Bearer token' };

        let userId = null;

        // 1. Fast cryptographic verification for Supabase asymmetric ES256/RS256 JWTs via JWKS
        if (isJwtFormat(token)) {
            const header = decodeBase64UrlJson(token.split('.')[0]);
            if (header && (header.alg === 'ES256' || header.alg === 'RS256')) {
                let keys = await getSupabaseJwks(false);
                let check = verifyAsymmetricJwtWithJwks(token, keys, `${supabaseUrl}/auth/v1`);
                if (!check.ok && check.reason === 'kid_not_found') {
                    keys = await getSupabaseJwks(true);
                    check = verifyAsymmetricJwtWithJwks(token, keys, `${supabaseUrl}/auth/v1`);
                }
                if (check.ok && check.payload?.sub) {
                    userId = String(check.payload.sub);
                } else if (check.reason === 'expired' || check.reason === 'signature_invalid' || check.reason === 'issuer_mismatch') {
                    return { ok: false, status: 401, error: 'Invalid or expired Supabase session' };
                }
            }
        }

        // 2. Fallback to Supabase Auth /auth/v1/user (covers legacy HS256 or uncached JWKS)
        if (!userId) {
            const userRes = await supabaseRestFetch('/auth/v1/user', { method: 'GET', bearer: token });
            if (!userRes.ok || !userRes.data?.id) {
                return { ok: false, status: 401, error: 'Invalid or expired Supabase session' };
            }
            userId = String(userRes.data.id);
        }

        const profRes = await supabaseRestFetch(
            `/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=id,full_name,email,role`,
            supabaseServiceKey
                ? { method: 'GET', useServiceKey: true }
                : { method: 'GET', bearer: token }
        );
        const profile = Array.isArray(profRes.data) ? profRes.data[0] : null;
        const role = String(profile?.role || '').toLowerCase().trim();
        if (!profile || !ADMIN_ROLES.has(role)) {
            return { ok: false, status: 403, error: 'Admin privileges required' };
        }
        return { ok: true, profile };
    }

    async function executePublicReadFallback(sandboxKey, action, payload = {}) {
        const allowedCourses = Array.isArray(sandboxKey.allowed_course_ids) ? sandboxKey.allowed_course_ids : [];
        const allowedTracks = Array.isArray(sandboxKey.allowed_track_ids) ? sandboxKey.allowed_track_ids : [];

        if (action === 'whoami') {
            return {
                ok: true,
                status: 200,
                mode: 'sandbox',
                data: {
                    id: sandboxKey.id,
                    name: sandboxKey.name,
                    key_prefix: sandboxKey.key_prefix,
                    scopes: sandboxKey.scopes,
                    allowed_course_ids: sandboxKey.allowed_course_ids || null,
                    allowed_track_ids: sandboxKey.allowed_track_ids || null,
                    request_count: sandboxKey.request_count,
                },
            };
        }

        if (action === 'list_tracks') {
            const tr = await supabaseRestFetch('/rest/v1/tracks?select=id,name,description,is_active&order=created_at.asc');
            if (!tr.ok) return { ok: false, status: tr.status, error: 'Failed to load tracks from Supabase' };
            const tracks = (tr.data || []).filter((t) => allowedTracks.length === 0 || allowedTracks.includes(String(t.id)));
            return { ok: true, status: 200, mode: 'sandbox', data: { tracks } };
        }

        if (action === 'list_courses') {
            const [coursesRes, phasesRes, tracksRes, matsRes] = await Promise.all([
                supabaseRestFetch('/rest/v1/courses?select=course_id,title,description,phase_id,is_active&order=created_at.asc'),
                supabaseRestFetch('/rest/v1/phases?select=phase_id,title,track_id'),
                supabaseRestFetch('/rest/v1/tracks?select=id,name'),
                supabaseRestFetch('/rest/v1/course_materials?select=content_id,course_id'),
            ]);
            if (!coursesRes.ok) return { ok: false, status: coursesRes.status, error: 'Failed to load courses from Supabase' };
            const phaseMap = new Map((phasesRes.data || []).map((p) => [p.phase_id, p]));
            const trackMap = new Map((tracksRes.data || []).map((t) => [t.id, t]));
            const matCounts = new Map();
            for (const m of matsRes.data || []) {
                matCounts.set(m.course_id, (matCounts.get(m.course_id) || 0) + 1);
            }
            const search = String(payload.search || '').trim().toLowerCase();
            const courses = (coursesRes.data || [])
                .map((c) => {
                    const p = phaseMap.get(c.phase_id);
                    const t = p ? trackMap.get(p.track_id) : null;
                    return {
                        course_id: c.course_id,
                        title: c.title,
                        description: c.description,
                        phase_id: c.phase_id,
                        phase_title: p?.title || null,
                        track_id: p?.track_id || null,
                        track_name: t?.name || null,
                        is_active: c.is_active,
                        materials_count: matCounts.get(c.course_id) || 0,
                    };
                })
                .filter((c) => {
                    if (payload.phase_id && c.phase_id !== payload.phase_id) return false;
                    if (payload.track_id && String(c.track_id) !== String(payload.track_id)) return false;
                    if (search && !String(c.title || '').toLowerCase().includes(search)) return false;
                    if (allowedCourses.length > 0 && !allowedCourses.includes(String(c.course_id))) return false;
                    if (allowedTracks.length > 0 && !allowedTracks.includes(String(c.track_id))) return false;
                    return true;
                });
            return { ok: true, status: 200, mode: 'sandbox', data: { courses } };
        }

        if (action === 'get_course') {
            const cid = String(payload.course_id || '').trim();
            if (!cid) return { ok: false, status: 400, error: 'course_id is required' };
            if (allowedCourses.length > 0 && !allowedCourses.includes(cid)) {
                return { ok: false, status: 403, error: 'API key is not authorized for this course_id' };
            }
            const [cRes, mRes, dRes] = await Promise.all([
                supabaseRestFetch(`/rest/v1/courses?course_id=eq.${encodeURIComponent(cid)}&select=*`),
                supabaseRestFetch(`/rest/v1/course_materials?course_id=eq.${encodeURIComponent(cid)}&select=*&order=order_index.asc`),
                supabaseRestFetch(`/rest/v1/curriculum_documents?course_id=eq.${encodeURIComponent(cid)}&select=*&order=order_index.asc`),
            ]);
            const course = Array.isArray(cRes.data) ? cRes.data[0] : null;
            if (!course) return { ok: false, status: 404, error: `Course not found: ${cid}` };

            const materials = (mRes.data || []).map((m) => ({
                content_id: m.content_id,
                order_index: m.order_index,
                title: m.title,
                type: m.type,
                video_id: m.video_id,
                direct_url: resolveVideoUrl(m.video_id),
                duration: m.duration,
                ref_quiz_id: m.ref_quiz_id,
                ref_project_id: m.ref_project_id,
            }));
            const documents = (dRes.ok && Array.isArray(dRes.data) ? dRes.data : []).map((d) => ({
                id: d.id,
                title: d.title,
                document_type: d.document_type,
                source_type: d.source_type,
                source_url: d.source_url,
                direct_url: resolveDocumentUrl(d.source_url, d.source_type),
                lesson_id: d.lesson_id,
                course_id: d.course_id,
            }));
            return {
                ok: true,
                status: 200,
                mode: 'sandbox',
                data: { course, materials, documents, links: [] },
            };
        }

        return { ok: false, status: 400, error: `Unsupported read action: ${action}` };
    }

    async function dispatchAgentRequest(req, res, { action, requiredScope, payload = {}, dryRunPreview = null }) {
        const rawKey = extractApiKeyFromReq(req);
        if (!rawKey) {
            return res.status(401).json({
                ok: false,
                error: 'Missing Agent API key. Provide header "Authorization: Bearer zdc_ag_..." or "X-Agent-Api-Key".',
            });
        }

        // Check sandbox key first if dry_run or local dev testing
        const sbKey = findSandboxKey(rawKey);
        if (sbKey) {
            if (requiredScope && !sbKey.scopes.includes(requiredScope) && !sbKey.scopes.includes('*')) {
                return res.status(403).json({
                    ok: false,
                    error: `API key lacks required scope: ${requiredScope}`,
                });
            }
            sbKey.request_count = (sbKey.request_count || 0) + 1;
            sbKey.last_used_at = new Date().toISOString();

            if (dryRunPreview) {
                return res.status(200).json({
                    ok: true,
                    dry_run: true,
                    mode: 'sandbox',
                    actor: `agent:${sbKey.name}`,
                    preview: dryRunPreview,
                });
            }

            if (['whoami', 'list_tracks', 'list_courses', 'get_course'].includes(action)) {
                const readRes = await executePublicReadFallback(sbKey, action, payload);
                return res.status(readRes.status || 200).json(readRes);
            }

            // Write attempt using a sandbox key -> attempt live RPC first, otherwise report SQL setup required
            const rpcRes = await callSupabaseRpc(rawKey, action, payload);
            if (rpcRes.missingRpc) {
                return res.status(503).json({
                    ok: false,
                    code: 'AGENT_API_MIGRATION_REQUIRED',
                    error: 'Live database writes require running docs/create_agent_api.sql once in your Supabase SQL Editor (pass "dry_run": true to preview without writing).',
                });
            }
            if (rpcRes.ok && rpcRes.data && typeof rpcRes.data === 'object') {
                return res.status(rpcRes.data.status || 200).json(rpcRes.data);
            }
            return res.status(rpcRes.status || 502).json({
                ok: false,
                error: rpcRes.data?.error || rpcRes.data?.message || 'Supabase RPC write failed',
            });
        }

        // Standard Live Path: Dispatch via Supabase SECURITY DEFINER RPC
        if (dryRunPreview) {
            const whoRes = await callSupabaseRpc(rawKey, 'whoami', {});
            if (whoRes.missingRpc) {
                return res.status(503).json({
                    ok: false,
                    code: 'AGENT_API_MIGRATION_REQUIRED',
                    error: 'Agent API SQL migration (docs/create_agent_api.sql) has not been applied to Supabase yet.',
                });
            }
            if (!whoRes.ok || !whoRes.data?.ok) {
                return res.status(whoRes.data?.status || 401).json({
                    ok: false,
                    error: whoRes.data?.error || 'Invalid Agent API key',
                });
            }
            const granted = whoRes.data?.data?.scopes || [];
            if (requiredScope && !granted.includes(requiredScope) && !granted.includes('*')) {
                return res.status(403).json({
                    ok: false,
                    error: `API key lacks required scope: ${requiredScope}`,
                });
            }
            return res.status(200).json({
                ok: true,
                dry_run: true,
                mode: 'live',
                actor: `agent:${whoRes.data?.data?.name || 'unknown'}`,
                preview: dryRunPreview,
            });
        }

        const rpcRes = await callSupabaseRpc(rawKey, action, payload);
        if (rpcRes.missingRpc) {
            return res.status(503).json({
                ok: false,
                code: 'AGENT_API_MIGRATION_REQUIRED',
                error: 'Agent API SQL migration (docs/create_agent_api.sql) has not been applied to Supabase yet.',
            });
        }
        if (rpcRes.ok && rpcRes.data && typeof rpcRes.data === 'object') {
            return res.status(rpcRes.data.status || 200).json(rpcRes.data);
        }
        return res.status(rpcRes.status || 502).json({
            ok: false,
            error: rpcRes.data?.error || rpcRes.data?.message || 'Upstream Supabase RPC error',
        });
    }

    // ------------------------------------------------------------------------
    // Public Discovery & Readiness Endpoints
    // ------------------------------------------------------------------------
    router.get('/manifest', (req, res) => {
        res.json({ ok: true, manifest: buildManifest(req, supabaseUrl) });
    });

    router.get('/health', async (_req, res) => {
        try {
            const probe = await callSupabaseRpc('probe_invalid_short', 'whoami', {});
            res.json({
                ok: true,
                rest_api_ready: true,
                supabase_rpc_ready: !probe.missingRpc,
                secret_key_configured: Boolean(supabaseServiceKey),
                jwks_verification: true,
                sandbox_keys_count: sandboxKeys.size,
            });
        } catch (err) {
            res.json({
                ok: true,
                rest_api_ready: true,
                supabase_rpc_ready: false,
                secret_key_configured: Boolean(supabaseServiceKey),
                jwks_verification: true,
                sandbox_keys_count: sandboxKeys.size,
            });
        }
    });

    // ------------------------------------------------------------------------
    // Authenticated Agent Operational Endpoints
    // ------------------------------------------------------------------------
    router.get('/whoami', (req, res) => {
        return dispatchAgentRequest(req, res, { action: 'whoami', requiredScope: null });
    });

    router.get('/tracks', (req, res) => {
        return dispatchAgentRequest(req, res, { action: 'list_tracks', requiredScope: 'courses:read' });
    });

    router.get('/courses', (req, res) => {
        const payload = {};
        if (req.query.track_id) payload.track_id = String(req.query.track_id);
        if (req.query.phase_id) payload.phase_id = String(req.query.phase_id);
        if (req.query.search) payload.search = String(req.query.search);
        return dispatchAgentRequest(req, res, { action: 'list_courses', requiredScope: 'courses:read', payload });
    });

    router.get('/courses/:courseId', (req, res) => {
        return dispatchAgentRequest(req, res, {
            action: 'get_course',
            requiredScope: 'courses:read',
            payload: { course_id: String(req.params.courseId || '') },
        });
    });

    router.post('/quizzes', (req, res) => {
        const check = validateQuizPayload(req.body);
        if (!check.valid) {
            return res.status(400).json({ ok: false, error: 'Validation failed', details: check.errors });
        }
        return dispatchAgentRequest(req, res, {
            action: 'create_quiz',
            requiredScope: 'quizzes:write',
            payload: check.normalized,
            dryRunPreview: check.normalized.dry_run
                ? {
                    action: 'create_quiz',
                    quiz: check.normalized.quiz,
                    questions_count: check.normalized.questions.length,
                    targets: check.normalized.targets,
                }
                : null,
        });
    });

    router.delete('/quizzes/:quizId', (req, res) => {
        const quizId = String(req.params.quizId || '').trim();
        if (!quizId) return res.status(400).json({ ok: false, error: 'quizId is required' });
        return dispatchAgentRequest(req, res, {
            action: 'delete_quiz',
            requiredScope: 'items:delete',
            payload: { quiz_id: quizId },
        });
    });

    router.post('/projects', (req, res) => {
        const check = validateProjectPayload(req.body);
        if (!check.valid) {
            return res.status(400).json({ ok: false, error: 'Validation failed', details: check.errors });
        }
        return dispatchAgentRequest(req, res, {
            action: 'create_project',
            requiredScope: 'projects:write',
            payload: check.normalized,
            dryRunPreview: check.normalized.dry_run
                ? {
                    action: 'create_project',
                    project: check.normalized.project,
                    rubric_count: check.normalized.rubric.length,
                    rubric_total_points: check.normalized.rubric.reduce((s, r) => s + r.points, 0),
                    targets: check.normalized.targets,
                }
                : null,
        });
    });

    router.delete('/projects/:projectId', (req, res) => {
        const projectId = String(req.params.projectId || '').trim();
        if (!projectId) return res.status(400).json({ ok: false, error: 'projectId is required' });
        return dispatchAgentRequest(req, res, {
            action: 'delete_project',
            requiredScope: 'items:delete',
            payload: { project_id: projectId },
        });
    });

    router.post('/links', (req, res) => {
        const check = validateLinksPayload(req.body);
        if (!check.valid) {
            return res.status(400).json({ ok: false, error: 'Validation failed', details: check.errors });
        }
        return dispatchAgentRequest(req, res, {
            action: 'attach_links',
            requiredScope: 'links:write',
            payload: check.normalized,
            dryRunPreview: check.normalized.dry_run ? { action: 'attach_links', ...check.normalized } : null,
        });
    });

    router.delete('/links', (req, res) => {
        const item_type = String(req.body?.item_type || '').trim().toLowerCase();
        const item_id = String(req.body?.item_id || '').trim();
        if (!VALID_ITEM_TYPES.has(item_type) || !item_id) {
            return res.status(400).json({ ok: false, error: 'Valid item_type and item_id are required' });
        }
        return dispatchAgentRequest(req, res, {
            action: 'detach_links',
            requiredScope: 'links:write',
            payload: {
                item_type,
                item_id,
                target_type: req.body?.target_type ? String(req.body.target_type).trim().toLowerCase() : null,
                target_id: req.body?.target_id ? String(req.body.target_id).trim() : null,
            },
        });
    });

    router.post('/batch', (req, res) => {
        const ops = req.body?.operations;
        if (!Array.isArray(ops) || ops.length === 0 || ops.length > 25) {
            return res.status(400).json({ ok: false, error: 'operations must be an array of 1 to 25 items' });
        }

        const validatedOps = [];
        const allErrors = [];
        let needsQuizScope = false;
        let needsProjectScope = false;

        ops.forEach((op, idx) => {
            const act = String(op?.action || '').trim().toLowerCase();
            if (act === 'create_quiz') {
                needsQuizScope = true;
                const check = validateQuizPayload(op.payload);
                if (!check.valid) allErrors.push(`operations[${idx}]: ${check.errors.join('; ')}`);
                else validatedOps.push({ action: act, payload: check.normalized });
            } else if (act === 'create_project') {
                needsProjectScope = true;
                const check = validateProjectPayload(op.payload);
                if (!check.valid) allErrors.push(`operations[${idx}]: ${check.errors.join('; ')}`);
                else validatedOps.push({ action: act, payload: check.normalized });
            } else {
                allErrors.push(`operations[${idx}]: unsupported batch action "${act}"`);
            }
        });

        if (allErrors.length > 0) {
            return res.status(400).json({ ok: false, error: 'Batch validation failed', details: allErrors });
        }

        const requiredScope = needsQuizScope ? 'quizzes:write' : (needsProjectScope ? 'projects:write' : null);
        return dispatchAgentRequest(req, res, {
            action: 'batch',
            requiredScope,
            payload: { operations: validatedOps },
            dryRunPreview: req.body?.dry_run
                ? {
                    action: 'batch',
                    operations_count: validatedOps.length,
                    operations: validatedOps.map((o) => ({
                        action: o.action,
                        title: o.payload.quiz?.title || o.payload.project?.title,
                        targets: o.payload.targets,
                    })),
                }
                : null,
        });
    });

    // ------------------------------------------------------------------------
    // Admin-Authenticated Sandbox Key Registration (for instant pre-migration testing)
    // ------------------------------------------------------------------------
    router.post('/sandbox-keys', async (req, res) => {
        const auth = await verifyAdminJwt(req);
        if (!auth.ok) {
            return res.status(auth.status).json({ ok: false, error: auth.error });
        }
        const name = String(req.body?.name || '').trim();
        const keyHash = String(req.body?.key_hash || '').trim();
        const keyPrefix = String(req.body?.key_prefix || '').trim();
        const scopes = Array.isArray(req.body?.scopes)
            ? req.body.scopes.filter((s) => VALID_SCOPES.has(s))
            : ['courses:read', 'quizzes:write', 'projects:write', 'links:write'];

        if (!name || !/^[a-f0-9]{64}$/i.test(keyHash)) {
            return res.status(400).json({ ok: false, error: 'Valid name and SHA-256 key_hash are required' });
        }

        const id = req.body?.id || crypto.randomUUID();
        const record = {
            id,
            name,
            key_prefix: keyPrefix || 'zdc_ag_...',
            key_hash: keyHash.toLowerCase(),
            scopes,
            allowed_course_ids: Array.isArray(req.body?.allowed_course_ids) && req.body.allowed_course_ids.length > 0
                ? req.body.allowed_course_ids.map(String)
                : null,
            allowed_track_ids: Array.isArray(req.body?.allowed_track_ids) && req.body.allowed_track_ids.length > 0
                ? req.body.allowed_track_ids.map(String)
                : null,
            expires_at: req.body?.expires_at || null,
            revoked_at: null,
            last_used_at: null,
            request_count: 0,
            created_by: auth.profile.id,
            created_by_name: auth.profile.full_name || auth.profile.email,
            created_at: new Date().toISOString(),
            storage_mode: 'sandbox',
        };
        sandboxKeys.set(id, record);
        const { key_hash: _omit, ...safeRecord } = record;
        return res.status(201).json({ ok: true, key: safeRecord });
    });

    router.delete('/sandbox-keys/:id', async (req, res) => {
        const auth = await verifyAdminJwt(req);
        if (!auth.ok) {
            return res.status(auth.status).json({ ok: false, error: auth.error });
        }
        const id = String(req.params.id || '');
        if (sandboxKeys.has(id)) {
            sandboxKeys.delete(id);
        }
        return res.json({ ok: true, deleted: true });
    });

    return router;
}

module.exports = {
    createAgentApiRouter,
    sha256Hex,
    isJwtFormat,
    verifyAsymmetricJwtWithJwks,
    validateQuizPayload,
    validateProjectPayload,
    validateLinksPayload,
};
