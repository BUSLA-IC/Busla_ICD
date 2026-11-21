import test from 'node:test';
import assert from 'node:assert/strict';
import {
    markNavigating,
    resetNavigating,
    isPageUnloading,
    isNetworkFetchError,
    shouldSuppressFetchError,
    formatErrorMessage,
    createResilientFetch,
} from './fetch-resilience-core.js';

test('isNetworkFetchError detects browser TypeError and Supabase wrapped fetch error objects', () => {
    assert.equal(isNetworkFetchError(new TypeError('Failed to fetch')), true);
    assert.equal(
        isNetworkFetchError({
            message: 'TypeError: Failed to fetch',
            details: 'TypeError: Failed to fetch\n    at fetch (https://example.com/_aistudio-iframe.js:148:14)',
            hint: '',
            code: '',
        }),
        true
    );
    assert.equal(isNetworkFetchError(new Error('Load failed')), true);
    assert.equal(isNetworkFetchError(Object.assign(new Error('Aborted'), { name: 'AbortError' })), true);
    assert.equal(isNetworkFetchError(new Error('Invalid login credentials')), false);
    assert.equal(isNetworkFetchError(null), false);
});

test('shouldSuppressFetchError suppresses network fetch errors during navigation unload only', () => {
    const supaFetchErr = {
        message: 'TypeError: Failed to fetch',
        details: 'TypeError: Failed to fetch\n    at fetch (...)',
        hint: '',
        code: '',
    };

    assert.equal(shouldSuppressFetchError(supaFetchErr, { unloading: false }), false);
    assert.equal(shouldSuppressFetchError(supaFetchErr, { unloading: true }), true);
    assert.equal(
        shouldSuppressFetchError(Object.assign(new Error('aborted'), { name: 'AbortError' }), { unloading: false }),
        true
    );
    assert.equal(shouldSuppressFetchError(new Error('Row not found'), { unloading: true }), false);
});

test('markNavigating / resetNavigating track navigation unload state', () => {
    resetNavigating();
    assert.equal(isPageUnloading(), false);
    markNavigating();
    assert.equal(isPageUnloading(), true);
    resetNavigating();
    assert.equal(isPageUnloading(), false);
});

test('formatErrorMessage extracts readable string from Error, string, or Supabase payload', () => {
    assert.equal(formatErrorMessage('plain error'), 'plain error');
    assert.equal(formatErrorMessage(new Error('boom')), 'boom');
    assert.equal(formatErrorMessage({ message: 'TypeError: Failed to fetch', code: '' }), 'TypeError: Failed to fetch');
    assert.equal(formatErrorMessage({ details: 'Connection reset' }), 'Connection reset');
    assert.equal(formatErrorMessage(null, 'Fallback'), 'Fallback');
});

test('createResilientFetch retries transient GET failures once and succeeds', async () => {
    let calls = 0;
    const mockFetch = async () => {
        calls += 1;
        if (calls === 1) {
            throw new TypeError('Failed to fetch');
        }
        return { ok: true, status: 200 };
    };

    const resilient = createResilientFetch(mockFetch, {
        isUnloading: () => false,
        retryDelayMs: 1,
        maxRetries: 1,
        sleep: async () => {},
    });

    const res = await resilient('https://example.supabase.co/rest/v1/courses', { method: 'GET' });
    assert.equal(res.status, 200);
    assert.equal(calls, 2);
});

test('createResilientFetch does NOT retry POST requests or when page is unloading', async () => {
    let postCalls = 0;
    const postFetch = createResilientFetch(
        async () => {
            postCalls += 1;
            throw new TypeError('Failed to fetch');
        },
        { isUnloading: () => false, maxRetries: 1, sleep: async () => {} }
    );

    await assert.rejects(() => postFetch('https://example.supabase.co/rest/v1/logs', { method: 'POST' }), TypeError);
    assert.equal(postCalls, 1);

    let unloadCalls = 0;
    const unloadFetch = createResilientFetch(
        async () => {
            unloadCalls += 1;
            throw new TypeError('Failed to fetch');
        },
        { isUnloading: () => true, maxRetries: 1, sleep: async () => {} }
    );

    await assert.rejects(() => unloadFetch('https://example.supabase.co/rest/v1/courses'), TypeError);
    assert.equal(unloadCalls, 1);
});
