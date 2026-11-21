/**
 * Pure fetch-resilience & navigation-abort utilities.
 * Decoupled so it runs cleanly in both browser modules and Node unit tests.
 */

let _isUnloading = false;

export function markNavigating() {
    _isUnloading = true;
}

export function resetNavigating() {
    _isUnloading = false;
}

export function isPageUnloading() {
    return _isUnloading;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', () => {
        _isUnloading = true;
    });
    window.addEventListener('pagehide', () => {
        _isUnloading = true;
    });
    window.addEventListener('pageshow', () => {
        _isUnloading = false;
    });
}

/**
 * Checks whether an error object or Error instance represents a browser fetch failure / abort
 * (including Supabase's wrapped `{ message: "TypeError: Failed to fetch", details, hint, code }` shape).
 */
export function isNetworkFetchError(err) {
    if (!err) return false;
    if (err.name === 'AbortError') return true;

    const msg = String(err.message ?? (typeof err === 'string' ? err : '')).toLowerCase();
    const details = String(err.details ?? '').toLowerCase();

    return (
        msg.includes('failed to fetch') ||
        msg.includes('load failed') ||
        msg.includes('networkerror') ||
        msg.includes('network request failed') ||
        msg.includes('fetch is aborted') ||
        msg.includes('the user aborted a request') ||
        details.includes('failed to fetch')
    );
}

/**
 * Returns true if an error should be suppressed from console.error/error overlays
 * (e.g. an AbortError or a TypeError: Failed to fetch triggered while navigating away).
 */
export function shouldSuppressFetchError(err, { unloading = isPageUnloading() } = {}) {
    if (!err) return false;
    if (err.name === 'AbortError') return true;
    if (unloading && isNetworkFetchError(err)) return true;
    return false;
}

/**
 * Extracts a clean, human-readable string from any Error or Supabase `{ message, details }` object
 * so plain objects aren't serialized raw into error interceptors.
 */
export function formatErrorMessage(err, fallback = 'An unexpected error occurred.') {
    if (!err) return fallback;
    if (typeof err === 'string') return err || fallback;
    if (err.message) return String(err.message);
    if (err.error_description) return String(err.error_description);
    if (err.details) return String(err.details);
    return fallback;
}

function resolveRequestMethod(input, init) {
    if (init && init.method) return String(init.method).toUpperCase();
    if (input && typeof input === 'object' && input.method) return String(input.method).toUpperCase();
    return 'GET';
}

function defaultSleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wraps `baseFetch` with:
 * - Short single retry for transient `GET`/`HEAD` network failures (`TypeError: Failed to fetch`)
 *   when the page is NOT navigating away.
 * - Clean suppression/rethrow semantics when the page is unloading.
 */
export function createResilientFetch(baseFetch, {
    isUnloading = isPageUnloading,
    retryDelayMs = 250,
    maxRetries = 1,
    sleep = defaultSleep,
} = {}) {
    return async function resilientFetch(input, init) {
        const method = resolveRequestMethod(input, init);
        const isIdempotent = method === 'GET' || method === 'HEAD';
        let attempt = 0;

        while (true) {
            try {
                return await baseFetch(input, init);
            } catch (err) {
                const abortedBySignal = Boolean(init?.signal?.aborted);
                if (abortedBySignal || isUnloading()) {
                    throw err;
                }

                if (isIdempotent && isNetworkFetchError(err) && attempt < maxRetries) {
                    attempt += 1;
                    await sleep(retryDelayMs * attempt);
                    if (init?.signal?.aborted || isUnloading()) {
                        throw err;
                    }
                    continue;
                }

                throw err;
            }
        }
    };
}
