import {
    BOARD_DEPARTMENTS,
    getLocalizedText,
    escapeHtml,
    sanitizeUrl,
    getInitials,
    getBoardDepartmentCounts
} from './about-core.js';

/**
 * Render a monochrome architectural avatar or clean typographic monogram (zero external placeholders).
 */
export function renderPersonAvatar(person, { size = 'md', inverted = false } = {}) {
    const name = getLocalizedText(person?.name, 'ZDC Member');
    const initials = getInitials(name);
    const sizeClasses = {
        sm: 'w-11 h-11 text-sm rounded-xl',
        md: 'w-14 h-14 text-base rounded-2xl',
        lg: 'w-20 h-20 text-2xl rounded-2xl'
    }[size] || 'w-14 h-14 text-base rounded-2xl';

    const surfaceClass = inverted
        ? 'bg-b-primary text-b-bg border border-white/20'
        : 'bg-b-surface-card text-b-primary border border-b-border';

    const safeImg = sanitizeUrl(person?.imageUrl || '');
    if (safeImg && !safeImg.includes('placehold.co')) {
        return `
            <div class="${sizeClasses} ${surfaceClass} overflow-hidden shrink-0 flex items-center justify-center font-display font-bold tracking-tight relative">
                <img src="${escapeHtml(safeImg)}" alt="${escapeHtml(name)}" referrerpolicy="no-referrer" class="w-full h-full object-cover grayscale contrast-110" onerror="this.remove()">
                <span aria-hidden="true" class="select-none">${escapeHtml(initials)}</span>
            </div>
        `;
    }

    return `
        <div class="${sizeClasses} ${surfaceClass} shrink-0 flex items-center justify-center font-display font-bold tracking-tight select-none" aria-hidden="true">
            ${escapeHtml(initials)}
        </div>
    `;
}

/**
 * Render the interactive segmented filter controls for Executive Board departments.
 */
export function renderBoardFilters(container, members, activeDepartment, onSelect) {
    if (!container) return;
    const counts = getBoardDepartmentCounts(members);

    container.innerHTML = BOARD_DEPARTMENTS.map(dept => {
        const isActive = dept.id === activeDepartment;
        const count = counts[dept.id] ?? 0;
        const activeClasses = isActive
            ? 'bg-b-primary text-b-bg border-b-primary shadow-sm'
            : 'bg-b-surface text-b-muted border-b-border hover:text-white hover:border-[#5A5A5A]';

        return `
            <button
                type="button"
                data-board-dept="${escapeHtml(dept.id)}"
                aria-pressed="${isActive ? 'true' : 'false'}"
                class="px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all duration-200 whitespace-nowrap shrink-0 flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-b-primary ${activeClasses}"
            >
                <span>${escapeHtml(dept.label)}</span>
                <span class="font-mono text-[11px] tabular-nums opacity-75">${count}</span>
            </button>
        `;
    }).join('');

    container.querySelectorAll('[data-board-dept]').forEach(btn => {
        btn.addEventListener('click', () => {
            onSelect(btn.dataset.boardDept || 'all');
        });
    });
}

/**
 * Render Executive Board cards with clean editorial typography (no pill clutter).
 */
