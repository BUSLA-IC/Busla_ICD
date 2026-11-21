import test from 'node:test';
import assert from 'node:assert/strict';
import {
    getLocalizedText,
    escapeHtml,
    sanitizeUrl,
    getInitials,
    filterBoardMembers,
    getBoardDepartmentCounts,
    getExpertRoles,
    filterExperts,
    buildPeopleIndex
} from './about-core.js';

test('getLocalizedText handles strings, localized objects, and empty values', () => {
    assert.equal(getLocalizedText('Hello World'), 'Hello World');
    assert.equal(getLocalizedText({ en: '  Digital IC  ' }), 'Digital IC');
    assert.equal(getLocalizedText(null, 'Fallback'), 'Fallback');
    assert.equal(getLocalizedText({ en: '' }, 'Default'), 'Default');
});

test('getInitials skips honorifics and builds clean 2-letter monograms', () => {
    assert.equal(getInitials('Ahmed Mohamed Attia'), 'AA');
    assert.equal(getInitials('TA Mohammed Salah Aboshohsa'), 'MA');
    assert.equal(getInitials('Omar Mongy'), 'OM');
    assert.equal(getInitials('Fatma Zakaria'), 'FZ');
    assert.equal(getInitials('Khalid'), 'KH');
    assert.equal(getInitials('Dr. Diaa Eldeen Khalil'), 'DK');
    assert.equal(getInitials('Prof. Behzad Razavi'), 'BR');
    assert.equal(getInitials(''), 'ZD');
});

test('escapeHtml and sanitizeUrl protect dynamic markup and links', () => {
    assert.equal(escapeHtml('<script>"alert&\'x\'"</script>'), '&lt;script&gt;&quot;alert&amp;&#39;x&#39;&quot;&lt;/script&gt;');
    assert.equal(sanitizeUrl('https://github.com/ZDC-org'), 'https://github.com/ZDC-org');
    assert.equal(sanitizeUrl('mailto:zagazigdigitalcommunity@gmail.com'), 'mailto:zagazigdigitalcommunity@gmail.com');
    assert.equal(sanitizeUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeUrl('not-a-url'), '');
});

test('filterBoardMembers and getBoardDepartmentCounts filter and count accurately', () => {
    const board = [
        { id: '1', name: 'TA Mohammed Salah Aboshohsa', department: 'executive' },
        { id: '2', name: 'Omar Mongy', department: 'technical' },
        { id: '3', name: 'Fatma Zakaria', department: 'technical' },
        { id: '4', name: 'Khalid', department: 'operations' }
    ];

    assert.equal(filterBoardMembers(board, 'all').length, 4);
    assert.equal(filterBoardMembers(board, 'executive').length, 1);
    assert.equal(filterBoardMembers(board, 'technical').length, 2);
    assert.equal(filterBoardMembers(board, 'operations').length, 1);

    assert.deepEqual(getBoardDepartmentCounts(board), {
        all: 4,
        executive: 1,
        technical: 2,
        operations: 1
    });
});

test('filterExperts and getExpertRoles search and categorize advisors accurately', () => {
    const experts = [
        { id: 'razavi', name: { en: 'Prof. Behzad Razavi' }, title: { en: 'Professor of Electronics' }, bio: { en: 'Microelectronics authority' }, role: { en: 'Professor & Author' } },
        { id: 'omran', name: { en: 'Dr. Hesham Omran' }, title: { en: 'Professor of IC Design' }, bio: { en: 'Analog and Digital IC' }, role: { en: 'Professor' } },
        { id: 'kareem', name: { en: 'Eng. Kareem Waseem' }, title: { en: 'Digital Design Engineer' }, bio: { en: 'Diplomas in Digital Design' }, role: { en: 'Instructor & Mentor' } }
    ];

    assert.deepEqual(getExpertRoles(experts), ['Instructor & Mentor', 'Professor', 'Professor & Author']);
    assert.equal(filterExperts(experts, { query: 'razavi' }).length, 1);
    assert.equal(filterExperts(experts, { query: 'digital' }).length, 2);
    assert.equal(filterExperts(experts, { role: 'Professor' }).length, 1);
    assert.equal(filterExperts(experts, { query: 'IC', role: 'Professor' }).length, 1);
    assert.equal(filterExperts(experts, { query: 'nonexistent' }).length, 0);
});

test('buildPeopleIndex merges overlapping person records while preserving richer board metadata', () => {
    const index = buildPeopleIndex({
        contributors: [
            {
                id: 'omar_mongy',
                name: { en: 'Omar Mongy' },
                socials: [{ name: 'GitHub', url: 'https://github.com/ZDC-org' }]
            }
        ],
        board: [
            {
                id: 'omar_mongy',
                name: { en: 'Omar Mongy' },
                boardRole: 'Protocol Architecture & Collaboration Lead',
                department: 'technical',
                focusAreas: ['Ethernet Protocol Prototype', 'External Collaboration']
            }
        ]
    });

    assert.equal(index.omar_mongy.boardRole, 'Protocol Architecture & Collaboration Lead');
    assert.equal(index.omar_mongy.socials.length, 1);
    assert.deepEqual(index.omar_mongy.focusAreas, ['Ethernet Protocol Prototype', 'External Collaboration']);
});
