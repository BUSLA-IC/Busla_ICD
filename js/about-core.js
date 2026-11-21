/**
 * Pure domain helpers for ZDC About, Vision, Executive Board, and Mentors views.
 * Zero DOM dependencies so all filtering, indexing, and formatting logic can be unit-tested directly.
 */

export const BOARD_DEPARTMENTS = [
    { id: 'all', label: 'All Board' },
    { id: 'executive', label: 'Executive' },
    { id: 'technical', label: 'Technical' },
    { id: 'operations', label: 'Operations' }
];

const HONORIFIC_PREFIXES = new Set(['eng', 'eng.', 'dr', 'dr.', 'prof', 'prof.', 'ta', 'ta.', 'mr', 'mr.', 'ms', 'ms.']);

/**
 * Safely extract display text from a string or localized object ({ en: '...' }).
 */
export function getLocalizedText(field, fallback = '') {
    if (!field) return fallback;
    if (typeof field === 'string') return field.trim() || fallback;
    if (typeof field === 'object' && typeof field.en === 'string') {
        return field.en.trim() || fallback;
    }
    return fallback;
}

/**
 * Escape HTML special characters for safe template literal interpolation.
 */
export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Allow only safe external/contact URL protocols (https, http, mailto).
 */
export function sanitizeUrl(url) {
    if (typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
            return parsed.href;
        }
        return '';
    } catch {
        return '';
    }
}

/**
 * Generate a 2-character uppercase engineering monogram from a person's name,
 * skipping academic or engineering honorifics such as "Eng.", "Dr.", or "Prof.".
 */
export function getInitials(name) {
    const raw = getLocalizedText(name, '');
    if (!raw) return 'ZD';

    const tokens = raw
        .split(/\s+/)
        .map(t => t.trim())
        .filter(Boolean);

    const meaningful = tokens.filter(token => !HONORIFIC_PREFIXES.has(token.toLowerCase()));
    const source = meaningful.length > 0 ? meaningful : tokens;

    if (source.length === 0) return 'ZD';
    if (source.length === 1) {
        return source[0].replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'ZD';
    }

    const first = source[0].replace(/[^A-Za-z0-9]/g, '').charAt(0);
    const last = source[source.length - 1].replace(/[^A-Za-z0-9]/g, '').charAt(0);
    return (first + last).toUpperCase() || 'ZD';
}

/**
 * Filter Executive Board members by department key.
 */
export function filterBoardMembers(members = [], department = 'all') {
    if (!Array.isArray(members)) return [];
    const normalized = String(department || 'all').toLowerCase().trim();
    if (!normalized || normalized === 'all') return [...members];
    return members.filter(member => String(member?.department || '').toLowerCase().trim() === normalized);
}

/**
 * Compute counts per board department for filter tab badges.
 */
export function getBoardDepartmentCounts(members = []) {
    const list = Array.isArray(members) ? members : [];
    const counts = {
        all: list.length,
        executive: 0,
        technical: 0,
        operations: 0
    };

    for (const member of list) {
        const dept = String(member?.department || '').toLowerCase().trim();
        if (dept && Object.prototype.hasOwnProperty.call(counts, dept)) {
            counts[dept] += 1;
        }
    }

    return counts;
}

/**
 * Extract sorted unique role categories from the experts/advisors list.
 */
export function getExpertRoles(experts = []) {
    if (!Array.isArray(experts)) return [];
    const roles = new Set();
    for (const expert of experts) {
        const role = getLocalizedText(expert?.role, '');
        if (role) roles.add(role);
    }
    return Array.from(roles).sort((a, b) => a.localeCompare(b, 'en'));
}

/**
 * Filter professors, advisors, and mentors by free-text search query and optional role filter.
 */
export function filterExperts(experts = [], { query = '', role = 'all' } = {}) {
    if (!Array.isArray(experts)) return [];
    const q = String(query || '').toLowerCase().trim();
    const selectedRole = String(role || 'all').toLowerCase().trim();

    return experts.filter(person => {
        if (selectedRole && selectedRole !== 'all') {
            const personRole = getLocalizedText(person?.role, '').toLowerCase().trim();
            if (personRole !== selectedRole) return false;
        }

        if (q) {
            const haystack = [
                getLocalizedText(person?.name, ''),
                getLocalizedText(person?.title, ''),
                getLocalizedText(person?.bio, ''),
                getLocalizedText(person?.role, '')
            ].join(' ').toLowerCase();

            if (!haystack.includes(q)) return false;
        }

        return true;
    });
}

/**
 * Build a unified lookup map of all people across board, creator, contributors, and experts.
 * Merges overlapping IDs so rich profile metadata (boardRole, focusAreas, socials) is preserved.
 */
export function buildPeopleIndex(aboutData) {
    const index = {};
    if (!aboutData || typeof aboutData !== 'object') return index;

    const groups = [
        aboutData.experts,
        aboutData.contributors,
        aboutData.mainContributor,
        aboutData.creator,
        aboutData.board
    ];

    for (const group of groups) {
        if (!Array.isArray(group)) continue;
        for (const person of group) {
            if (!person || !person.id) continue;
            const existing = index[person.id];
            if (!existing) {
                index[person.id] = { ...person };
            } else {
                const mergedSocials = (person.socials && person.socials.length > 0)
                    ? person.socials
                    : (existing.socials || []);
                const mergedFocus = (person.focusAreas && person.focusAreas.length > 0)
                    ? person.focusAreas
                    : (existing.focusAreas || []);
                index[person.id] = {
                    ...existing,
                    ...person,
                    socials: mergedSocials,
                    focusAreas: mergedFocus
                };
            }
        }
    }

    return index;
}
