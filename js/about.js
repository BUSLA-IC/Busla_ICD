import {
    getLocalizedText,
    escapeHtml,
    filterBoardMembers,
    filterExperts,
    getExpertRoles,
    buildPeopleIndex
} from './about-core.js';
import {
    renderPersonAvatar,
    renderBoardFilters,
    renderBoardGrid,
    renderCommitteesGrid,
    renderVisionMissionValues,
    createProfileModal
} from './community-ui.js';
import { initSectionTabs } from './section-tabs.js';
import { initMobileDock } from './mobile-dock.js';
import { initCircuitBackdrop } from './circuit-backdrop.js';

let aboutData = null;
let allPeopleData = {};
let activeBoardDepartment = 'all';
let expertSearchQuery = '';
let expertSelectedRole = 'all';
let profileModal = null;
let aboutTabsController = null;

function openPersonById(personId) {
    const person = allPeopleData[personId];
    if (person && profileModal) {
        profileModal.open(person);
    }
}

function renderAboutSection(data) {
    const headlineEl = document.getElementById('about-story-headline');
    const leadEl = document.getElementById('about-story-lead');
    const bodyEl = document.getElementById('about-story-body');
    const instEl = document.getElementById('about-institution-meta');
    const pillarsEl = document.getElementById('about-pillars-grid');

    if (headlineEl && data?.about?.headline) headlineEl.textContent = data.about.headline;
    if (leadEl && data?.about?.lead) leadEl.textContent = data.about.lead;
    if (bodyEl && data?.about?.body) bodyEl.textContent = data.about.body;
    if (instEl && data?.organization) {
        const category = String(data.organization.category || 'Non-profit · Electronics')
            .replace(/Non-profit organisation/i, 'Non-profit');
        const location = data.organization.location || 'Zagazig, Sharkia, Egypt';
        instEl.innerHTML = `
            <span class="text-b-primary/90 whitespace-nowrap">${escapeHtml(category)}</span>
            <span class="w-px h-3 bg-b-border shrink-0" aria-hidden="true"></span>
            <span class="whitespace-nowrap">${escapeHtml(location)}</span>
        `;
    }

    if (pillarsEl && Array.isArray(data?.about?.pillars)) {
        pillarsEl.innerHTML = data.about.pillars.map(pillar => `
            <article class="bg-b-surface/35 backdrop-blur-[2px] border border-b-border/80 rounded-2xl p-5 sm:p-6 text-left">
                <span class="text-xs font-mono text-b-muted tabular-nums block mb-2.5">${escapeHtml(pillar.number || '')}</span>
                <h3 class="text-base font-bold font-display text-white tracking-tight mb-2">${escapeHtml(pillar.title || '')}</h3>
                <p class="text-xs sm:text-[13px] text-b-muted leading-relaxed">${escapeHtml(pillar.summary || '')}</p>
            </article>
        `).join('');
    }
}

function renderBoardSection() {
    if (!aboutData) return;
    const allBoard = aboutData.board || [];
    const filtered = filterBoardMembers(allBoard, activeBoardDepartment);

    renderBoardFilters(
        document.getElementById('about-board-filters'),
        allBoard,
        activeBoardDepartment,
        (dept) => {
            activeBoardDepartment = dept;
            renderBoardSection();
        }
    );

    renderBoardGrid(
        document.getElementById('about-board-grid'),
        filtered,
        openPersonById
    );
}

