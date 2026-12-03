/**
 * Vercel Serverless Function entrypoint for /api/agent/v1/*
 *
 * Reconstructs rewritten paths (via vercel.json ?__agent_path=...) and delegates
 * all requests to the shared Express createAgentApiRouter.
 */

const express = require('express');
const { createAgentApiRouter } = require('../server/agent-api-router');

function normalizeVercelAgentUrl(rawUrl) {
    const urlStr = String(rawUrl || '/');
    const parsed = new URL(urlStr, 'http://localhost');

    if (parsed.searchParams.has('__agent_path')) {
        const subPath = String(parsed.searchParams.get('__agent_path') || '').replace(/^\/+/, '');
        parsed.searchParams.delete('__agent_path');
        const qs = parsed.searchParams.toString();
        return `/${subPath}${qs ? `?${qs}` : ''}`;
    }

    if (parsed.pathname === '/api/agent/v1' || parsed.pathname.startsWith('/api/agent/v1/')) {
        const stripped = parsed.pathname.slice('/api/agent/v1'.length) || '/';
        const normalizedPath = stripped.startsWith('/') ? stripped : `/${stripped}`;
        return `${normalizedPath}${parsed.search}`;
    }

    if (parsed.pathname === '/api/agent' || parsed.pathname.startsWith('/api/agent/')) {
        const stripped = parsed.pathname.slice('/api/agent'.length) || '/';
        const normalizedPath = stripped.startsWith('/') ? stripped : `/${stripped}`;
        return `${normalizedPath}${parsed.search}`;
    }

    return urlStr;
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

app.use((req, _res, next) => {
    req.url = normalizeVercelAgentUrl(req.url);
    next();
});

app.use('/', createAgentApiRouter(express));

app.normalizeVercelAgentUrl = normalizeVercelAgentUrl;

module.exports = app;
