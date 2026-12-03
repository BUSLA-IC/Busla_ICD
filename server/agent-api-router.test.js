const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createAgentApiRouter, sha256Hex } = require('./agent-api-router.js');

async function withTestServer(options, fn) {
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api/agent/v1', createAgentApiRouter(express, options));

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api/agent/v1`;

    try {
        await fn(baseUrl);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

test('GET /manifest returns API catalog without authentication', async () => {
    await withTestServer({ supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'demo_anon' }, async (base) => {
        const res = await fetch(`${base}/manifest`);
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.ok, true);
        assert.equal(body.manifest.version, '1.0.0');
        assert.ok(body.manifest.endpoints.some((e) => e.path === '/quizzes' && e.method === 'POST'));
    });
});

test('Protected endpoints reject missing API keys and enforce scopes & validation', async () => {
    const readOnlyKey = 'zdc_ag_readonlykey_1234567890abcdef';
    const fullKey = 'zdc_ag_fullaccess_1234567890abcdef';

    const mockFetch = async (url) => {
        if (url.includes('/rest/v1/courses?')) {
            return new Response(JSON.stringify([
                { course_id: 'crs_1', title: 'Digital Logic', description: 'Gates & FSM', phase_id: 'ph_1', is_active: true },
            ]), { status: 200 });
        }
        if (url.includes('/rest/v1/phases?')) {
            return new Response(JSON.stringify([{ phase_id: 'ph_1', title: 'Phase 1', track_id: 'trk_1' }]), { status: 200 });
        }
        if (url.includes('/rest/v1/tracks?')) {
            return new Response(JSON.stringify([{ id: 'trk_1', name: 'Digital IC' }]), { status: 200 });
        }
        if (url.includes('/rest/v1/course_materials?')) {
            return new Response(JSON.stringify([
                { content_id: 'cnt_1', course_id: 'crs_1', title: 'Lec 1', order_index: 1, video_id: 'abc123' },
            ]), { status: 200 });
        }
        return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function agent_api_dispatch' }), { status: 404 });
    };

    await withTestServer(
        {
            supabaseUrl: 'https://demo.supabase.co',
            supabaseAnonKey: 'demo_anon',
            fetchImpl: mockFetch,
            initialSandboxKeys: [
                {
                    id: 'key-ro',
                    name: 'Read Only Bot',
                    key_prefix: 'zdc_ag_readonl...',
                    key_hash: sha256Hex(readOnlyKey),
                    scopes: ['courses:read'],
                },
                {
                    id: 'key-rw',
                    name: 'Course Builder Bot',
                    key_prefix: 'zdc_ag_fullacc...',
                    key_hash: sha256Hex(fullKey),
                    scopes: ['courses:read', 'quizzes:write', 'projects:write', 'links:write'],
                },
            ],
        },
        async (base) => {
            // 1. Missing key -> 401
            const unauth = await fetch(`${base}/courses`);
            assert.equal(unauth.status, 401);

            // 2. Valid read-only key can list courses -> 200
            const coursesRes = await fetch(`${base}/courses`, {
                headers: { Authorization: `Bearer ${readOnlyKey}` },
            });
            assert.equal(coursesRes.status, 200);
            const coursesBody = await coursesRes.json();
            assert.equal(coursesBody.data.courses.length, 1);
            assert.equal(coursesBody.data.courses[0].course_id, 'crs_1');

            // 3. Read-only key cannot create quiz -> 403
            const forbiddenRes = await fetch(`${base}/quizzes`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${readOnlyKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    quiz: { title: 'Quiz 1' },
                    questions: [{ question_text: 'Q?', option_a: 'A', option_b: 'B', correct_answer: 'A' }],
                    dry_run: true,
                }),
            });
            assert.equal(forbiddenRes.status, 403);

            // 4. Full key with valid dry_run quiz -> 200 preview
            const quizDryRes = await fetch(`${base}/quizzes`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${fullKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    quiz: { title: 'Quiz 1: Logic Gates', passing_score: 70, max_xp: 100 },
                    questions: [{ question_text: 'AND gate?', option_a: '1&1=1', option_b: '1&0=1', correct_answer: 'A' }],
                    targets: [{ target_type: 'content', target_id: 'cnt_1' }],
                    dry_run: true,
                }),
            });
            assert.equal(quizDryRes.status, 200);
            const quizDryBody = await quizDryRes.json();
            assert.equal(quizDryBody.dry_run, true);
            assert.equal(quizDryBody.preview.questions_count, 1);

            // 5. Project with javascript: XSS URL -> 400
            const xssRes = await fetch(`${base}/projects`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${fullKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    project: {
                        title: 'Bad Project',
                        description: 'Desc',
                        requirements_links: [{ title: 'XSS', url: 'javascript:alert(1)' }],
                    },
                    dry_run: true,
                }),
            });
            assert.equal(xssRes.status, 400);

            // 6. Unauthenticated sandbox-keys creation -> 401
            const sbCreate = await fetch(`${base}/sandbox-keys`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Hacker', key_hash: 'a'.repeat(64) }),
            });
            assert.equal(sbCreate.status, 401);
        }
    );
});

test('ES256 JWKS verification and modern sb_secret_ header handling work securely', async () => {
    const crypto = require('crypto');
    const { isJwtFormat, verifyAsymmetricJwtWithJwks } = require('./agent-api-router.js');

    assert.equal(isJwtFormat('sb_secret_example_not_a_jwt'), false);
    assert.equal(isJwtFormat('sb_publishable_example_not_a_jwt'), false);
    assert.equal(isJwtFormat('eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2ln'), true);

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pubJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-kid-es256', alg: 'ES256' };

    const signEs256 = (payloadObj, kid = 'test-kid-es256') => {
        const headerB64 = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid })).toString('base64url');
        const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
        const sig = crypto.sign('sha256', Buffer.from(`${headerB64}.${payloadB64}`), {
            key: privateKey,
            dsaEncoding: 'ieee-p1363',
        });
        return `${headerB64}.${payloadB64}.${sig.toString('base64url')}`;
    };

    const validJwt = signEs256({
        sub: 'admin-uuid-1',
        iss: 'https://demo.supabase.co/auth/v1',
        exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const expiredJwt = signEs256({
        sub: 'admin-uuid-1',
        iss: 'https://demo.supabase.co/auth/v1',
        exp: Math.floor(Date.now() / 1000) - 60,
    });

    const okRes = verifyAsymmetricJwtWithJwks(validJwt, [pubJwk], 'https://demo.supabase.co/auth/v1');
    assert.equal(okRes.ok, true);
    assert.equal(okRes.payload.sub, 'admin-uuid-1');

    const expRes = verifyAsymmetricJwtWithJwks(expiredJwt, [pubJwk], 'https://demo.supabase.co/auth/v1');
    assert.equal(expRes.ok, false);
    assert.equal(expRes.reason, 'expired');

    const tamperedJwt = `${validJwt.slice(0, -4)}AAAA`;
    const badSigRes = verifyAsymmetricJwtWithJwks(tamperedJwt, [pubJwk], 'https://demo.supabase.co/auth/v1');
    assert.equal(badSigRes.ok, false);

    // End-to-end check: verifyAdminJwt authenticates via JWKS and uses `apikey` (not invalid Bearer JWT) for `sb_secret_...`
    const capturedProfileHeaders = [];
    const mockFetch = async (url, init) => {
        if (url.endsWith('/auth/v1/.well-known/jwks.json')) {
            return new Response(JSON.stringify({ keys: [pubJwk] }), { status: 200 });
        }
        if (url.includes('/rest/v1/profiles?')) {
            capturedProfileHeaders.push(init.headers);
            return new Response(JSON.stringify([{ id: 'admin-uuid-1', full_name: 'Owner', email: 'owner@zdc.dev', role: 'Owner' }]), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
    };

    await withTestServer(
        {
            supabaseUrl: 'https://demo.supabase.co',
            supabaseAnonKey: 'sb_publishable_demo',
            supabaseServiceKey: 'sb_secret_demo_opaque_key',
            fetchImpl: mockFetch,
        },
        async (base) => {
            const createRes = await fetch(`${base}/sandbox-keys`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${validJwt}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: 'JWKS Verified Bot',
                    key_hash: 'b'.repeat(64),
                    key_prefix: 'zdc_ag_test...',
                }),
            });
            assert.equal(createRes.status, 201);
            assert.equal(capturedProfileHeaders.length, 1);
            assert.equal(capturedProfileHeaders[0].apikey, 'sb_secret_demo_opaque_key');
            assert.equal(capturedProfileHeaders[0].Authorization, undefined);
        }
    );
});

test('Vercel serverless handler normalizes rewritten paths and serves /manifest JSON', async () => {
    const vercelApp = require('../api/agent.js');
    assert.equal(vercelApp.normalizeVercelAgentUrl('/api/agent?__agent_path=whoami'), '/whoami');
    assert.equal(vercelApp.normalizeVercelAgentUrl('/api/agent?__agent_path=courses/CRS_1&track_id=trk_1'), '/courses/CRS_1?track_id=trk_1');
    assert.equal(vercelApp.normalizeVercelAgentUrl('/api/agent/v1/manifest'), '/manifest');
    assert.equal(vercelApp.normalizeVercelAgentUrl('/api/agent/v1'), '/');

    const server = http.createServer(vercelApp);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
        const res = await fetch(`http://127.0.0.1:${port}/api/agent?__agent_path=manifest`);
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.ok, true);
        assert.equal(body.manifest.name, 'ZDC Curriculum Automation Agent API');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});