function renderContributorsSection() {
    const container = document.getElementById('contributors-container');
    if (!container || !aboutData) return;

    const people = [
        ...(aboutData.creator || []),
        ...(aboutData.mainContributor || []),
        ...(aboutData.contributors || [])
    ];

    // Deduplicate by ID preserving first occurrence order
    const seen = new Set();
    const uniquePeople = people.filter(p => {
        if (!p?.id || seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
    });

    container.innerHTML = uniquePeople.map(person => {
        const name = getLocalizedText(person.name, 'Contributor');
        const title = getLocalizedText(person.title, '');
        const bio = getLocalizedText(person.bio, '');
        return `
            <article class="bg-b-surface/35 backdrop-blur-[2px] border border-b-border/80 hover:border-[#5A5A5A] rounded-2xl p-6 flex flex-col justify-between transition-all duration-200 text-left">
                <div>
                    <div class="flex items-center gap-4 mb-4">
                        ${renderPersonAvatar(person, { size: 'md' })}
                        <div class="min-w-0">
                            <h3 class="text-base font-bold font-display text-white leading-snug truncate">${escapeHtml(name)}</h3>
                            <p class="text-xs text-b-primary mt-0.5 line-clamp-2">${escapeHtml(title)}</p>
                        </div>
                    </div>
                    <p class="text-xs sm:text-[13px] text-b-muted leading-relaxed line-clamp-3">${escapeHtml(bio)}</p>
                </div>
                <div class="mt-5 pt-3.5 border-t border-b-border flex justify-end">
                    <button
                        type="button"
                        data-contributor-id="${escapeHtml(person.id)}"
                        aria-label="Inspect contribution details for ${escapeHtml(name)}"
                        class="text-xs font-semibold text-b-primary hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-b-primary rounded-lg px-2 py-1"
                    >
                        <span>View Details</span>
                        <i class="fas fa-arrow-right text-[10px]" aria-hidden="true"></i>
                    </button>
                </div>
            </article>
        `;
    }).join('');

    container.querySelectorAll('[data-contributor-id]').forEach(btn => {
        btn.addEventListener('click', () => openPersonById(btn.dataset.contributorId));
    });
}

function populateExpertsRoleFilter() {
    const select = document.getElementById('experts-role-filter');
    if (!select || !aboutData) return;

    const roles = getExpertRoles(aboutData.experts || []);
    select.innerHTML = `<option value="all">All Roles (${(aboutData.experts || []).length})</option>` +
        roles.map(role => `<option value="${escapeHtml(role)}">${escapeHtml(role)}</option>`).join('');
}

function renderExpertsSection() {
    const container = document.getElementById('experts-container');
    const countEl = document.getElementById('experts-showing-count');
    if (!container || !aboutData) return;

    const filtered = filterExperts(aboutData.experts || [], {
        query: expertSearchQuery,
        role: expertSelectedRole
    });

    if (countEl) {
        countEl.textContent = String(filtered.length);
    }

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="col-span-full bg-b-surface border border-b-border rounded-2xl p-10 text-center">
                <p class="text-sm font-semibold text-white mb-1">No professors or mentors matched your search</p>
                <p class="text-xs text-b-muted">Try clearing your search query or selecting "All Roles".</p>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map(person => {
        const name = getLocalizedText(person.name, 'Advisor');
        const title = getLocalizedText(person.title, '');
        const role = getLocalizedText(person.role, '');
        return `
            <button
                type="button"
                data-expert-id="${escapeHtml(person.id)}"
                aria-label="Open profile for ${escapeHtml(name)}"
                class="group bg-b-surface/35 backdrop-blur-[2px] border border-b-border/80 hover:border-[#5A5A5A] rounded-2xl p-4 sm:p-5 text-left flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-b-primary"
            >
                <div class="flex items-start gap-3.5 mb-3">
                    ${renderPersonAvatar(person, { size: 'sm' })}
                    <div class="min-w-0">
                        <h3 class="text-sm font-bold font-display text-white group-hover:text-b-primary transition-colors leading-snug line-clamp-2">
                            ${escapeHtml(name)}
                        </h3>
                        <p class="text-[11px] text-b-muted mt-1 line-clamp-2">${escapeHtml(title)}</p>
                    </div>
                </div>
                <div class="pt-3 border-t border-b-border/70 flex items-center justify-between gap-2 text-[11px] text-b-muted">
                    <span class="truncate">${escapeHtml(role)}</span>
                    <i class="fas fa-arrow-right text-[9px] text-b-muted group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" aria-hidden="true"></i>
                </div>
            </button>
        `;
    }).join('');

    container.querySelectorAll('[data-expert-id]').forEach(btn => {
        btn.addEventListener('click', () => openPersonById(btn.dataset.expertId));
    });
}

function bindExpertFilters() {
    const searchInput = document.getElementById('experts-search-input');
    const roleSelect = document.getElementById('experts-role-filter');
    const resetBtn = document.getElementById('experts-reset-btn');

    searchInput?.addEventListener('input', (e) => {
        expertSearchQuery = e.target.value || '';
        renderExpertsSection();
    });

    roleSelect?.addEventListener('change', (e) => {
        expertSelectedRole = e.target.value || 'all';
        renderExpertsSection();
    });

    resetBtn?.addEventListener('click', () => {
        expertSearchQuery = '';
        expertSelectedRole = 'all';
        if (searchInput) searchInput.value = '';
        if (roleSelect) roleSelect.value = 'all';
        renderExpertsSection();
    });
}

function initMobileMenu() {
    const menuButton = document.getElementById('mobile-menu-button');
    const mobileMenu = document.getElementById('mobile-menu');
    const iconOpen = document.getElementById('icon-open');
    const iconClose = document.getElementById('icon-close');

    if (menuButton && mobileMenu) {
        menuButton.addEventListener('click', () => {
            const isHidden = mobileMenu.classList.toggle('hidden');
            menuButton.setAttribute('aria-expanded', String(!isHidden));
            iconOpen?.classList.toggle('hidden', !isHidden);
            iconClose?.classList.toggle('hidden', isHidden);
        });

        mobileMenu.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', () => {
                mobileMenu.classList.add('hidden');
                menuButton.setAttribute('aria-expanded', 'false');
                iconOpen?.classList.remove('hidden');
                iconClose?.classList.add('hidden');
            });
        });
    }
}

