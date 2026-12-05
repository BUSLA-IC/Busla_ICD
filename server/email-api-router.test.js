const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
    createEmailApiRouter,
    buildMimeEmailMessage,
    DEFAULT_BREVO_SENDER_EMAIL,
    DEFAULT_BREVO_SMTP_HOST,
    DEFAULT_BREVO_SMTP_USER
} = require('./email-api-router');

test('createEmailApiRouter supports both Brevo SMTP Password (xsmtpsib-...) via smtp-relay.brevo.com:587 and Brevo API Key (xkeysib-...)', async () => {
    const fetchCalls = [];
    const smtpCalls = [];

    const mockFetch = async (url, init) => {
        fetchCalls.push({ url, init });
        return {
            ok: true,
            status: 201,
            text: async () => JSON.stringify({ messageId: '<20261205@smtp-relay.mailin.fr>' })
        };
    };

    const mockSmtpSender = async (opts) => {
        smtpCalls.push(opts);
        return {
            ok: true,
            provider: 'brevo-smtp',
            messageId: '<smtp-msg-id@zdc-platform>',
            to: opts.toEmail
        };
    };

    const app = express();
    app.use(express.json());
    app.use(
        '/api/email',
        createEmailApiRouter(express, {
            fetchImpl: mockFetch,
            smtpSenderImpl: mockSmtpSender
        })
    );

    const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api/email`;

    try {
        // 1. Status endpoint returns pre-filled Supabase Custom SMTP defaults
        const statusRes = await fetch(`${base}/status`).then((r) => r.json());
        assert.equal(statusRes.ok, true);
        assert.equal(statusRes.defaultSenderEmail, DEFAULT_BREVO_SENDER_EMAIL);
        assert.equal(statusRes.defaultSmtpHost, DEFAULT_BREVO_SMTP_HOST);
        assert.equal(statusRes.defaultSmtpUser, DEFAULT_BREVO_SMTP_USER);

        // 2. Reject missing key
        const noKeyRes = await fetch(`${base}/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                toEmail: 'ahm3d.m.attia@gmail.com',
                subject: 'Test',
                htmlContent: '<p>Hello</p>'
            })
        });
        assert.equal(noKeyRes.status, 400);
        const noKeyJson = await noKeyRes.json();
        assert.equal(noKeyJson.code, 'MISSING_BREVO_KEY');

        // 3. Brevo SMTP Password (xsmtpsib-...) routes through SMTP Relay (smtp-relay.brevo.com:587 / a53dd2001@smtp-brevo.com)
        const smtpRes = await fetch(`${base}/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                brevoApiKey: 'xsmtpsib-test-smtp-password',
                toEmail: 'ahm3d.m.attia@gmail.com',
                toName: 'Ahmed Mohamed Attia',
                subject: 'Registration Confirmed: Digital IC Design Orientation',
                htmlContent: '<h1>Hello Ahmed Mohamed Attia</h1>',
                textContent: 'Hello Ahmed Mohamed Attia'
            })
        });
        assert.equal(smtpRes.status, 200);
        const smtpJson = await smtpRes.json();
        assert.equal(smtpJson.ok, true);
        assert.equal(smtpJson.provider, 'brevo-smtp');
        assert.equal(smtpCalls.length, 1);
        assert.equal(smtpCalls[0].host, 'smtp-relay.brevo.com');
        assert.equal(smtpCalls[0].port, 587);
        assert.equal(smtpCalls[0].username, 'a53dd2001@smtp-brevo.com');
        assert.equal(smtpCalls[0].password, 'xsmtpsib-test-smtp-password');
        assert.equal(smtpCalls[0].senderEmail, 'digital.ic.d3sign@gmail.com');

        // 4. Brevo API v3 key (xkeysib-...) routes to https://api.brevo.com/v3/smtp/email
        const apiRes = await fetch(`${base}/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                brevoApiKey: 'xkeysib-valid-test-key',
                toEmail: 'ahm3d.m.attia@gmail.com',
                toName: 'Ahmed Mohamed Attia',
                subject: 'Registration Confirmed: Digital IC Design Orientation',
                htmlContent: '<h1>Hello Ahmed Mohamed Attia</h1>',
                textContent: 'Hello Ahmed Mohamed Attia'
            })
        });
        assert.equal(apiRes.status, 200);
        const apiJson = await apiRes.json();
        assert.equal(apiJson.ok, true);
        assert.equal(apiJson.provider, 'brevo');
        assert.equal(fetchCalls.length, 1);
        assert.equal(fetchCalls[0].url, 'https://api.brevo.com/v3/smtp/email');

        // 5. Verify buildMimeEmailMessage constructs multipart/alternative MIME when no logo, and multipart/related + CID inline logo when referenced
        const mime = buildMimeEmailMessage({
            senderName: 'BUSLA ICD',
            senderEmail: 'digital.ic.d3sign@gmail.com',
            toName: 'Ahmed Mohamed Attia',
            toEmail: 'ahm3d.m.attia@gmail.com',
            subject: 'Registration Confirmed',
            htmlContent: '<h1>Welcome</h1>',
            textContent: 'Welcome'
        });
        assert.ok(mime.rawMime.includes('From: BUSLA ICD <digital.ic.d3sign@gmail.com>'));
        assert.ok(mime.rawMime.includes('To: Ahmed Mohamed Attia <ahm3d.m.attia@gmail.com>'));
        assert.ok(mime.rawMime.includes('Content-Type: multipart/alternative;'));

        const mimeWithLogo = buildMimeEmailMessage({
            senderName: 'BUSLA ICD',
            senderEmail: 'digital.ic.d3sign@gmail.com',
            toName: 'Ahmed Mohamed Attia',
            toEmail: 'ahm3d.m.attia@gmail.com',
            subject: 'Registration Confirmed',
            htmlContent: '<img src="https://ais-dev.example.run.app/assets/icons/zdc-icon-192.png" alt="ZDC" />',
            textContent: 'Welcome'
        });
        assert.ok(mimeWithLogo.rawMime.includes('Content-Type: multipart/related;'));
        assert.ok(mimeWithLogo.rawMime.includes('Content-ID: <zdc-logo@zdc>'));
        assert.ok(mimeWithLogo.rawMime.includes('Content-Disposition: inline; filename="zdc-logo.png"'));
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
