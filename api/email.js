/**
 * Vercel Serverless Function entrypoint for /api/email/*
 */

const express = require('express');
const { createEmailApiRouter } = require('../server/email-api-router');

function normalizeVercelEmailUrl(rawUrl) {
    const urlStr = String(rawUrl || '/');
    const parsed = new URL(urlStr, 'http://localhost');

    if (parsed.searchParams.has('__email_path')) {
        const subPath = String(parsed.searchParams.get('__email_path') || '').replace(/^\/+/, '');
        parsed.searchParams.delete('__email_path');
        const qs = parsed.searchParams.toString();
        return `/${subPath}${qs ? `?${qs}` : ''}`;
    }

    if (parsed.pathname === '/api/email' || parsed.pathname.startsWith('/api/email/')) {
        const stripped = parsed.pathname.slice('/api/email'.length) || '/';
        const normalizedPath = stripped.startsWith('/') ? stripped : `/${stripped}`;
        return `${normalizedPath}${parsed.search}`;
    }

    return urlStr;
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));

app.use((req, _res, next) => {
    req.url = normalizeVercelEmailUrl(req.url);
    next();
});

app.use('/', createEmailApiRouter(express));

module.exports = app;