export function renderBoardGrid(container, members, onOpenProfile) {
    if (!container) return;

    if (!Array.isArray(members) || members.length === 0) {
        container.innerHTML = `
            <div class="col-span-full bg-b-surface border border-b-border rounded-2xl p-10 text-center">
                <p class="text-sm font-semibold text-white mb-1">No board members in this department yet</p>
                <p class="text-xs text-b-muted">Select another department filter to view the rest of the Executive Board.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = members.map((member, idx) => {
        const name = getLocalizedText(member.name, 'Board Member');
        const boardRole = escapeHtml(member.boardRole || getLocalizedText(member.title, 'Board Member'));
        const committee = escapeHtml(member.committee || 'Executive Board');
        const term = escapeHtml(member.term || '2024 – Present');
        const summary = escapeHtml(getLocalizedText(member.role || member.bio, ''));
        const focusText = Array.isArray(member.focusAreas) && member.focusAreas.length > 0
            ? member.focusAreas.map(f => escapeHtml(f)).join(' · ')
            : '';
        const isPrimaryLead = member.department === 'executive' && idx === 0;

        return `
            <article class="bg-b-surface/35 backdrop-blur-[2px] border border-b-border/80 hover:border-[#5A5A5A] rounded-2xl p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 text-left" data-board-card="${escapeHtml(member.id)}">
                <div>
                    <div class="flex items-start justify-between gap-4 mb-5">
                        ${renderPersonAvatar(member, { size: 'md', inverted: isPrimaryLead })}
                        <div class="text-right text-[11px] font-mono text-b-muted tabular-nums leading-relaxed">
                            <span class="block text-b-text/80">${committee}</span>
                            <span>${term}</span>
                        </div>
                    </div>

                    <h3 class="text-lg font-bold text-white font-display tracking-tight leading-snug">
                        ${escapeHtml(name)}
                    </h3>
                    <p class="text-xs font-semibold text-b-primary mt-1 leading-snug">
                        ${boardRole}
                    </p>

                    <p class="text-xs sm:text-[13px] text-b-muted leading-relaxed mt-3.5 line-clamp-3">
                        ${summary}
                    </p>
                </div>

                <div class="mt-6 pt-4 border-t border-b-border flex items-center justify-between gap-3">
                    <span class="text-[11px] text-b-muted truncate" title="${focusText}">
                        ${focusText || committee}
                    </span>
                    <button
                        type="button"
                        data-open-profile="${escapeHtml(member.id)}"
                        aria-label="View profile for ${escapeHtml(name)}"
                        class="text-xs font-semibold text-b-primary hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 py-1 px-2 -mr-2 rounded-lg hover:bg-b-surface-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-b-primary"
                    >
                        <span>Profile</span>
                        <i class="fas fa-arrow-right text-[10px]" aria-hidden="true"></i>
                    </button>
                </div>
            </article>
        `;
    }).join('');

    container.querySelectorAll('[data-open-profile]').forEach(btn => {
        btn.addEventListener('click', () => {
            onOpenProfile(btn.dataset.openProfile);
        });
    });
}

/**
 * Render the Engineering & Operations Committees grid.
 */
export function renderCommitteesGrid(container, committees) {
    if (!container || !Array.isArray(committees)) return;

    container.innerHTML = committees.map(committee => `
        <article class="bg-b-surface/35 backdrop-blur-[2px] border border-b-border/80 hover:border-[#5A5A5A] rounded-2xl p-6 flex flex-col justify-between transition-colors duration-200 text-left">
            <div>
                <div class="flex items-center justify-between gap-3 mb-4 text-xs font-mono text-b-muted tabular-nums">
                    <span class="text-b-primary font-semibold">${escapeHtml(committee.code || '')}</span>
                    <span>${escapeHtml(committee.lead || '')}</span>
                </div>
                <h3 class="text-base sm:text-lg font-bold text-white font-display tracking-tight mb-2">
                    ${escapeHtml(committee.name || '')}
                </h3>
                <p class="text-xs sm:text-[13px] text-b-muted leading-relaxed">
                    ${escapeHtml(committee.description || '')}
                </p>
            </div>
            <div class="mt-5 pt-3.5 border-t border-b-border text-[11px] text-b-muted flex items-center justify-between gap-2">
                <span class="font-medium text-b-muted">Deliverables</span>
                <span class="text-right text-b-text/90">${escapeHtml(committee.deliverables || '')}</span>
            </div>
        </article>
    `).join('');
}

/**
 * Render Vision, Mission, and Core Values into target containers.
 */
export function renderVisionMissionValues({ visionEl, missionEl, valuesEl }, data) {
    if (visionEl && data?.vision) {
        const v = data.vision;
        const highlights = Array.isArray(v.highlights) ? v.highlights : [];
        visionEl.innerHTML = `
            <div>
                <div class="flex items-center justify-between gap-3 mb-5">
                    <span class="text-xs font-mono font-bold tracking-wider text-[#222222]">01 · ${escapeHtml(v.label || 'Our Vision')}</span>
                    <i class="fas fa-compass text-sm text-[#0D0D0D]" aria-hidden="true"></i>
                </div>
                <h3 class="text-2xl sm:text-3xl font-extrabold font-display tracking-tight leading-tight text-[#0D0D0D] mb-4">
                    ${escapeHtml(v.headline || '')}
                </h3>
                <p class="text-sm sm:text-[15px] leading-relaxed text-[#222222] mb-6">
                    ${escapeHtml(v.statement || '')}
                </p>
            </div>
            ${highlights.length > 0 ? `
                <ul class="mt-auto space-y-2.5 pt-5 border-t border-[#0D0D0D]/15 text-xs sm:text-[13px] text-[#161616]">
                    ${highlights.map(item => `
                        <li class="flex items-start gap-2.5">
                            <i class="fas fa-check text-[10px] mt-1 shrink-0 text-[#0D0D0D]" aria-hidden="true"></i>
                            <span>${escapeHtml(item)}</span>
                        </li>
                    `).join('')}
                </ul>
            ` : ''}
        `;
    }

    if (missionEl && data?.mission) {
        const m = data.mission;
        const commitments = Array.isArray(m.commitments) ? m.commitments : [];
        missionEl.innerHTML = `
            <div>
                <div class="flex items-center justify-between gap-3 mb-5">
                    <span class="text-xs font-mono font-semibold tracking-wider text-b-muted">02 · ${escapeHtml(m.label || 'Our Mission')}</span>
                    <i class="fas fa-bullseye text-sm text-b-primary" aria-hidden="true"></i>
                </div>
                <h3 class="text-2xl sm:text-3xl font-extrabold font-display tracking-tight leading-tight text-white mb-4">
                    ${escapeHtml(m.headline || '')}
                </h3>
                <p class="text-sm sm:text-[15px] leading-relaxed text-b-muted mb-6">
                    ${escapeHtml(m.statement || '')}
                </p>
            </div>
            ${commitments.length > 0 ? `
                <ul class="mt-auto space-y-2.5 pt-5 border-t border-b-border text-xs sm:text-[13px] text-b-text/90">
                    ${commitments.map(item => `
                        <li class="flex items-start gap-2.5">
                            <i class="fas fa-arrow-right text-[10px] mt-1 shrink-0 text-b-primary" aria-hidden="true"></i>
                            <span>${escapeHtml(item)}</span>
                        </li>
                    `).join('')}
                </ul>
            ` : ''}
        `;
    }

    if (valuesEl && Array.isArray(data?.values)) {
        valuesEl.innerHTML = data.values.map(val => `
            <article class="bg-b-surface/35 backdrop-blur-[2px] border border-b-border/80 rounded-2xl p-5 sm:p-6 text-left flex flex-col justify-between">
                <div>
                    <span class="text-xs font-mono text-b-muted tabular-nums block mb-3">${escapeHtml(val.number || '')}</span>
                    <h4 class="text-base font-bold font-display text-white tracking-tight mb-2">${escapeHtml(val.title || '')}</h4>
                    <p class="text-xs sm:text-[13px] text-b-muted leading-relaxed">${escapeHtml(val.description || '')}</p>
                </div>
            </article>
        `).join('');
    }
}

/**
 * Accessible Profile Detail Modal controller shared by Home and About pages.
 */
export function createProfileModal({ overlayId, contentId, bodyId, closeBtnId }) {
    const overlay = document.getElementById(overlayId);
    const content = document.getElementById(contentId);
    const body = document.getElementById(bodyId);
    const closeBtn = document.getElementById(closeBtnId);

    let lastTriggerEl = null;

    function close() {
        if (!overlay || overlay.classList.contains('hidden')) return;
        overlay.classList.add('hidden');
        overlay.classList.remove('flex');
        document.body.style.overflow = '';
        if (body) body.innerHTML = '';
        if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
            lastTriggerEl.focus();
            lastTriggerEl = null;
        }
    }

    function open(person) {
        if (!overlay || !body || !person) return;
        lastTriggerEl = document.activeElement;

        const name = getLocalizedText(person.name, 'Community Member');
        const primaryRole = person.boardRole || getLocalizedText(person.title, '');
        const secondaryTitle = person.boardRole ? getLocalizedText(person.title, '') : '';
        const bio = getLocalizedText(person.bio, 'No biography provided yet.');
        const roleDesc = getLocalizedText(person.role, '');
        const committee = person.committee || '';
        const term = person.term || '';
        const metaLine = [committee, term].filter(Boolean).join(' · ');
        const focusAreas = Array.isArray(person.focusAreas) ? person.focusAreas : [];
        const socials = (Array.isArray(person.socials) ? person.socials : [])
            .map(s => ({ name: s?.name || 'Link', url: sanitizeUrl(s?.url || '') }))
            .filter(s => Boolean(s.url));

        body.innerHTML = `
            <div class="text-left space-y-6">
                <div class="flex flex-col sm:flex-row sm:items-center gap-5 pb-6 border-b border-b-border pr-10">
                    ${renderPersonAvatar(person, { size: 'lg', inverted: Boolean(person.boardRole) })}
                    <div class="min-w-0">
                        ${metaLine ? `<p class="text-xs font-mono text-b-muted mb-1.5">${escapeHtml(metaLine)}</p>` : ''}
                        <h3 id="${escapeHtml(overlayId)}-title" class="text-2xl sm:text-3xl font-extrabold font-display text-white tracking-tight leading-tight">
                            ${escapeHtml(name)}
                        </h3>
                        ${primaryRole ? `<p class="text-sm font-semibold text-b-primary mt-1">${escapeHtml(primaryRole)}</p>` : ''}
                        ${secondaryTitle ? `<p class="text-xs text-b-muted mt-1">${escapeHtml(secondaryTitle)}</p>` : ''}
                    </div>
                </div>

                <div class="space-y-4">
                    <div class="bg-b-bg border border-b-border rounded-xl p-5">
                        <h4 class="text-xs font-mono text-b-muted uppercase tracking-wider mb-2">Biography</h4>
                        <p class="text-sm text-b-text leading-relaxed">${escapeHtml(bio)}</p>
                    </div>

                    ${roleDesc ? `
                        <div class="bg-b-bg border border-b-border rounded-xl p-5">
                            <h4 class="text-xs font-mono text-b-muted uppercase tracking-wider mb-2">Role in ZDC</h4>
                            <p class="text-sm text-b-text leading-relaxed">${escapeHtml(roleDesc)}</p>
                        </div>
                    ` : ''}

                    ${focusAreas.length > 0 ? `
                        <div class="pt-1 text-xs text-b-muted">
                            <span class="font-mono text-b-dim mr-2">Focus Areas:</span>
                            <span class="text-b-text">${focusAreas.map(f => escapeHtml(f)).join(' · ')}</span>
                        </div>
                    ` : ''}
                </div>

                ${socials.length > 0 ? `
                    <div class="pt-4 border-t border-b-border flex flex-wrap gap-3">
                        ${socials.map(social => `
                            <a href="${escapeHtml(social.url)}" target="_blank" rel="noopener noreferrer"
                               class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-b-primary text-b-bg hover:bg-white text-xs font-bold transition-colors whitespace-nowrap">
                                <span>${escapeHtml(social.name)}</span>
                                <i class="fas fa-arrow-up-right-from-square text-[10px]" aria-hidden="true"></i>
                            </a>
                        `).join('')}
                    </div>
                ` : ''}
            </div>
        `;

        overlay.classList.remove('hidden');
        overlay.classList.add('flex');
        document.body.style.overflow = 'hidden';
        if (closeBtn) closeBtn.focus();
    }

    closeBtn?.addEventListener('click', close);
    overlay?.addEventListener('click', (e) => {
        if (e.target === overlay) close();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlay && !overlay.classList.contains('hidden')) {
            close();
        }
    });

    // Prevent clicks inside modal dialog from bubbling to overlay
    content?.addEventListener('click', (e) => e.stopPropagation());

    return { open, close };
}