function setupAboutTabs() {
    const tabIds = ['about-overview', 'vision', 'committees'];
    aboutTabsController = initSectionTabs({
        tabIds,
        railSelectors: ['#about-section-tabs'],
        defaultTabId: 'about-overview',
        syncHash: true
    });

    if (aboutTabsController) {
        window.addEventListener('hashchange', () => {
            const hashId = window.location.hash.replace(/^#/, '');
            if (tabIds.includes(hashId)) {
                aboutTabsController.activate(hashId, { animate: true, updateHash: false });
            }
        });
    }
}

async function initPage() {
    setupAboutTabs();

    profileModal = createProfileModal({
        overlayId: 'modal-overlay',
        contentId: 'modal-content',
        bodyId: 'modal-body',
        closeBtnId: 'modal-close-btn'
    });

    try {
        const response = await fetch('../data/about_data.json', { cache: 'no-store' });
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        aboutData = await response.json();
        allPeopleData = buildPeopleIndex(aboutData);

        renderAboutSection(aboutData);
        renderVisionMissionValues({
            visionEl: document.getElementById('about-vision-card'),
            missionEl: document.getElementById('about-mission-card'),
            valuesEl: document.getElementById('about-values-grid')
        }, aboutData);
        if (document.getElementById('about-board-grid')) {
            renderBoardSection();
        }
        renderCommitteesGrid(document.getElementById('about-committees-grid'), aboutData.committees || []);
        if (document.getElementById('contributors-container')) {
            renderContributorsSection();
        }
        if (document.getElementById('experts-container')) {
            populateExpertsRoleFilter();
            bindExpertFilters();
            renderExpertsSection();
        }
        aboutTabsController?.reposition();
    } catch (error) {
        console.error('Failed to fetch about data:', error);
        const boardGrid = document.getElementById('about-board-grid');
        if (boardGrid) {
            boardGrid.innerHTML = `
                <div class="col-span-full bg-b-surface border border-b-border rounded-2xl p-8 text-center">
                    <p class="text-sm font-semibold text-white mb-1">Unable to load community data</p>
                    <p class="text-xs text-b-muted">Please check your connection and reload the page.</p>
                </div>
            `;
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initCircuitBackdrop();
    initMobileMenu();
    initMobileDock();
    initPage();
    const yearEl = document.getElementById('current-year');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());
});