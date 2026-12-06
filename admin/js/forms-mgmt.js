// admin/js/forms-mgmt.js
// ZDC Admin Control Center — Dynamic Forms Studio & Responses Analytics Hub

import { supabase } from '../../js/supabase-config.js';
import {
    FIELD_TYPES,
    CONDITION_OPERATORS,
    PRESET_FORM_ICONS,
    ZDC_DEFAULT_ICON_PATH,
    getOperatorsForFieldType,
    getConditionValueInputMode,
    escapeHtml,
    generateId,
    slugifyFormTitle,
    sanitizeSlug,
    createDefaultHeaderConfig,
    createDefaultField,
    createDefaultSection,
    createDefaultFormDraft,
    normalizeFormSchema,
    getAllFieldsFromSchema,
    validateFormDraft,
    filterSubmissions,
    computeQuestionAnalytics,
    buildExportDataset,
    getAvailableExportColumns,
    resolveSubmissionContact,
    getEmailMergeTags,
    interpolateEmailTemplate,
    buildZdcBrandedEmailHtml,
    normalizeWhatsAppPhone,
    buildWhatsAppDirectUrl,
    formatSubmissionForCopy,
    formatMultipleSubmissionsForCopy,
    formatAnswerDisplay
} from '../../js/forms-core.js?v=2.10.2';
import { mountFormRenderer } from '../../js/form-renderer.js?v=2.10.0';

const state = {
    view: 'directory', // 'directory' | 'studio' | 'responses'
    studioTab: 'builder', // 'builder' | 'access' | 'preview'
    responsesTab: 'grid', // 'grid' | 'analytics'
    forms: [],
    submissionsCounts: {},
    loadingForms: false,
    schemaMissing: false,

    // Directory filters
    dirSearch: '',
    dirStatus: 'all',
    dirAccess: 'all',

    // Studio state
    draft: createDefaultFormDraft(),
    activeSectionIndex: 0,
    expandedFieldId: null,
    savingForm: false,
    uploadingMedia: false,
    slugManuallyEdited: false,

    // Responses hub state
    selectedForm: null,
    submissions: [],
    loadingSubmissions: false,
    selectedSubmissionIds: new Set(),
    inspectingSubmission: null,
    exportModal: null,
    emailModal: null,
    whatsappModal: null,
    whatsappSentIds: new Set(),
    chartInstances: [],
    respFilters: {
        search: '',
        reviewStatus: 'all',
        role: 'all',
        dateFrom: '',
        dateTo: '',
        fieldId: '',
        fieldValue: ''
    }
};

function notify(msg, type = 'success') {
    if (typeof window.showToast === 'function') {
        window.showToast(msg, type);
    }
}

async function confirmDialog(title, message) {
    if (typeof window.showConfirmModal === 'function') {
        return new Promise((resolve) => {
            window.showConfirmModal(title, message, () => resolve(true));
        });
    }
    return true;
}

function getFormShareUrl(slug) {
    const clean = sanitizeSlug(slug || '');
    const base = window.location.origin;
    return `${base}/form.html?slug=${encodeURIComponent(clean)}`;
}

async function copyText(text, successMsg = 'Link copied to clipboard') {
    try {
        await navigator.clipboard.writeText(text);
        notify(successMsg, 'success');
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        notify(successMsg, 'success');
    }
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = (err) => reject(err);
        reader.readAsDataURL(file);
    });
}

async function uploadFormMediaAsset(file, folder = 'assets') {
    if (!file) return null;
    if (file.size > 8 * 1024 * 1024) {
        notify('Image size must be under 8 MB.', 'error');
        return null;
    }
    state.uploadingMedia = true;
    try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `builder_${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safeName}`;
        const { data, error } = await supabase.storage
            .from('form-uploads')
            .upload(path, file, { upsert: false });

        if (!error && data?.path) {
            const { data: urlData } = supabase.storage.from('form-uploads').getPublicUrl(data.path);
            if (urlData?.publicUrl) {
                notify('Image uploaded', 'success');
                return urlData.publicUrl;
            }
        }
        // Fallback to Data URL if bucket isn't provisioned yet or offline
        const dataUrl = await readFileAsDataUrl(file);
        notify('Image attached', 'success');
        return dataUrl;
    } catch {
        try {
            const dataUrl = await readFileAsDataUrl(file);
            notify('Image attached', 'success');
            return dataUrl;
        } catch (readErr) {
            notify(`Failed to attach image: ${readErr.message || readErr}`, 'error');
            return null;
        }
    } finally {
        state.uploadingMedia = false;
    }
}

function destroyAnalyticsCharts() {
    state.chartInstances.forEach((inst) => {
        try { inst.destroy(); } catch {}
    });
    state.chartInstances = [];
}

function getRoot() {
    return document.getElementById('forms-mgmt-root');
}

// ============================================================================
// DATA FETCHING (SUPABASE)
// ============================================================================
async function fetchFormsDirectory() {
    state.loadingForms = true;
    state.schemaMissing = false;
    render();

    try {
        const { data: formsData, error: formsErr } = await supabase
            .from('forms')
            .select('*')
            .order('updated_at', { ascending: false });

        if (formsErr) {
            if (
                formsErr.code === '42P01' ||
                String(formsErr.message || '').includes('does not exist') ||
                String(formsErr.message || '').includes('schema cache')
            ) {
                state.schemaMissing = true;
                state.forms = [];
                state.loadingForms = false;
                render();
                return;
            }
            throw formsErr;
        }

        state.forms = formsData || [];

        const { data: subCountsData } = await supabase
            .from('form_submissions')
            .select('form_id, review_status');

        const countMap = {};
        (subCountsData || []).forEach((row) => {
            if (!countMap[row.form_id]) {
                countMap[row.form_id] = { total: 0, pending: 0, accepted: 0, rejected: 0 };
            }
            countMap[row.form_id].total += 1;
            const st = row.review_status || 'pending';
            if (countMap[row.form_id][st] !== undefined) {
                countMap[row.form_id][st] += 1;
            }
        });
        state.submissionsCounts = countMap;
    } catch (err) {
        console.error('Error loading forms:', err);
        notify(`Failed to load forms: ${err.message || err}`, 'error');
    } finally {
        state.loadingForms = false;
        render();
    }
}

async function fetchFormSubmissions(formId) {
    state.loadingSubmissions = true;
    state.selectedSubmissionIds.clear();
    render();

    try {
        const { data, error } = await supabase
            .from('form_submissions')
            .select('*')
            .eq('form_id', formId)
            .order('submitted_at', { ascending: false });

        if (error) throw error;
        state.submissions = data || [];
    } catch (err) {
        console.error('Error fetching form submissions:', err);
        notify(`Failed to load responses: ${err.message || err}`, 'error');
        state.submissions = [];
    } finally {
        state.loadingSubmissions = false;
        render();
    }
}

// ============================================================================
// VIEWPORT MODAL PORTAL & EXTERNAL LINK HELPERS
// ============================================================================
function getOrCreateFormsModalPortal() {
    let portal = document.getElementById('forms-mgmt-modal-portal');
    if (!portal) {
        portal = document.createElement('div');
        portal.id = 'forms-mgmt-modal-portal';
        document.body.appendChild(portal);
    }
    return portal;
}

function clearFormsModalPortal() {
    const portal = document.getElementById('forms-mgmt-modal-portal');
    if (portal) portal.innerHTML = '';
    document.body.style.overflow = '';
}

function openExternalUrl(url) {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
}

let formsEscapeBound = false;
function ensureFormsEscapeListener() {
    if (formsEscapeBound) return;
    formsEscapeBound = true;
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (state.whatsappModal?.open) {
            state.whatsappModal = null;
            render();
        } else if (state.emailModal?.open && !state.emailModal.sending) {
            state.emailModal = null;
            render();
        } else if (state.exportModal?.open) {
            state.exportModal = null;
            render();
        } else if (state.inspectingSubmission) {
            state.inspectingSubmission = null;
            render();
        }
    });
}

// ============================================================================
// MAIN RENDERER
// ============================================================================
function render() {
    const root = getRoot();
    if (!root) return;

    destroyAnalyticsCharts();
    ensureFormsEscapeListener();

    if (state.view !== 'responses') {
        clearFormsModalPortal();
    }

    if (state.view === 'directory') {
        renderDirectory(root);
    } else if (state.view === 'studio') {
        renderStudio(root);
    } else if (state.view === 'responses') {
        renderResponsesHub(root);
    }
}

// ============================================================================
// VIEW 1: FORMS DIRECTORY
// ============================================================================
function renderDirectory(root) {
    const filteredForms = state.forms.filter((f) => {
        const q = state.dirSearch.trim().toLowerCase();
        if (q) {
            const hay = `${f.title || ''} ${f.slug || ''} ${f.description || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        if (state.dirStatus !== 'all' && f.status !== state.dirStatus) return false;
        if (state.dirAccess !== 'all' && f.access_mode !== state.dirAccess) return false;
        return true;
    });

    const totalForms = state.forms.length;
    const publishedCount = state.forms.filter((f) => f.status === 'published').length;
    const totalResponses = Object.values(state.submissionsCounts).reduce((acc, c) => acc + c.total, 0);
    const pendingReviews = Object.values(state.submissionsCounts).reduce((acc, c) => acc + c.pending, 0);

    root.innerHTML = `
        <div class="space-y-3 sm:space-y-5">
            <!-- Compact Header -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 sm:p-5 flex items-center justify-between gap-2.5">
                <div class="min-w-0 flex-1">
                    <div class="hidden sm:flex items-center gap-2 text-[11px] text-[#8E8E8E] mb-0.5">
                        <span>Admin Control</span>
                        <span aria-hidden="true">·</span>
                        <span>Dynamic Forms &amp; Surveys</span>
                    </div>
                    <h2 class="text-sm sm:text-2xl font-extrabold text-[#EFECE6] font-display tracking-tight truncate">
                        <span class="sm:hidden">Forms &amp; Surveys</span>
                        <span class="hidden sm:inline">Forms &amp; Data Collection</span>
                    </h2>
                    <p class="text-[11px] sm:text-xs text-[#8E8E8E] truncate">
                        <span class="sm:hidden">Create &amp; manage custom forms</span>
                        <span class="hidden sm:inline">Manage custom forms, access links &amp; collected responses.</span>
                    </p>
                </div>
                <div class="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                    <button type="button" id="btn-forms-refresh" class="px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors whitespace-nowrap inline-flex items-center gap-1.5" title="Refresh forms">
                        <i class="fas fa-sync-alt text-[10px] sm:text-xs ${state.loadingForms ? 'fa-spin' : ''}"></i>
                        <span>Refresh</span>
                    </button>
                    <button type="button" id="btn-create-new-form" class="px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-[11px] sm:text-xs font-extrabold hover:bg-white transition-colors whitespace-nowrap inline-flex items-center gap-1.5">
                        <i class="fas fa-plus text-[10px] sm:text-xs"></i>
                        <span>New Form</span>
                    </button>
                </div>
            </div>

            ${state.schemaMissing ? `
                <div class="bg-[#161616] border border-[#D97706]/40 rounded-2xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div class="space-y-1">
                        <h3 class="text-xs sm:text-sm font-bold text-[#D97706] flex items-center gap-2">
                            <i class="fas fa-database"></i>Supabase Forms Schema Required
                        </h3>
                        <p class="text-[11px] sm:text-xs text-[#8E8E8E]">Run <code class="font-mono text-[#EFECE6]">docs/create_forms_schema.sql</code> in Supabase SQL Editor to enable form storage and RLS.</p>
                    </div>
                    <button type="button" id="btn-copy-sql-path" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap shrink-0 self-start sm:self-auto">
                        <i class="fas fa-copy mr-1.5"></i>Copy SQL Path
                    </button>
                </div>
            ` : ''}

            <!-- Compact 4-Column KPI Strip -->
            <div class="grid grid-cols-4 gap-2 sm:gap-4">
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Forms</span>
                        <span class="hidden sm:inline">Total Forms</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#EFECE6] font-mono tabular-nums mt-0.5">${totalForms}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Active</span>
                        <span class="hidden sm:inline">Published &amp; Active</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#16A34A] font-mono tabular-nums mt-0.5">${publishedCount}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Responses</span>
                        <span class="hidden sm:inline">Total Responses</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#EFECE6] font-mono tabular-nums mt-0.5">${totalResponses}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Pending</span>
                        <span class="hidden sm:inline">Pending Review</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-0.5">${pendingReviews}</p>
                </div>
            </div>

            <!-- Compact Filter Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-2.5 sm:p-3.5 flex flex-col md:flex-row items-stretch md:items-center gap-2 sm:gap-3">
                <div class="relative flex-1">
                    <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[#5A5A5A] text-xs"></i>
                    <input id="forms-dir-search" type="text" value="${escapeHtml(state.dirSearch)}" placeholder="Search forms by title, slug, or description..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl pl-8 pr-3 py-1.5 sm:py-2 text-xs text-[#EFECE6] placeholder-[#5A5A5A] focus:border-[#EFECE6] outline-none">
                </div>
                <div class="grid grid-cols-2 md:flex items-center gap-2 sm:gap-2.5 shrink-0">
                    <select id="forms-dir-status" class="w-full md:w-auto bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none cursor-pointer">
                        <option value="all" ${state.dirStatus === 'all' ? 'selected' : ''}>Status: All</option>
                        <option value="published" ${state.dirStatus === 'published' ? 'selected' : ''}>Published</option>
                        <option value="draft" ${state.dirStatus === 'draft' ? 'selected' : ''}>Draft</option>
                        <option value="closed" ${state.dirStatus === 'closed' ? 'selected' : ''}>Closed</option>
                        <option value="archived" ${state.dirStatus === 'archived' ? 'selected' : ''}>Archived</option>
                    </select>
                    <select id="forms-dir-access" class="w-full md:w-auto bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none cursor-pointer">
                        <option value="all" ${state.dirAccess === 'all' ? 'selected' : ''}>Access: All</option>
                        <option value="public" ${state.dirAccess === 'public' ? 'selected' : ''}>Public Link</option>
                        <option value="authenticated" ${state.dirAccess === 'authenticated' ? 'selected' : ''}>Signed-in</option>
                        <option value="roles" ${state.dirAccess === 'roles' ? 'selected' : ''}>Role-Based</option>
                    </select>
                </div>
            </div>

            <!-- Forms List (Mobile Cards + Desktop Table) -->
            ${state.loadingForms ? renderFormsSkeleton() : filteredForms.length === 0 ? `
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-8 sm:p-12 text-center space-y-3">
                    <div class="w-11 h-11 mx-auto rounded-2xl bg-[#222222] border border-[#2E2E2E] flex items-center justify-center text-[#8E8E8E]">
                        <i class="fas fa-clipboard-list text-lg"></i>
                    </div>
                    <div class="space-y-1">
                        <h3 class="text-sm sm:text-base font-bold text-[#EFECE6]">${state.forms.length === 0 ? 'No Forms Created Yet' : 'No Forms Match Your Filter'}</h3>
                        <p class="text-xs text-[#8E8E8E]">Create a custom form or survey with unlimited fields, conditional logic, and role-based links.</p>
                    </div>
                    <button type="button" id="btn-empty-create-form" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors">
                        <i class="fas fa-plus mr-1.5"></i>Create First Form
                    </button>
                </div>
            ` : `
                <!-- Mobile Card List -->
                <div class="md:hidden space-y-2.5">
                    ${filteredForms.map((f) => renderFormDirectoryCard(f)).join('')}
                </div>

                <!-- Desktop Table View -->
                <div class="hidden md:block bg-[#161616] border border-[#2E2E2E] rounded-2xl overflow-hidden">
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead class="bg-[#0D0D0D] border-b border-[#2E2E2E] text-[11px] font-bold text-[#8E8E8E]">
                                <tr>
                                    <th class="py-3 px-4">Form</th>
                                    <th class="py-3 px-4">Access Scope</th>
                                    <th class="py-3 px-4">Status</th>
                                    <th class="py-3 px-4 text-right">Responses</th>
                                    <th class="py-3 px-4">Share Link</th>
                                    <th class="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-[#2E2E2E] text-xs">
                                ${filteredForms.map((f) => renderFormDirectoryRow(f)).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            `}
        </div>
    `;

    bindDirectoryEvents(root);
}

function renderFormsSkeleton() {
    return `
        <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 space-y-2.5">
            ${[1, 2, 3].map(() => `<div class="h-12 bg-[#222222] rounded-xl animate-pulse"></div>`).join('')}
        </div>
    `;
}

function getFormDirectoryMeta(form) {
    const counts = state.submissionsCounts[form.id] || { total: 0, pending: 0 };
    const fieldsCount = getAllFieldsFromSchema(form.schema_json).length;
    const sectionsCount = normalizeFormSchema(form.schema_json).sections.length;
    const shareUrl = getFormShareUrl(form.slug);

    const statusMeta = {
        published: { text: 'Published', cls: 'text-[#16A34A]', icon: 'fa-check-circle' },
        draft: { text: 'Draft', cls: 'text-[#D97706]', icon: 'fa-pen' },
        closed: { text: 'Closed', cls: 'text-[#DC2626]', icon: 'fa-lock' },
        archived: { text: 'Archived', cls: 'text-[#8E8E8E]', icon: 'fa-archive' }
    }[form.status] || { text: form.status, cls: 'text-[#8E8E8E]', icon: 'fa-circle' };

    const accessSummary = form.access_mode === 'public'
        ? 'Anyone with link'
        : form.access_mode === 'authenticated'
            ? 'All signed-in users'
            : (form.allowed_roles || []).map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join(', ') || 'Restricted';

    return { counts, fieldsCount, sectionsCount, shareUrl, statusMeta, accessSummary };
}

function renderFormDirectoryCard(form) {
    const { counts, fieldsCount, sectionsCount, shareUrl, statusMeta, accessSummary } = getFormDirectoryMeta(form);

    return `
        <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 space-y-2.5">
            <!-- Top Row: Title & Status -->
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                    <h3 class="font-bold text-[#EFECE6] text-sm leading-snug truncate">${escapeHtml(form.title)}</h3>
                    <p class="text-[11px] text-[#8E8E8E] mt-0.5 truncate">
                        ${sectionsCount} ${sectionsCount === 1 ? 'sec' : 'secs'} · ${fieldsCount} ${fieldsCount === 1 ? 'field' : 'fields'} · ${escapeHtml(accessSummary)}
                    </p>
                </div>
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0D0D0D] border border-[#2E2E2E] text-[10px] font-bold shrink-0 ${statusMeta.cls}">
                    <i class="fas ${statusMeta.icon} text-[9px]"></i>${statusMeta.text}
                </span>
            </div>

            <!-- Middle Row: Responses Count + Share Link + Quick Copy/Open -->
            <div class="flex items-center gap-1.5">
                <div class="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-[11px] shrink-0">
                    <span class="text-[#8E8E8E]">Resp:</span>
                    <span class="font-mono font-bold text-[#EFECE6] tabular-nums">${counts.total}${form.max_responses ? `/${form.max_responses}` : ''}</span>
                    ${counts.pending > 0 ? `<span class="text-[10px] font-mono text-[#D97706]">(${counts.pending})</span>` : ''}
                </div>
                <code class="flex-1 min-w-0 text-[10px] font-mono text-[#8E8E8E] bg-[#0D0D0D] border border-[#2E2E2E] px-2.5 py-1.5 rounded-xl truncate">/form.html?slug=${escapeHtml(form.slug)}</code>
                <button type="button" data-copy-form-url="${escapeHtml(shareUrl)}" class="w-7 h-7 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" title="Copy share link" aria-label="Copy link for ${escapeHtml(form.title)}">
                    <i class="fas fa-copy text-[10px]"></i>
                </button>
                <a href="../../form.html?slug=${encodeURIComponent(form.slug)}" target="_blank" rel="noopener noreferrer" class="w-7 h-7 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" title="Open form" aria-label="Open ${escapeHtml(form.title)}">
                    <i class="fas fa-external-link-alt text-[10px]"></i>
                </a>
            </div>

            <!-- Bottom Actions Bar -->
            <div class="flex items-center gap-1.5 pt-2 border-t border-[#2E2E2E]">
                <button type="button" data-open-responses="${form.id}" class="flex-1 py-1.5 px-2.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                    <i class="fas fa-table text-[10px]"></i>
                    <span>Responses</span>
                </button>
                <button type="button" data-edit-form="${form.id}" class="flex-1 py-1.5 px-2.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                    <i class="fas fa-pen text-[10px]"></i>
                    <span>Edit</span>
                </button>
                <button type="button" data-duplicate-form="${form.id}" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center shrink-0" title="Duplicate form" aria-label="Duplicate ${escapeHtml(form.title)}">
                    <i class="fas fa-clone text-xs"></i>
                </button>
                <button type="button" data-toggle-status="${form.id}" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center shrink-0" title="${form.status === 'published' ? 'Close form' : 'Publish form'}" aria-label="Toggle status for ${escapeHtml(form.title)}">
                    <i class="fas ${form.status === 'published' ? 'fa-pause' : 'fa-play'} text-xs"></i>
                </button>
                <button type="button" data-delete-form="${form.id}" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#DC2626] hover:border-[#DC2626]/40 flex items-center justify-center shrink-0" title="Delete form" aria-label="Delete ${escapeHtml(form.title)}">
                    <i class="fas fa-trash text-xs"></i>
                </button>
            </div>
        </div>
    `;
}

function renderFormDirectoryRow(form) {
    const { counts, fieldsCount, sectionsCount, shareUrl, statusMeta, accessSummary } = getFormDirectoryMeta(form);

    return `
        <tr class="hover:bg-[#222222]/50 transition-colors">
            <td class="py-3.5 px-4 max-w-[280px]">
                <p class="font-bold text-[#EFECE6] text-sm truncate">${escapeHtml(form.title)}</p>
                <p class="text-[11px] text-[#8E8E8E] mt-0.5 truncate">
                    ${sectionsCount} ${sectionsCount === 1 ? 'section' : 'sections'} · ${fieldsCount} ${fieldsCount === 1 ? 'field' : 'fields'}${form.ends_at ? ` · Ends ${new Date(form.ends_at).toLocaleDateString('en-GB')}` : ''}
                </p>
            </td>
            <td class="py-3.5 px-4 text-[#EFECE6]">
                <span>${escapeHtml(accessSummary)}</span>
                <span class="block text-[11px] text-[#8E8E8E]">${form.single_submission ? '1 response / user' : 'Multiple responses'}${form.allow_edit_after_submit ? ' · Editable' : ''}</span>
            </td>
            <td class="py-3.5 px-4">
                <span class="inline-flex items-center gap-1.5 font-semibold ${statusMeta.cls}">
                    <i class="fas ${statusMeta.icon} text-[11px]"></i>${statusMeta.text}
                </span>
            </td>
            <td class="py-3.5 px-4 text-right font-mono tabular-nums">
                <span class="text-sm font-bold text-[#EFECE6]">${counts.total}</span>
                ${form.max_responses ? `<span class="text-[#8E8E8E]"> / ${form.max_responses}</span>` : ''}
                ${counts.pending > 0 ? `<span class="block text-[10px] text-[#D97706]">${counts.pending} pending</span>` : ''}
            </td>
            <td class="py-3.5 px-4">
                <div class="flex items-center gap-1.5">
                    <code class="text-[11px] font-mono text-[#8E8E8E] bg-[#0D0D0D] border border-[#2E2E2E] px-2 py-1 rounded-lg max-w-[160px] truncate">/form.html?slug=${escapeHtml(form.slug)}</code>
                    <button type="button" data-copy-form-url="${escapeHtml(shareUrl)}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40" title="Copy share link" aria-label="Copy link for ${escapeHtml(form.title)}">
                        <i class="fas fa-copy text-[11px]"></i>
                    </button>
                    <a href="../../form.html?slug=${encodeURIComponent(form.slug)}" target="_blank" rel="noopener noreferrer" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40" title="Open form" aria-label="Open ${escapeHtml(form.title)}">
                        <i class="fas fa-external-link-alt text-[11px]"></i>
                    </a>
                </div>
            </td>
            <td class="py-3.5 px-4 text-right">
                <div class="inline-flex items-center justify-end gap-1.5">
                    <button type="button" data-open-responses="${form.id}" class="px-2.5 py-1.5 rounded-lg bg-[#EFECE6] text-[#0D0D0D] font-bold hover:bg-white whitespace-nowrap" title="View & analyze responses">
                        <i class="fas fa-table mr-1"></i>Responses
                    </button>
                    <button type="button" data-edit-form="${form.id}" class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 font-semibold whitespace-nowrap" title="Edit form">
                        Edit
                    </button>
                    <button type="button" data-duplicate-form="${form.id}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6]" title="Duplicate form" aria-label="Duplicate ${escapeHtml(form.title)}">
                        <i class="fas fa-clone text-xs"></i>
                    </button>
                    <button type="button" data-toggle-status="${form.id}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6]" title="${form.status === 'published' ? 'Close form' : 'Publish form'}" aria-label="Toggle status for ${escapeHtml(form.title)}">
                        <i class="fas ${form.status === 'published' ? 'fa-pause' : 'fa-play'} text-xs"></i>
                    </button>
                    <button type="button" data-delete-form="${form.id}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#DC2626] hover:border-[#DC2626]/40" title="Delete form" aria-label="Delete ${escapeHtml(form.title)}">
                        <i class="fas fa-trash text-xs"></i>
                    </button>
                </div>
            </td>
        </tr>
    `;
}

function bindDirectoryEvents(root) {
    root.querySelector('#btn-forms-refresh')?.addEventListener('click', () => fetchFormsDirectory());

    const startNewForm = () => {
        state.draft = createDefaultFormDraft();
        state.activeSectionIndex = 0;
        state.expandedFieldId = state.draft.schema_json.sections[0]?.fields[0]?.id || null;
        state.slugManuallyEdited = false;
        state.studioTab = 'builder';
        state.view = 'studio';
        render();
    };
    root.querySelector('#btn-create-new-form')?.addEventListener('click', startNewForm);
    root.querySelector('#btn-empty-create-form')?.addEventListener('click', startNewForm);

    root.querySelector('#btn-copy-sql-path')?.addEventListener('click', () => {
        copyText('docs/create_forms_schema.sql', 'Migration file path copied');
    });

    root.querySelector('#forms-dir-search')?.addEventListener('input', (e) => {
        state.dirSearch = e.target.value;
        render();
        const input = getRoot()?.querySelector('#forms-dir-search');
        if (input) {
            input.focus();
            input.setSelectionRange(state.dirSearch.length, state.dirSearch.length);
        }
    });

    root.querySelector('#forms-dir-status')?.addEventListener('change', (e) => {
        state.dirStatus = e.target.value;
        render();
    });

    root.querySelector('#forms-dir-access')?.addEventListener('change', (e) => {
        state.dirAccess = e.target.value;
        render();
    });

    root.querySelectorAll('[data-copy-form-url]').forEach((btn) => {
        btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-form-url')));
    });

    root.querySelectorAll('[data-edit-form]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-edit-form'));
            if (!form) return;
            state.draft = {
                ...JSON.parse(JSON.stringify(form)),
                schema_json: normalizeFormSchema(form.schema_json)
            };
            state.activeSectionIndex = 0;
            state.expandedFieldId = state.draft.schema_json.sections[0]?.fields[0]?.id || null;
            state.slugManuallyEdited = true;
            state.studioTab = 'builder';
            state.view = 'studio';
            render();
        });
    });

    root.querySelectorAll('[data-open-responses]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-open-responses'));
            if (!form) return;
            state.selectedForm = { ...form, schema_json: normalizeFormSchema(form.schema_json) };
            state.respFilters = {
                search: '',
                reviewStatus: 'all',
                role: 'all',
                dateFrom: '',
                dateTo: '',
                fieldId: '',
                fieldValue: ''
            };
            state.responsesTab = 'grid';
            state.view = 'responses';
            fetchFormSubmissions(form.id);
        });
    });

    root.querySelectorAll('[data-duplicate-form]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const src = state.forms.find((f) => f.id === btn.getAttribute('data-duplicate-form'));
            if (!src) return;
            const copyPayload = {
                title: `${src.title} (Copy)`,
                slug: `${sanitizeSlug(src.slug)}-copy-${Math.random().toString(36).slice(2, 5)}`,
                description: src.description || '',
                status: 'draft',
                access_mode: src.access_mode || 'public',
                allowed_roles: src.allowed_roles || [],
                require_profile_autofill: Boolean(src.require_profile_autofill),
                single_submission: Boolean(src.single_submission),
                allow_edit_after_submit: Boolean(src.allow_edit_after_submit),
                max_responses: src.max_responses || null,
                starts_at: src.starts_at || null,
                ends_at: src.ends_at || null,
                notify_on_submit: Boolean(src.notify_on_submit),
                confirmation_message: src.confirmation_message || 'Thank you! Your response has been recorded.',
                schema_json: normalizeFormSchema(src.schema_json),
                schema_version: 1
            };
            const { error } = await supabase.from('forms').insert([copyPayload]);
            if (error) {
                notify(`Could not duplicate form: ${error.message}`, 'error');
                return;
            }
            notify('Form duplicated as draft', 'success');
            await fetchFormsDirectory();
        });
    });

    root.querySelectorAll('[data-toggle-status]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-toggle-status'));
            if (!form) return;
            const nextStatus = form.status === 'published' ? 'closed' : 'published';
            const { error } = await supabase
                .from('forms')
                .update({ status: nextStatus, updated_at: new Date().toISOString() })
                .eq('id', form.id);
            if (error) {
                notify(`Failed to update status: ${error.message}`, 'error');
                return;
            }
            notify(`Form is now ${nextStatus}`, 'success');
            await fetchFormsDirectory();
        });
    });

    root.querySelectorAll('[data-delete-form]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-delete-form'));
            if (!form) return;
            const ok = await confirmDialog('Delete Form', `Permanently delete "${form.title}" and all of its collected responses?`);
            if (!ok) return;
            const { error } = await supabase.from('forms').delete().eq('id', form.id);
            if (error) {
                notify(`Delete failed: ${error.message}`, 'error');
                return;
            }
            notify('Form deleted', 'success');
            await fetchFormsDirectory();
        });
    });
}

// ============================================================================
// VIEW 2: FORM STUDIO (BUILDER / ACCESS & RULES / PREVIEW)
// ============================================================================
function renderStudio(root) {
    const draft = state.draft;
    draft.schema_json = normalizeFormSchema(draft.schema_json);
    const shareUrl = getFormShareUrl(draft.slug);

    root.innerHTML = `
        <div class="space-y-3.5 sm:space-y-5">
            <!-- Studio Top Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 sm:p-5 space-y-2.5 lg:space-y-0 lg:flex lg:items-center lg:justify-between gap-3">
                <div class="flex items-center justify-between gap-2 min-w-0">
                    <div class="flex items-center gap-2.5 min-w-0 flex-1">
                        <button type="button" id="btn-studio-back" class="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" aria-label="Back to forms list">
                            <i class="fas fa-arrow-left text-xs"></i>
                        </button>
                        <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-[#8E8E8E]">
                                <span>${draft.id ? 'Edit Form' : 'New Form'}</span>
                                <span aria-hidden="true">·</span>
                                <span class="font-mono uppercase">${escapeHtml(draft.status)}</span>
                            </div>
                            <h2 class="text-sm sm:text-xl font-extrabold text-[#EFECE6] font-display truncate">${escapeHtml(draft.title || 'Untitled Form')}</h2>
                        </div>
                    </div>

                    <div class="flex items-center gap-1.5 sm:gap-2 shrink-0 lg:hidden">
                        <button type="button" data-save-draft-btn ${state.savingForm ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors whitespace-nowrap">
                            <i class="fas fa-save mr-1"></i>Draft
                        </button>
                        <button type="button" data-publish-form-btn ${state.savingForm ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-[11px] font-extrabold hover:bg-white transition-colors whitespace-nowrap">
                            ${state.savingForm ? '<i class="fas fa-spinner fa-spin mr-1"></i>...' : '<i class="fas fa-rocket mr-1"></i>Publish'}
                        </button>
                    </div>
                </div>

                <div class="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 shrink-0">
                    <div class="grid grid-cols-3 w-full lg:w-auto lg:inline-flex items-center gap-1 p-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl">
                        ${['builder', 'access', 'preview'].map((tab) => {
                            const labels = { builder: '1. Builder', access: '2. Access & Rules', preview: '3. Preview' };
                            const active = state.studioTab === tab;
                            return `
                                <button type="button" data-studio-tab="${tab}" class="px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap text-center ${active ? 'bg-[#EFECE6] text-[#0D0D0D]' : 'text-[#8E8E8E] hover:text-[#EFECE6]'}">
                                    ${labels[tab]}
                                </button>
                            `;
                        }).join('')}
                    </div>

                    <div class="hidden lg:flex items-center gap-2">
                        <button type="button" id="btn-save-draft" data-save-draft-btn ${state.savingForm ? 'disabled' : ''} class="px-3.5 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors whitespace-nowrap">
                            <i class="fas fa-save mr-1.5"></i>Save Draft
                        </button>
                        <button type="button" id="btn-publish-form" data-publish-form-btn ${state.savingForm ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors whitespace-nowrap">
                            ${state.savingForm ? '<i class="fas fa-spinner fa-spin mr-1.5"></i>Saving...' : '<i class="fas fa-rocket mr-1.5"></i>Save &amp; Publish'}
                        </button>
                    </div>
                </div>
            </div>

            <!-- Studio Body -->
            ${state.studioTab === 'builder' ? renderStudioBuilder(draft) : ''}
            ${state.studioTab === 'access' ? renderStudioAccess(draft, shareUrl) : ''}
            ${state.studioTab === 'preview' ? renderStudioPreview(draft) : ''}
        </div>
    `;

    bindStudioEvents(root);
}

function renderHeaderBrandingControls(draft) {
    const hdr = draft.schema_json.header || createDefaultHeaderConfig();
    return `
        <div class="pt-4 border-t border-[#2E2E2E] space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h4 class="text-xs font-bold text-[#EFECE6] flex items-center gap-1.5">
                        <i class="fas fa-image text-[#8E8E8E]"></i>Header Cover Image &amp; Form Icon
                    </h4>
                    <p class="text-[11px] text-[#8E8E8E]">Customize the top banner image and display icon (or use the official ZDC icon directly).</p>
                </div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <!-- Header Cover Image -->
                <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-[11px] font-bold text-[#8E8E8E]">Header Cover Image</span>
                        ${hdr.cover_image_url ? `
                            <button type="button" id="btn-clear-header-cover" class="text-[11px] text-[#DC2626] hover:underline font-semibold">
                                <i class="fas fa-times mr-1"></i>Remove Cover
                            </button>
                        ` : ''}
                    </div>
                    ${hdr.cover_image_url ? `
                        <div class="w-full h-28 rounded-xl overflow-hidden border border-[#2E2E2E] bg-[#161616]">
                            <img src="${escapeHtml(hdr.cover_image_url)}" alt="Form cover" class="w-full h-full object-cover">
                        </div>
                    ` : ''}
                    <div class="flex items-center gap-2">
                        <input id="studio-header-cover-url" type="url" value="${escapeHtml(hdr.cover_image_url || '')}" placeholder="Paste image URL or upload..." class="flex-1 bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        <label for="studio-header-cover-file" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap shrink-0">
                            <i class="fas fa-upload mr-1"></i>Upload
                        </label>
                        <input id="studio-header-cover-file" type="file" accept="image/*" class="sr-only">
                    </div>
                </div>

                <!-- Header Icon / ZDC Logo -->
                <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                    <span class="block text-[11px] font-bold text-[#8E8E8E]">Form Icon / Emblem</span>
                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        ${[
                            { id: 'none', label: 'No Icon', icon: 'fa-ban' },
                            { id: 'zdc', label: 'ZDC Icon', isZdcImg: true },
                            { id: 'fontawesome', label: 'Preset Icon', icon: 'fa-icons' },
                            { id: 'custom', label: 'Custom Image', icon: 'fa-image' }
                        ].map((m) => `
                            <button type="button" data-header-icon-mode="${m.id}" class="px-2.5 py-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${hdr.icon_mode === m.id ? 'bg-[#222222] text-[#EFECE6] border-[#EFECE6]' : 'bg-[#161616] text-[#8E8E8E] border-[#2E2E2E] hover:text-[#EFECE6]'}">
                                ${m.isZdcImg
                                    ? `<img src="${ZDC_DEFAULT_ICON_PATH}" alt="" class="w-4 h-4 rounded object-contain border border-[#2E2E2E] bg-[#0D0D0D] shrink-0">`
                                    : `<i class="fas ${m.icon} text-[10px]"></i>`}
                                <span>${m.label}</span>
                            </button>
                        `).join('')}
                    </div>

                    ${hdr.icon_mode === 'zdc' ? `
                        <div class="flex items-center gap-3 p-2.5 rounded-lg bg-[#161616] border border-[#2E2E2E]">
                            <img src="${ZDC_DEFAULT_ICON_PATH}" alt="ZDC Icon" class="w-11 h-11 rounded-xl object-contain border border-[#2E2E2E] bg-[#0D0D0D] shrink-0">
                            <div class="text-xs">
                                <p class="font-bold text-[#EFECE6]">Official ZDC Badge Active</p>
                                <p class="text-[11px] text-[#8E8E8E]">Displayed prominently in the form header.</p>
                            </div>
                        </div>
                    ` : ''}

                    ${hdr.icon_mode === 'fontawesome' ? `
                        <div class="space-y-2">
                            <div class="flex flex-wrap gap-1.5">
                                ${PRESET_FORM_ICONS.map((ic) => {
                                    const active = (hdr.icon_value || 'fa-clipboard-list') === ic.id;
                                    return `
                                        <button type="button" data-pick-preset-icon="${ic.id}" title="${escapeHtml(ic.label)}" class="w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${active ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#8E8E8E] border-[#2E2E2E] hover:text-[#EFECE6]'}">
                                            <i class="fas ${ic.id} text-xs"></i>
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                            <input id="studio-header-fa-input" type="text" value="${escapeHtml(hdr.icon_value || 'fa-clipboard-list')}" placeholder="FontAwesome class (e.g. fa-microchip)" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs font-mono text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                        </div>
                    ` : ''}

                    ${hdr.icon_mode === 'custom' ? `
                        <div class="space-y-2">
                            <div class="flex items-center gap-2">
                                ${hdr.icon_value && (hdr.icon_value.startsWith('http') || hdr.icon_value.startsWith('/') || hdr.icon_value.startsWith('data:')) ? `
                                    <img src="${escapeHtml(hdr.icon_value)}" alt="Custom Icon" class="w-9 h-9 rounded-lg object-cover border border-[#2E2E2E] shrink-0">
                                ` : ''}
                                <input id="studio-header-custom-icon-url" type="url" value="${escapeHtml(hdr.icon_value?.startsWith('fa-') ? '' : (hdr.icon_value || ''))}" placeholder="Icon image URL or upload..." class="flex-1 bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                                <label for="studio-header-custom-icon-file" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap shrink-0">
                                    <i class="fas fa-upload mr-1"></i>Upload
                                </label>
                                <input id="studio-header-custom-icon-file" type="file" accept="image/*" class="sr-only">
                            </div>
                        </div>
                    ` : ''}
                </div>
            </div>
        </div>
    `;
}

function renderStudioBuilder(draft) {
    const sections = draft.schema_json.sections;
    if (state.activeSectionIndex >= sections.length) state.activeSectionIndex = Math.max(0, sections.length - 1);
    const activeSec = sections[state.activeSectionIndex];
    const allFields = getAllFieldsFromSchema(draft.schema_json);

    return `
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <!-- Main Builder Column -->
            <div class="xl:col-span-8 space-y-5">
                <!-- Form Metadata & Header Branding Card -->
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 sm:p-6 space-y-4">
                    <div>
                        <label for="studio-form-title" class="block text-xs font-bold text-[#8E8E8E] mb-1.5">Form Title *</label>
                        <input id="studio-form-title" type="text" value="${escapeHtml(draft.title)}" placeholder="e.g., ZDC Track Registration 2026" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-4 py-2.5 text-base font-bold text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                    </div>
                    <div>
                        <label for="studio-form-desc" class="block text-xs font-bold text-[#8E8E8E] mb-1.5">Form Description / Instructions</label>
                        <textarea id="studio-form-desc" rows="2" placeholder="Describe the purpose of this form or instructions for respondents..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-4 py-2.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none resize-y">${escapeHtml(draft.description || '')}</textarea>
                    </div>

                    ${renderHeaderBrandingControls(draft)}
                </div>

                <!-- Section Selector Bar -->
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="inline-flex flex-wrap items-center gap-1 p-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl">
                        ${sections.map((sec, idx) => `
                            <button type="button" data-select-section="${idx}" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${idx === state.activeSectionIndex ? 'bg-[#222222] text-[#EFECE6] border border-[#2E2E2E]' : 'text-[#8E8E8E] hover:text-[#EFECE6] border border-transparent'}">
                                Section ${idx + 1}: ${escapeHtml(sec.title)}
                            </button>
                        `).join('')}
                    </div>
                    <button type="button" id="btn-add-section" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap">
                        <i class="fas fa-layer-group mr-1.5"></i>Add Section
                    </button>
                </div>

                <!-- Active Section Card -->
                ${activeSec ? `
                    <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 sm:p-6 space-y-5">
                        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[#2E2E2E]">
                            <div class="flex-1 space-y-3">
                                <div class="flex items-center gap-2">
                                    <span class="text-xs font-mono text-[#8E8E8E]">Section ${state.activeSectionIndex + 1} of ${sections.length}</span>
                                </div>
                                <input id="studio-sec-title" type="text" value="${escapeHtml(activeSec.title)}" placeholder="Section title" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-sm font-bold text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                                <input id="studio-sec-desc" type="text" value="${escapeHtml(activeSec.description || '')}" placeholder="Optional section subtitle or helper note" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs text-[#8E8E8E] focus:border-[#EFECE6] outline-none">
                            </div>
                            ${sections.length > 1 ? `
                                <button type="button" id="btn-delete-section" class="px-3 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs text-[#DC2626] hover:border-[#DC2626]/40 whitespace-nowrap shrink-0">
                                    <i class="fas fa-trash mr-1"></i>Remove Section
                                </button>
                            ` : ''}
                        </div>

                        <!-- Fields List (Sortable) -->
                        <div id="builder-fields-list" class="space-y-3">
                            ${activeSec.fields.length === 0 ? `
                                <div class="p-8 text-center border border-dashed border-[#2E2E2E] rounded-xl text-xs text-[#8E8E8E]">
                                    No questions in this section yet. Click any field type on the right palette to add one.
                                </div>
                            ` : activeSec.fields.map((fld, fIdx) => renderBuilderFieldCard(fld, fIdx, activeSec.fields.length, allFields)).join('')}
                        </div>

                        <!-- Section Routing / Branching -->
                        ${sections.length > 1 ? renderSectionBranchingEditor(activeSec, sections, allFields) : ''}
                    </div>
                ` : ''}
            </div>

            <!-- Right Sticky Field Palette -->
            <aside class="xl:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 space-y-4 xl:sticky xl:top-4">
                <div class="space-y-1">
                    <h3 class="text-sm font-bold text-[#EFECE6]">Field Palette</h3>
                    <p class="text-xs text-[#8E8E8E]">Click any field type to insert it into Section ${state.activeSectionIndex + 1}.</p>
                </div>

                ${['Text', 'Choice', 'Date & Scale', 'Upload'].map((cat) => {
                    const items = FIELD_TYPES.filter((t) => t.category === cat);
                    return `
                        <div class="space-y-2">
                            <p class="text-[11px] font-bold text-[#8E8E8E]">${cat}</p>
                            <div class="grid grid-cols-2 gap-2">
                                ${items.map((t) => `
                                    <button type="button" data-add-field="${t.type}" class="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-xs font-semibold text-[#EFECE6] hover:border-[#EFECE6]/50 hover:bg-[#222222] transition-colors text-left">
                                        <i class="fas ${t.icon} text-[#8E8E8E] w-4 text-center shrink-0"></i>
                                        <span class="truncate">${t.label}</span>
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    `;
                }).join('')}
            </aside>
        </div>
    `;
}

function renderSmartConditionValueControl(fieldId, rIdx, rule, sourceField) {
    const mode = getConditionValueInputMode(sourceField, rule.operator);

    if (mode === 'none') {
        return `
            <div class="sm:col-span-4 px-3 py-1.5 rounded-lg bg-[#161616]/50 border border-[#2E2E2E] text-[11px] text-[#8E8E8E] italic">
                No value needed (${rule.operator === 'is_empty' ? 'checks if unanswered' : 'checks if answered'})
            </div>
        `;
    }

    if (mode === 'choice_single') {
        const opts = Array.isArray(sourceField?.options) ? sourceField.options : [];
        const currentVal = Array.isArray(rule.value) ? (rule.value[0] || '') : String(rule.value ?? '');
        return `
            <select data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6] cursor-pointer">
                <option value="">Select choice...</option>
                ${opts.map((opt) => `<option value="${escapeHtml(opt)}" ${currentVal === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
            </select>
        `;
    }

    if (mode === 'choice_multi') {
        const opts = Array.isArray(sourceField?.options) ? sourceField.options : [];
        const selectedArr = Array.isArray(rule.value)
            ? rule.value.map((x) => String(x))
            : String(rule.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        return `
            <div class="sm:col-span-12 mt-1 p-2.5 rounded-xl bg-[#161616] border border-[#2E2E2E] space-y-1.5">
                <span class="block text-[10px] font-bold text-[#8E8E8E]">
                    ${rule.operator === 'all_in_list' ? 'Respondent must check ALL of these choices:' : rule.operator === 'not_in_list' ? 'Respondent must NOT select any of these choices:' : 'Show question if respondent selects ANY of these choices:'}
                </span>
                <div class="flex flex-wrap gap-2">
                    ${opts.map((opt) => {
                        const checked = selectedArr.includes(opt);
                        return `
                            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${checked ? 'bg-[#222222] text-[#EFECE6] border-[#EFECE6]' : 'bg-[#0D0D0D] text-[#8E8E8E] border-[#2E2E2E] hover:text-[#EFECE6]'}">
                                <input type="checkbox" data-cond-multi-choice="${escapeHtml(fieldId)}" data-ridx="${rIdx}" value="${escapeHtml(opt)}" ${checked ? 'checked' : ''} class="w-3.5 h-3.5 accent-[#EFECE6]">
                                <span>${escapeHtml(opt)}</span>
                            </label>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    if (mode === 'scale_select') {
        const min = Number(sourceField?.validation?.min ?? 1);
        const max = Number(sourceField?.validation?.max ?? 5);
        const nums = [];
        for (let n = min; n <= max; n++) nums.push(n);
        const currentVal = String(rule.value ?? '');
        return `
            <select data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6] cursor-pointer">
                <option value="">Select rating/scale value...</option>
                ${nums.map((n) => `<option value="${n}" ${currentVal === String(n) ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
        `;
    }

    if (mode === 'date') {
        return `
            <input type="date" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    if (mode === 'time') {
        return `
            <input type="time" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    if (mode === 'datetime') {
        return `
            <input type="datetime-local" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    if (mode === 'number') {
        return `
            <input type="number" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" placeholder="Enter number..." class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    return `
        <input type="text" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" placeholder="Enter text value..." class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6]">
    `;
}

function renderBuilderFieldCard(field, idx, totalFields, allFields) {
    const isExpanded = state.expandedFieldId === field.id;
    const typeMeta = FIELD_TYPES.find((t) => t.type === field.type) || FIELD_TYPES[0];
    const priorFields = allFields.filter((f) => f.id !== field.id);
    const optImages = Array.isArray(field.option_images) ? field.option_images : [];

    return `
        <div class="bg-[#0D0D0D] border ${isExpanded ? 'border-[#EFECE6]/60' : 'border-[#2E2E2E]'} rounded-xl transition-colors" data-builder-field-id="${escapeHtml(field.id)}">
            <!-- Field Card Header -->
            <div class="p-3.5 flex items-center justify-between gap-3">
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                    <span class="field-drag-handle cursor-grab text-[#5A5A5A] hover:text-[#EFECE6] px-1" title="Drag to reorder">
                        <i class="fas fa-grip-vertical text-xs"></i>
                    </span>
                    <button type="button" data-toggle-expand-field="${escapeHtml(field.id)}" class="flex items-center gap-2.5 min-w-0 flex-1 text-left">
                        <i class="fas ${typeMeta.icon} text-xs text-[#8E8E8E] shrink-0"></i>
                        <span class="text-sm font-bold text-[#EFECE6] truncate">${escapeHtml(field.label)}</span>
                        <span class="text-[11px] text-[#8E8E8E] shrink-0">· ${typeMeta.label}${field.required ? ' · Required' : ''}${field.image_url ? ' · Image' : ''}${field.conditional_logic?.enabled ? ' · Conditional' : ''}</span>
                    </button>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    ${idx > 0 ? `<button type="button" data-move-field="${escapeHtml(field.id)}" data-dir="-1" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" title="Move up" aria-label="Move field up"><i class="fas fa-arrow-up text-[11px]"></i></button>` : ''}
                    ${idx < totalFields - 1 ? `<button type="button" data-move-field="${escapeHtml(field.id)}" data-dir="1" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" title="Move down" aria-label="Move field down"><i class="fas fa-arrow-down text-[11px]"></i></button>` : ''}
                    <button type="button" data-dup-field="${escapeHtml(field.id)}" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" title="Duplicate field" aria-label="Duplicate field"><i class="fas fa-clone text-[11px]"></i></button>
                    <button type="button" data-del-field="${escapeHtml(field.id)}" class="p-1.5 rounded-lg text-[#DC2626] hover:bg-[#222222]" title="Delete field" aria-label="Delete field"><i class="fas fa-trash text-[11px]"></i></button>
                    <button type="button" data-toggle-expand-field="${escapeHtml(field.id)}" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" aria-label="Configure field">
                        <i class="fas fa-chevron-${isExpanded ? 'up' : 'down'} text-[11px]"></i>
                    </button>
                </div>
            </div>

            ${isExpanded ? `
                <div class="p-4 pt-3 border-t border-[#2E2E2E] space-y-4">
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Question Label *</label>
                            <input type="text" data-fld-prop="${escapeHtml(field.id)}" data-prop="label" value="${escapeHtml(field.label)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Input Type</label>
                            <select data-fld-type="${escapeHtml(field.id)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none cursor-pointer">
                                ${FIELD_TYPES.map((t) => `<option value="${t.type}" ${t.type === field.type ? 'selected' : ''}>${t.label}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Placeholder</label>
                            <input type="text" data-fld-prop="${escapeHtml(field.id)}" data-prop="placeholder" value="${escapeHtml(field.placeholder || '')}" placeholder="Optional placeholder hint" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Helper Description</label>
                            <input type="text" data-fld-prop="${escapeHtml(field.id)}" data-prop="help_text" value="${escapeHtml(field.help_text || '')}" placeholder="Shown below question label" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        </div>
                    </div>

                    <!-- Question Image Attachment -->
                    <div class="p-3 rounded-xl bg-[#161616] border border-[#2E2E2E] space-y-2">
                        <div class="flex items-center justify-between">
                            <span class="text-[11px] font-bold text-[#8E8E8E]"><i class="fas fa-image mr-1.5"></i>Question Illustration / Image (Optional)</span>
                            ${field.image_url ? `
                                <button type="button" data-clear-fld-image="${escapeHtml(field.id)}" class="text-[11px] text-[#DC2626] hover:underline font-semibold">
                                    <i class="fas fa-times mr-1"></i>Remove Image
                                </button>
                            ` : ''}
                        </div>
                        ${field.image_url ? `
                            <div class="max-h-40 rounded-lg overflow-hidden border border-[#2E2E2E] bg-[#0D0D0D] inline-block">
                                <img src="${escapeHtml(field.image_url)}" alt="Question preview" class="max-h-40 w-auto object-contain">
                            </div>
                        ` : ''}
                        <div class="flex items-center gap-2">
                            <input type="url" data-fld-image-url="${escapeHtml(field.id)}" value="${escapeHtml(field.image_url || '')}" placeholder="Paste image URL or upload a diagram/photo..." class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                            <label class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap shrink-0">
                                <i class="fas fa-upload mr-1"></i>Upload Image
                                <input type="file" accept="image/*" data-fld-image-file="${escapeHtml(field.id)}" class="sr-only">
                            </label>
                        </div>
                    </div>

                    <div class="flex items-center justify-between pt-1">
                        <label class="inline-flex items-center gap-2 text-xs font-semibold text-[#EFECE6] cursor-pointer">
                            <input type="checkbox" data-fld-required="${escapeHtml(field.id)}" ${field.required ? 'checked' : ''} class="w-4 h-4 rounded accent-[#EFECE6]">
                            Required question
                        </label>
                    </div>

                    ${typeMeta.hasOptions ? `
                        <div class="pt-3 border-t border-[#2E2E2E] space-y-2.5">
                            <div class="flex items-center justify-between">
                                <span class="text-[11px] font-bold text-[#8E8E8E]">Choices / Options (Supports text &amp; per-option image)</span>
                                <button type="button" data-add-opt="${escapeHtml(field.id)}" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                    <i class="fas fa-plus mr-1"></i>Add Option
                                </button>
                            </div>
                            <div class="space-y-2">
                                ${(field.options || []).map((opt, oIdx) => {
                                    const optImg = optImages[oIdx] || '';
                                    return `
                                        <div class="p-2.5 rounded-xl bg-[#161616] border border-[#2E2E2E] space-y-2">
                                            <div class="flex items-center gap-2">
                                                <span class="text-[11px] font-mono text-[#5A5A5A] w-5 text-right tabular-nums">${oIdx + 1}.</span>
                                                <input type="text" data-opt-input="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" value="${escapeHtml(opt)}" placeholder="Option label" class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                                                <label class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-semibold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap" title="Upload image for this option">
                                                    <i class="fas fa-image mr-1"></i>Image
                                                    <input type="file" accept="image/*" data-opt-image-file="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" class="sr-only">
                                                </label>
                                                ${(field.options || []).length > 1 ? `
                                                    <button type="button" data-del-opt="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" class="p-1.5 text-[#DC2626] hover:bg-[#222222] rounded-lg" aria-label="Remove option">
                                                        <i class="fas fa-times text-xs"></i>
                                                    </button>
                                                ` : ''}
                                            </div>
                                            <div class="flex items-center gap-2 pl-7">
                                                ${optImg ? `
                                                    <img src="${escapeHtml(optImg)}" alt="Option ${oIdx + 1}" class="w-10 h-10 rounded-lg object-cover border border-[#2E2E2E] shrink-0">
                                                ` : ''}
                                                <input type="url" data-opt-image-url="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" value="${escapeHtml(optImg)}" placeholder="Optional image URL for Option ${oIdx + 1}..." class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-2.5 py-1 text-[11px] text-[#8E8E8E] focus:text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                                                ${optImg ? `
                                                    <button type="button" data-clear-opt-image="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" class="text-[11px] text-[#DC2626] hover:underline px-1.5">Clear</button>
                                                ` : ''}
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    ` : ''}

                    ${renderFieldValidationConfig(field)}

                    <!-- Smart Conditional Visibility Logic -->
                    <div class="pt-3 border-t border-[#2E2E2E] space-y-2.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <label class="inline-flex items-center gap-2 text-xs font-semibold text-[#EFECE6] cursor-pointer">
                                <input type="checkbox" data-cond-toggle="${escapeHtml(field.id)}" ${field.conditional_logic?.enabled ? 'checked' : ''} class="w-4 h-4 rounded accent-[#EFECE6]">
                                Conditional Visibility (Show this question only when...)
                            </label>
                            ${field.conditional_logic?.enabled ? `
                                <select data-cond-match="${escapeHtml(field.id)}" class="bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1 text-[11px] font-bold text-[#EFECE6] cursor-pointer">
                                    <option value="all" ${field.conditional_logic.match === 'all' ? 'selected' : ''}>Match ALL conditions (AND)</option>
                                    <option value="any" ${field.conditional_logic.match === 'any' ? 'selected' : ''}>Match ANY condition (OR)</option>
                                </select>
                            ` : ''}
                        </div>

                        ${field.conditional_logic?.enabled ? `
                            <div class="space-y-2.5 pl-1">
                                ${priorFields.length === 0 ? `<p class="text-[11px] text-[#D97706]">Add another question first to create a condition.</p>` : `
                                    ${(field.conditional_logic.rules || []).map((rule, rIdx) => {
                                        const sourceField = priorFields.find((pf) => pf.id === rule.fieldId) || priorFields[0];
                                        const validOps = getOperatorsForFieldType(sourceField?.type);
                                        return `
                                            <div class="p-3 rounded-xl bg-[#161616]/70 border border-[#2E2E2E] space-y-2">
                                                <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                                    <select data-cond-rule-prop="${escapeHtml(field.id)}" data-ridx="${rIdx}" data-rprop="fieldId" class="sm:col-span-4 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6] cursor-pointer">
                                                        ${priorFields.map((pf) => `<option value="${escapeHtml(pf.id)}" ${sourceField?.id === pf.id ? 'selected' : ''}>${escapeHtml(pf.label)} (${pf.type})</option>`).join('')}
                                                    </select>
                                                    <select data-cond-rule-prop="${escapeHtml(field.id)}" data-ridx="${rIdx}" data-rprop="operator" class="sm:col-span-3 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6] cursor-pointer">
                                                        ${validOps.map((op) => `<option value="${op.id}" ${rule.operator === op.id ? 'selected' : ''}>${escapeHtml(op.label)}</option>`).join('')}
                                                    </select>
                                                    ${getConditionValueInputMode(sourceField, rule.operator) !== 'choice_multi' ? renderSmartConditionValueControl(field.id, rIdx, rule, sourceField) : `<div class="sm:col-span-4 text-[11px] text-[#8E8E8E] px-2">Pick choices below:</div>`}
                                                    <button type="button" data-del-cond-rule="${escapeHtml(field.id)}" data-ridx="${rIdx}" class="sm:col-span-1 p-1.5 text-[#DC2626] hover:bg-[#222222] rounded-lg justify-self-end" aria-label="Remove rule">
                                                        <i class="fas fa-times text-xs"></i>
                                                    </button>
                                                </div>
                                                ${getConditionValueInputMode(sourceField, rule.operator) === 'choice_multi' ? renderSmartConditionValueControl(field.id, rIdx, rule, sourceField) : ''}
                                            </div>
                                        `;
                                    }).join('')}
                                    <button type="button" data-add-cond-rule="${escapeHtml(field.id)}" class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                        <i class="fas fa-plus mr-1"></i>Add Condition Rule
                                    </button>
                                `}
                            </div>
                        ` : ''}
                    </div>
                </div>
            ` : ''}
        </div>
    `;
}

function renderFieldValidationConfig(field) {
    const v = field.validation || {};
    if (field.type === 'short_text' || field.type === 'long_text') {
        return `
            <div class="grid grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Min Characters</label>
                    <input type="number" min="0" data-fld-val="${escapeHtml(field.id)}" data-vprop="minLength" value="${escapeHtml(v.minLength ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Max Characters</label>
                    <input type="number" min="1" data-fld-val="${escapeHtml(field.id)}" data-vprop="maxLength" value="${escapeHtml(v.maxLength ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
            </div>
        `;
    }
    if (field.type === 'number') {
        return `
            <div class="grid grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Minimum Value</label>
                    <input type="number" data-fld-val="${escapeHtml(field.id)}" data-vprop="min" value="${escapeHtml(v.min ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Maximum Value</label>
                    <input type="number" data-fld-val="${escapeHtml(field.id)}" data-vprop="max" value="${escapeHtml(v.max ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
            </div>
        `;
    }
    if (field.type === 'linear_scale') {
        return `
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Scale Start</label>
                    <input type="number" min="0" max="1" data-fld-val="${escapeHtml(field.id)}" data-vprop="min" value="${escapeHtml(v.min ?? 1)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Scale End</label>
                    <input type="number" min="2" max="10" data-fld-val="${escapeHtml(field.id)}" data-vprop="max" value="${escapeHtml(v.max ?? 5)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Low Label</label>
                    <input type="text" data-fld-val="${escapeHtml(field.id)}" data-vprop="minLabel" value="${escapeHtml(v.minLabel || '')}" placeholder="Low" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6]">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">High Label</label>
                    <input type="text" data-fld-val="${escapeHtml(field.id)}" data-vprop="maxLabel" value="${escapeHtml(v.maxLabel || '')}" placeholder="High" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6]">
                </div>
            </div>
        `;
    }
    if (field.type === 'rating') {
        return `
            <div class="pt-2 border-t border-[#2E2E2E]">
                <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Max Stars (3–10)</label>
                <input type="number" min="3" max="10" data-fld-val="${escapeHtml(field.id)}" data-vprop="max" value="${escapeHtml(v.max ?? 5)}" class="w-32 bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
            </div>
        `;
    }
    if (field.type === 'file') {
        return `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Max File Size (MB)</label>
                    <input type="number" min="1" max="50" data-fld-val="${escapeHtml(field.id)}" data-vprop="maxFileSizeMb" value="${escapeHtml(v.maxFileSizeMb ?? 10)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Allowed Extensions (comma-separated)</label>
                    <input type="text" data-fld-exts="${escapeHtml(field.id)}" value="${escapeHtml((v.allowedExtensions || []).join(', '))}" placeholder=".pdf, .png, .jpg, .zip" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
            </div>
        `;
    }
    return '';
}

function renderSectionBranchingEditor(section, sections) {
    const rule = section.next_section_rule || { default_target: 'next', branches: [] };
    const targetOptions = [
        { id: 'next', label: 'Continue to next section' },
        { id: 'submit', label: 'Submit form directly' },
        ...sections
            .filter((s) => s.id !== section.id)
            .map((s) => ({ id: s.id, label: `Jump to: ${s.title}` }))
    ];

    return `
        <div class="pt-4 border-t border-[#2E2E2E] space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h4 class="text-xs font-bold text-[#EFECE6]">Section Navigation &amp; Branching</h4>
                    <p class="text-[11px] text-[#8E8E8E]">Define where respondents go after completing this section.</p>
                </div>
                <select id="sec-default-target" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6]">
                    ${targetOptions.map((opt) => `<option value="${escapeHtml(opt.id)}" ${rule.default_target === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
                </select>
            </div>

            ${(rule.branches || []).map((br, bIdx) => {
                const brField = section.fields.find((f) => f.id === br.fieldId) || section.fields[0];
                const brOps = getOperatorsForFieldType(brField?.type);
                const brMode = getConditionValueInputMode(brField, br.operator);
                return `
                    <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#0D0D0D] p-2.5 rounded-xl border border-[#2E2E2E]">
                        <select data-sec-branch="${bIdx}" data-bprop="fieldId" class="sm:col-span-3 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                            ${section.fields.map((f) => `<option value="${escapeHtml(f.id)}" ${brField?.id === f.id ? 'selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
                        </select>
                        <select data-sec-branch="${bIdx}" data-bprop="operator" class="sm:col-span-3 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                            ${brOps.map((op) => `<option value="${op.id}" ${br.operator === op.id ? 'selected' : ''}>${escapeHtml(op.label)}</option>`).join('')}
                        </select>
                        ${brMode === 'choice_single' || brMode === 'choice_multi' ? `
                            <select data-sec-branch="${bIdx}" data-bprop="value" class="sm:col-span-2 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                                <option value="">Select option...</option>
                                ${(brField?.options || []).map((opt) => `<option value="${escapeHtml(opt)}" ${String(br.value ?? '') === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                            </select>
                        ` : brMode === 'date' ? `
                            <input type="date" data-sec-branch="${bIdx}" data-bprop="value" value="${escapeHtml(br.value ?? '')}" class="sm:col-span-2 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs font-mono text-[#EFECE6]">
                        ` : `
                            <input type="text" data-sec-branch="${bIdx}" data-bprop="value" value="${escapeHtml(br.value ?? '')}" placeholder="Answer value" ${brMode === 'none' ? 'disabled' : ''} class="sm:col-span-2 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6] disabled:opacity-40">
                        `}
                        <select data-sec-branch="${bIdx}" data-bprop="target" class="sm:col-span-3 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                            ${targetOptions.map((opt) => `<option value="${escapeHtml(opt.id)}" ${br.target === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
                        </select>
                        <button type="button" data-del-sec-branch="${bIdx}" class="sm:col-span-1 p-1.5 text-[#DC2626] justify-self-end"><i class="fas fa-times text-xs"></i></button>
                    </div>
                `;
            }).join('')}

            ${section.fields.length > 0 ? `
                <button type="button" id="btn-add-sec-branch" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                    <i class="fas fa-code-branch mr-1.5"></i>Add Conditional Branch
                </button>
            ` : ''}
        </div>
    `;
}

function renderStudioAccess(draft, shareUrl) {
    const roles = new Set(draft.allowed_roles || []);
    const toLocalDt = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <!-- Shareable Link & Access Control -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-6 space-y-5">
                <div class="space-y-1">
                    <h3 class="text-base font-bold text-[#EFECE6]">Shareable Link &amp; Audience Access</h3>
                    <p class="text-xs text-[#8E8E8E]">Define who can open and submit this form via its direct link.</p>
                </div>

                <div class="space-y-2">
                    <label for="studio-form-slug" class="block text-xs font-bold text-[#8E8E8E]">Form URL Slug *</label>
                    <div class="flex items-center gap-2">
                        <span class="text-xs font-mono text-[#8E8E8E] bg-[#0D0D0D] border border-[#2E2E2E] px-3 py-2 rounded-xl whitespace-nowrap">form.html?slug=</span>
                        <input id="studio-form-slug" type="text" value="${escapeHtml(draft.slug)}" class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs font-mono text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                    </div>
                    <div class="flex items-center justify-between gap-2 pt-1">
                        <code id="studio-full-share-url" class="text-[11px] font-mono text-[#8E8E8E] truncate">${escapeHtml(shareUrl)}</code>
                        <button type="button" id="btn-copy-studio-url" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap shrink-0">
                            <i class="fas fa-copy mr-1"></i>Copy Link
                        </button>
                    </div>
                </div>

                <div class="space-y-2.5 pt-2 border-t border-[#2E2E2E]">
                    <span class="block text-xs font-bold text-[#8E8E8E]">Who Can Access This Link?</span>
                    ${[
                        { id: 'public', title: 'Anyone with the link (Public)', desc: 'Guests and signed-in members can open and submit without logging in.' },
                        { id: 'authenticated', title: 'All Signed-in ZDC Users', desc: 'Requires an active ZDC account (Students, Leaders, or Admins).' },
                        { id: 'roles', title: 'Specific Roles Only', desc: 'Restrict access strictly to selected platform roles below.' }
                    ].map((opt) => `
                        <label class="flex items-start gap-3 p-3.5 rounded-xl bg-[#0D0D0D] border ${draft.access_mode === opt.id ? 'border-[#EFECE6]' : 'border-[#2E2E2E]'} cursor-pointer">
                            <input type="radio" name="studio_access_mode" value="${opt.id}" ${draft.access_mode === opt.id ? 'checked' : ''} class="mt-0.5 accent-[#EFECE6]">
                            <div>
                                <p class="text-xs font-bold text-[#EFECE6]">${opt.title}</p>
                                <p class="text-[11px] text-[#8E8E8E] mt-0.5">${opt.desc}</p>
                            </div>
                        </label>
                    `).join('')}
                </div>

                ${draft.access_mode === 'roles' ? `
                    <div class="p-4 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-2.5">
                        <span class="block text-xs font-bold text-[#EFECE6]">Allowed Roles *</span>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            ${[
                                { id: 'student', label: 'Students' },
                                { id: 'leader', label: 'Leaders' },
                                { id: 'admin', label: 'Admins & Staff' }
                            ].map((r) => `
                                <label class="flex items-center gap-2 p-2.5 rounded-lg bg-[#161616] border ${roles.has(r.id) ? 'border-[#EFECE6]' : 'border-[#2E2E2E]'} cursor-pointer text-xs font-semibold text-[#EFECE6]">
                                    <input type="checkbox" data-allowed-role="${r.id}" ${roles.has(r.id) ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                                    ${r.label}
                                </label>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
            </div>

            <!-- Rules, Schedule, Quota & Notifications -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-6 space-y-5">
                <div class="space-y-1">
                    <h3 class="text-base font-bold text-[#EFECE6]">Rules, Schedule &amp; Response Editing</h3>
                    <p class="text-xs text-[#8E8E8E]">Configure submission limits, response editing, opening/closing schedule, and alerts.</p>
                </div>

                <div class="space-y-3">
                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Limit to 1 response per user</p>
                            <p class="text-[11px] text-[#8E8E8E]">When enabled, each user can only submit once. When disabled, users can submit multiple times.</p>
                        </div>
                        <input id="rule-single-sub" type="checkbox" ${draft.single_submission ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>

                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Allow respondents to edit their response after submitting</p>
                            <p class="text-[11px] text-[#8E8E8E]">Respondents returning to the form link can view and update their submitted answers while the form is open.</p>
                        </div>
                        <input id="rule-allow-edit" type="checkbox" ${draft.allow_edit_after_submit ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>

                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Auto-fill ZDC profile details</p>
                            <p class="text-[11px] text-[#8E8E8E]">Pre-populate matching Name, Email, University, and Track fields.</p>
                        </div>
                        <input id="rule-autofill" type="checkbox" ${draft.require_profile_autofill ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>

                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Auto in-app notification on submission</p>
                            <p class="text-[11px] text-[#8E8E8E]">Dispatch an alert into ZDC notifications when a response is received.</p>
                        </div>
                        <input id="rule-notify" type="checkbox" ${draft.notify_on_submit ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                    <div>
                        <label for="rule-starts-at" class="block text-xs font-bold text-[#8E8E8E] mb-1">Opens At (Optional)</label>
                        <input id="rule-starts-at" type="datetime-local" value="${escapeHtml(toLocalDt(draft.starts_at))}" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6]">
                    </div>
                    <div>
                        <label for="rule-ends-at" class="block text-xs font-bold text-[#8E8E8E] mb-1">Closes At (Optional)</label>
                        <input id="rule-ends-at" type="datetime-local" value="${escapeHtml(toLocalDt(draft.ends_at))}" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6]">
                    </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label for="rule-max-responses" class="block text-xs font-bold text-[#8E8E8E] mb-1">Maximum Responses Cap</label>
                        <input id="rule-max-responses" type="number" min="1" value="${escapeHtml(draft.max_responses ?? '')}" placeholder="Unlimited" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6]">
                    </div>
                    <div>
                        <label for="rule-status" class="block text-xs font-bold text-[#8E8E8E] mb-1">Form Status</label>
                        <select id="rule-status" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs text-[#EFECE6] cursor-pointer">
                            <option value="draft" ${draft.status === 'draft' ? 'selected' : ''}>Draft (Not Yet Open)</option>
                            <option value="published" ${draft.status === 'published' ? 'selected' : ''}>Published (Live)</option>
                            <option value="closed" ${draft.status === 'closed' ? 'selected' : ''}>Closed</option>
                            <option value="archived" ${draft.status === 'archived' ? 'selected' : ''}>Archived</option>
                        </select>
                    </div>
                </div>

                <div>
                    <label for="rule-confirmation-msg" class="block text-xs font-bold text-[#8E8E8E] mb-1">Confirmation Message After Submit</label>
                    <textarea id="rule-confirmation-msg" rows="2" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs text-[#EFECE6] resize-none">${escapeHtml(draft.confirmation_message || '')}</textarea>
                </div>
            </div>
        </div>
    `;
}

function renderStudioPreview() {
    return `
        <div class="max-w-3xl mx-auto">
            <div id="studio-live-preview-mount"></div>
        </div>
    `;
}

function bindStudioEvents(root) {
    const draft = state.draft;
    draft.schema_json = normalizeFormSchema(draft.schema_json);
    const sections = draft.schema_json.sections;
    const activeSec = sections[state.activeSectionIndex];

    root.querySelector('#btn-studio-back')?.addEventListener('click', () => {
        state.view = 'directory';
        fetchFormsDirectory();
    });

    root.querySelectorAll('[data-studio-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.studioTab = btn.getAttribute('data-studio-tab');
            render();
        });
    });

    root.querySelectorAll('[data-save-draft-btn]').forEach((btn) => {
        btn.addEventListener('click', () => saveStudioForm(null));
    });
    root.querySelectorAll('[data-publish-form-btn]').forEach((btn) => {
        btn.addEventListener('click', () => saveStudioForm('published'));
    });

    if (state.studioTab === 'preview') {
        const mount = root.querySelector('#studio-live-preview-mount');
        if (mount) {
            mountFormRenderer(mount, { form: draft, isPreview: true });
        }
        return;
    }

    if (state.studioTab === 'access') {
        root.querySelector('#studio-form-slug')?.addEventListener('input', (e) => {
            state.slugManuallyEdited = true;
            draft.slug = sanitizeSlug(e.target.value);
            const urlPreview = root.querySelector('#studio-full-share-url');
            if (urlPreview) urlPreview.textContent = getFormShareUrl(draft.slug);
        });
        root.querySelector('#btn-copy-studio-url')?.addEventListener('click', () => {
            copyText(getFormShareUrl(draft.slug));
        });
        root.querySelectorAll('input[name="studio_access_mode"]').forEach((r) => {
            r.addEventListener('change', () => {
                draft.access_mode = r.value;
                render();
            });
        });
        root.querySelectorAll('[data-allowed-role]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const roleName = chk.getAttribute('data-allowed-role');
                const set = new Set(draft.allowed_roles || []);
                if (chk.checked) set.add(roleName);
                else set.delete(roleName);
                draft.allowed_roles = Array.from(set);
                render();
            });
        });
        root.querySelector('#rule-single-sub')?.addEventListener('change', (e) => { draft.single_submission = e.target.checked; });
        root.querySelector('#rule-allow-edit')?.addEventListener('change', (e) => { draft.allow_edit_after_submit = e.target.checked; });
        root.querySelector('#rule-autofill')?.addEventListener('change', (e) => { draft.require_profile_autofill = e.target.checked; });
        root.querySelector('#rule-notify')?.addEventListener('change', (e) => { draft.notify_on_submit = e.target.checked; });
        root.querySelector('#rule-starts-at')?.addEventListener('change', (e) => {
            draft.starts_at = e.target.value ? new Date(e.target.value).toISOString() : null;
        });
        root.querySelector('#rule-ends-at')?.addEventListener('change', (e) => {
            draft.ends_at = e.target.value ? new Date(e.target.value).toISOString() : null;
        });
        root.querySelector('#rule-max-responses')?.addEventListener('input', (e) => {
            draft.max_responses = e.target.value ? Number(e.target.value) : null;
        });
        root.querySelector('#rule-status')?.addEventListener('change', (e) => { draft.status = e.target.value; });
        root.querySelector('#rule-confirmation-msg')?.addEventListener('input', (e) => { draft.confirmation_message = e.target.value; });
        return;
    }

    // Builder Tab Events
    root.querySelector('#studio-form-title')?.addEventListener('input', (e) => {
        draft.title = e.target.value;
        if (!state.slugManuallyEdited && !draft.id) {
            draft.slug = slugifyFormTitle(draft.title);
        }
        const heading = root.querySelector('h2');
        if (heading) heading.textContent = draft.title || 'Untitled Form';
    });

    root.querySelector('#studio-form-desc')?.addEventListener('input', (e) => {
        draft.description = e.target.value;
    });

    // Header Branding Events
    const hdr = draft.schema_json.header;
    root.querySelector('#studio-header-cover-url')?.addEventListener('change', (e) => {
        hdr.cover_image_url = e.target.value.trim();
        render();
    });
    root.querySelector('#studio-header-cover-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const url = await uploadFormMediaAsset(file, 'covers');
        if (url) {
            hdr.cover_image_url = url;
            render();
        }
    });
    root.querySelector('#btn-clear-header-cover')?.addEventListener('click', () => {
        hdr.cover_image_url = '';
        render();
    });

    root.querySelectorAll('[data-header-icon-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.getAttribute('data-header-icon-mode');
            hdr.icon_mode = mode;
            if (mode === 'fontawesome' && (!hdr.icon_value || !hdr.icon_value.startsWith('fa-'))) {
                hdr.icon_value = 'fa-clipboard-list';
            }
            render();
        });
    });

    root.querySelectorAll('[data-pick-preset-icon]').forEach((btn) => {
        btn.addEventListener('click', () => {
            hdr.icon_mode = 'fontawesome';
            hdr.icon_value = btn.getAttribute('data-pick-preset-icon');
            render();
        });
    });

    root.querySelector('#studio-header-fa-input')?.addEventListener('input', (e) => {
        hdr.icon_value = e.target.value.trim() || 'fa-clipboard-list';
    });

    root.querySelector('#studio-header-custom-icon-url')?.addEventListener('change', (e) => {
        hdr.icon_value = e.target.value.trim();
        render();
    });
    root.querySelector('#studio-header-custom-icon-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const url = await uploadFormMediaAsset(file, 'icons');
        if (url) {
            hdr.icon_value = url;
            render();
        }
    });

    root.querySelectorAll('[data-select-section]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.activeSectionIndex = Number(btn.getAttribute('data-select-section'));
            state.expandedFieldId = sections[state.activeSectionIndex]?.fields[0]?.id || null;
            render();
        });
    });

    root.querySelector('#btn-add-section')?.addEventListener('click', () => {
        const newSec = createDefaultSection(sections.length);
        sections.push(newSec);
        state.activeSectionIndex = sections.length - 1;
        state.expandedFieldId = newSec.fields[0]?.id || null;
        render();
    });

    root.querySelector('#btn-delete-section')?.addEventListener('click', () => {
        if (sections.length <= 1) return;
        sections.splice(state.activeSectionIndex, 1);
        state.activeSectionIndex = Math.max(0, state.activeSectionIndex - 1);
        state.expandedFieldId = sections[state.activeSectionIndex]?.fields[0]?.id || null;
        render();
    });

    if (activeSec) {
        root.querySelector('#studio-sec-title')?.addEventListener('input', (e) => {
            activeSec.title = e.target.value;
            const tabBtn = root.querySelector(`[data-select-section="${state.activeSectionIndex}"]`);
            if (tabBtn) tabBtn.textContent = `Section ${state.activeSectionIndex + 1}: ${activeSec.title || 'Untitled'}`;
        });
        root.querySelector('#studio-sec-desc')?.addEventListener('input', (e) => {
            activeSec.description = e.target.value;
        });

        // SortableJS drag-and-drop field reordering
        const fieldsListEl = root.querySelector('#builder-fields-list');
        if (fieldsListEl && typeof window.Sortable !== 'undefined' && activeSec.fields.length > 1) {
            new window.Sortable(fieldsListEl, {
                handle: '.field-drag-handle',
                animation: 150,
                onEnd: (evt) => {
                    if (evt.oldIndex === evt.newIndex) return;
                    const [moved] = activeSec.fields.splice(evt.oldIndex, 1);
                    activeSec.fields.splice(evt.newIndex, 0, moved);
                    render();
                }
            });
        }

        // Section branching
        root.querySelector('#sec-default-target')?.addEventListener('change', (e) => {
            activeSec.next_section_rule.default_target = e.target.value;
        });
        root.querySelector('#btn-add-sec-branch')?.addEventListener('click', () => {
            if (!activeSec.fields.length) return;
            const firstFld = activeSec.fields[0];
            activeSec.next_section_rule.branches.push({
                fieldId: firstFld.id,
                operator: 'equals',
                value: firstFld.options?.[0] || '',
                target: 'next'
            });
            render();
        });
        root.querySelectorAll('[data-sec-branch]').forEach((el) => {
            const evtType = el.tagName === 'SELECT' ? 'change' : 'input';
            el.addEventListener(evtType, () => {
                const idx = Number(el.getAttribute('data-sec-branch'));
                const prop = el.getAttribute('data-bprop');
                const br = activeSec.next_section_rule.branches[idx];
                if (!br) return;
                br[prop] = el.value;
                if (prop === 'fieldId' || prop === 'operator') {
                    render();
                }
            });
        });
        root.querySelectorAll('[data-del-sec-branch]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-del-sec-branch'));
                activeSec.next_section_rule.branches.splice(idx, 1);
                render();
            });
        });
    }

    // Add field from palette
    root.querySelectorAll('[data-add-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const type = btn.getAttribute('data-add-field');
            const newFld = createDefaultField(type, activeSec.fields.length);
            activeSec.fields.push(newFld);
            state.expandedFieldId = newFld.id;
            render();
        });
    });

    // Field card actions
    root.querySelectorAll('[data-toggle-expand-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-toggle-expand-field');
            state.expandedFieldId = state.expandedFieldId === id ? null : id;
            render();
        });
    });

    root.querySelectorAll('[data-move-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const id = btn.getAttribute('data-move-field');
            const dir = Number(btn.getAttribute('data-dir'));
            const idx = activeSec.fields.findIndex((f) => f.id === id);
            const targetIdx = idx + dir;
            if (idx === -1 || targetIdx < 0 || targetIdx >= activeSec.fields.length) return;
            const [item] = activeSec.fields.splice(idx, 1);
            activeSec.fields.splice(targetIdx, 0, item);
            render();
        });
    });

    root.querySelectorAll('[data-dup-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const id = btn.getAttribute('data-dup-field');
            const idx = activeSec.fields.findIndex((f) => f.id === id);
            if (idx === -1) return;
            const copy = JSON.parse(JSON.stringify(activeSec.fields[idx]));
            copy.id = generateId('fld');
            copy.label = `${copy.label} (Copy)`;
            activeSec.fields.splice(idx + 1, 0, copy);
            state.expandedFieldId = copy.id;
            render();
        });
    });

    root.querySelectorAll('[data-del-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const id = btn.getAttribute('data-del-field');
            activeSec.fields = activeSec.fields.filter((f) => f.id !== id);
            if (state.expandedFieldId === id) {
                state.expandedFieldId = activeSec.fields[0]?.id || null;
            }
            render();
        });
    });

    const findField = (id) => activeSec?.fields.find((f) => f.id === id);

    root.querySelectorAll('[data-fld-prop]').forEach((el) => {
        el.addEventListener('input', () => {
            const fld = findField(el.getAttribute('data-fld-prop'));
            if (!fld) return;
            fld[el.getAttribute('data-prop')] = el.value;
            if (el.getAttribute('data-prop') === 'label') {
                const titleEl = root.querySelector(`[data-builder-field-id="${CSS.escape(fld.id)}"] [data-toggle-expand-field] span.text-sm`);
                if (titleEl) titleEl.textContent = el.value || 'Untitled Question';
            }
        });
    });

    // Question Image Events
    root.querySelectorAll('[data-fld-image-url]').forEach((inp) => {
        inp.addEventListener('change', () => {
            const fld = findField(inp.getAttribute('data-fld-image-url'));
            if (!fld) return;
            fld.image_url = inp.value.trim();
            render();
        });
    });
    root.querySelectorAll('[data-fld-image-file]').forEach((inp) => {
        inp.addEventListener('change', async () => {
            const fld = findField(inp.getAttribute('data-fld-image-file'));
            const file = inp.files?.[0];
            if (!fld || !file) return;
            const url = await uploadFormMediaAsset(file, 'questions');
            if (url) {
                fld.image_url = url;
                render();
            }
        });
    });
    root.querySelectorAll('[data-clear-fld-image]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-clear-fld-image'));
            if (fld) {
                fld.image_url = '';
                render();
            }
        });
    });

    root.querySelectorAll('[data-fld-type]').forEach((sel) => {
        sel.addEventListener('change', () => {
            const fld = findField(sel.getAttribute('data-fld-type'));
            if (!fld) return;
            const replacement = createDefaultField(sel.value, 0);
            fld.type = replacement.type;
            const meta = FIELD_TYPES.find((t) => t.type === fld.type);
            if (meta?.hasOptions && (!fld.options || fld.options.length === 0)) {
                fld.options = ['Option 1', 'Option 2'];
                fld.option_images = ['', ''];
            }
            fld.validation = replacement.validation;
            render();
        });
    });

    root.querySelectorAll('[data-fld-required]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const fld = findField(chk.getAttribute('data-fld-required'));
            if (fld) {
                fld.required = chk.checked;
                render();
            }
        });
    });

    root.querySelectorAll('[data-add-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-add-opt'));
            if (!fld) return;
            fld.options = fld.options || [];
            fld.option_images = fld.option_images || [];
            fld.options.push(`Option ${fld.options.length + 1}`);
            fld.option_images.push('');
            render();
        });
    });

    root.querySelectorAll('[data-opt-input]').forEach((inp) => {
        inp.addEventListener('input', () => {
            const fld = findField(inp.getAttribute('data-opt-input'));
            const oIdx = Number(inp.getAttribute('data-opt-idx'));
            if (fld && Array.isArray(fld.options)) {
                fld.options[oIdx] = inp.value;
            }
        });
    });

    root.querySelectorAll('[data-opt-image-url]').forEach((inp) => {
        inp.addEventListener('change', () => {
            const fld = findField(inp.getAttribute('data-opt-image-url'));
            const oIdx = Number(inp.getAttribute('data-opt-idx'));
            if (fld) {
                fld.option_images = fld.option_images || [];
                fld.option_images[oIdx] = inp.value.trim();
                render();
            }
        });
    });

    root.querySelectorAll('[data-opt-image-file]').forEach((inp) => {
        inp.addEventListener('change', async () => {
            const fld = findField(inp.getAttribute('data-opt-image-file'));
            const oIdx = Number(inp.getAttribute('data-opt-idx'));
            const file = inp.files?.[0];
            if (!fld || !file) return;
            const url = await uploadFormMediaAsset(file, 'options');
            if (url) {
                fld.option_images = fld.option_images || [];
                fld.option_images[oIdx] = url;
                render();
            }
        });
    });

    root.querySelectorAll('[data-clear-opt-image]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-clear-opt-image'));
            const oIdx = Number(btn.getAttribute('data-opt-idx'));
            if (fld && Array.isArray(fld.option_images)) {
                fld.option_images[oIdx] = '';
                render();
            }
        });
    });

    root.querySelectorAll('[data-del-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-del-opt'));
            const oIdx = Number(btn.getAttribute('data-opt-idx'));
            if (fld && Array.isArray(fld.options) && fld.options.length > 1) {
                fld.options.splice(oIdx, 1);
                if (Array.isArray(fld.option_images)) {
                    fld.option_images.splice(oIdx, 1);
                }
                render();
            }
        });
    });

    root.querySelectorAll('[data-fld-val]').forEach((inp) => {
        inp.addEventListener('input', () => {
            const fld = findField(inp.getAttribute('data-fld-val'));
            const prop = inp.getAttribute('data-vprop');
            if (!fld) return;
            fld.validation = fld.validation || {};
            if (inp.type === 'number') {
                fld.validation[prop] = inp.value === '' ? null : Number(inp.value);
            } else {
                fld.validation[prop] = inp.value;
            }
        });
    });

    root.querySelectorAll('[data-fld-exts]').forEach((inp) => {
        inp.addEventListener('input', () => {
            const fld = findField(inp.getAttribute('data-fld-exts'));
            if (!fld) return;
            fld.validation = fld.validation || {};
            fld.validation.allowedExtensions = inp.value
                .split(',')
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean)
                .map((s) => (s.startsWith('.') ? s : `.${s}`));
        });
    });

    // Smart Conditional Visibility Events
    root.querySelectorAll('[data-cond-toggle]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const fld = findField(chk.getAttribute('data-cond-toggle'));
            if (!fld) return;
            const allFields = getAllFieldsFromSchema(draft.schema_json).filter((f) => f.id !== fld.id);
            fld.conditional_logic = fld.conditional_logic || { enabled: false, match: 'all', rules: [] };
            fld.conditional_logic.enabled = chk.checked;
            if (chk.checked && fld.conditional_logic.rules.length === 0 && allFields.length > 0) {
                const src = allFields[0];
                const defaultOp = getOperatorsForFieldType(src.type)[0]?.id || 'equals';
                const defaultVal = (src.options && src.options.length > 0) ? src.options[0] : '';
                fld.conditional_logic.rules.push({ fieldId: src.id, operator: defaultOp, value: defaultVal });
            }
            render();
        });
    });

    root.querySelectorAll('[data-cond-match]').forEach((sel) => {
        sel.addEventListener('change', () => {
            const fld = findField(sel.getAttribute('data-cond-match'));
            if (fld?.conditional_logic) fld.conditional_logic.match = sel.value;
        });
    });

    root.querySelectorAll('[data-add-cond-rule]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-add-cond-rule'));
            const allFields = getAllFieldsFromSchema(draft.schema_json).filter((f) => f.id !== fld?.id);
            if (!fld || !allFields.length) return;
            const src = allFields[0];
            const defaultOp = getOperatorsForFieldType(src.type)[0]?.id || 'equals';
            const defaultVal = (src.options && src.options.length > 0) ? src.options[0] : '';
            fld.conditional_logic.rules.push({ fieldId: src.id, operator: defaultOp, value: defaultVal });
            render();
        });
    });

    root.querySelectorAll('[data-cond-rule-prop]').forEach((el) => {
        const evt = el.tagName === 'SELECT' || el.type === 'date' || el.type === 'time' || el.type === 'datetime-local' ? 'change' : 'input';
        el.addEventListener(evt, () => {
            const fld = findField(el.getAttribute('data-cond-rule-prop'));
            const rIdx = Number(el.getAttribute('data-ridx'));
            const rProp = el.getAttribute('data-rprop');
            const rule = fld?.conditional_logic?.rules?.[rIdx];
            if (!rule) return;

            const allFields = getAllFieldsFromSchema(draft.schema_json).filter((f) => f.id !== fld.id);

            if (rProp === 'fieldId') {
                rule.fieldId = el.value;
                const newSrc = allFields.find((f) => f.id === el.value);
                const validOps = getOperatorsForFieldType(newSrc?.type);
                if (!validOps.some((o) => o.id === rule.operator)) {
                    rule.operator = validOps[0]?.id || 'equals';
                }
                const newMode = getConditionValueInputMode(newSrc, rule.operator);
                if (newMode === 'choice_single') {
                    rule.value = newSrc?.options?.[0] || '';
                } else if (newMode === 'choice_multi') {
                    rule.value = newSrc?.options?.[0] ? [newSrc.options[0]] : [];
                } else {
                    rule.value = '';
                }
                render();
                return;
            }

            if (rProp === 'operator') {
                rule.operator = el.value;
                const src = allFields.find((f) => f.id === rule.fieldId);
                const newMode = getConditionValueInputMode(src, rule.operator);
                if (newMode === 'choice_multi') {
                    if (!Array.isArray(rule.value)) {
                        rule.value = rule.value ? [String(rule.value)] : (src?.options?.[0] ? [src.options[0]] : []);
                    }
                } else if (newMode === 'choice_single') {
                    if (Array.isArray(rule.value)) {
                        rule.value = rule.value[0] || src?.options?.[0] || '';
                    } else if (!src?.options?.includes(rule.value)) {
                        rule.value = src?.options?.[0] || '';
                    }
                } else if (newMode === 'none') {
                    rule.value = '';
                }
                render();
                return;
            }

            rule[rProp] = el.value;
        });
    });

    root.querySelectorAll('[data-cond-multi-choice]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const fld = findField(chk.getAttribute('data-cond-multi-choice'));
            const rIdx = Number(chk.getAttribute('data-ridx'));
            const rule = fld?.conditional_logic?.rules?.[rIdx];
            if (!rule) return;
            const current = Array.isArray(rule.value)
                ? [...rule.value]
                : String(rule.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
            const val = chk.value;
            if (chk.checked) {
                if (!current.includes(val)) current.push(val);
            } else {
                const idx = current.indexOf(val);
                if (idx !== -1) current.splice(idx, 1);
            }
            rule.value = current;
            render();
        });
    });

    root.querySelectorAll('[data-del-cond-rule]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-del-cond-rule'));
            const rIdx = Number(btn.getAttribute('data-ridx'));
            if (fld?.conditional_logic?.rules) {
                fld.conditional_logic.rules.splice(rIdx, 1);
                render();
            }
        });
    });
}

async function saveStudioForm(forceStatus = null) {
    if (state.savingForm) return;
    const draft = { ...state.draft };
    if (forceStatus) draft.status = forceStatus;

    const validation = validateFormDraft(draft);
    if (!validation.valid) {
        notify(validation.errors[0], 'error');
        return;
    }

    state.savingForm = true;
    render();

    try {
        const { data: userRes } = await supabase.auth.getUser();
        const payload = {
            title: draft.title.trim(),
            slug: validation.slug,
            description: (draft.description || '').trim(),
            status: draft.status || 'draft',
            access_mode: draft.access_mode || 'public',
            allowed_roles: draft.access_mode === 'roles' ? (draft.allowed_roles || []) : [],
            require_profile_autofill: Boolean(draft.require_profile_autofill),
            single_submission: Boolean(draft.single_submission),
            allow_edit_after_submit: Boolean(draft.allow_edit_after_submit),
            max_responses: draft.max_responses ? Number(draft.max_responses) : null,
            starts_at: draft.starts_at || null,
            ends_at: draft.ends_at || null,
            notify_on_submit: Boolean(draft.notify_on_submit),
            confirmation_message: (draft.confirmation_message || 'Thank you! Your response has been recorded.').trim(),
            schema_json: validation.schema,
            schema_version: (draft.schema_version || 1) + (draft.id ? 1 : 0),
            updated_at: new Date().toISOString()
        };

        let result;
        if (draft.id) {
            result = await supabase.from('forms').update(payload).eq('id', draft.id).select().single();
        } else {
            payload.created_by = userRes?.user?.id || null;
            result = await supabase.from('forms').insert([payload]).select().single();
        }

        if (result.error) throw result.error;
        state.draft = {
            ...result.data,
            schema_json: normalizeFormSchema(result.data.schema_json)
        };
        notify(draft.status === 'published' ? 'Form saved and published!' : 'Form draft saved', 'success');
        await fetchFormsDirectory();
        state.view = 'directory';
        render();
    } catch (err) {
        console.error('Save Form Error:', err);
        notify(`Could not save form: ${err.message || err}`, 'error');
    } finally {
        state.savingForm = false;
        render();
    }
}

// ============================================================================
// VIEW 3: PER-FORM RESPONSES HUB (GRID + ANALYTICS + EXPORT + INSPECTOR)
// ============================================================================
function renderResponsesHub(root) {
    const form = state.selectedForm;
    if (!form) return;

    const fields = getAllFieldsFromSchema(form.schema_json);
    const filtered = filterSubmissions(state.submissions, {
        search: state.respFilters.search,
        reviewStatus: state.respFilters.reviewStatus,
        role: state.respFilters.role,
        dateFrom: state.respFilters.dateFrom,
        dateTo: state.respFilters.dateTo,
        fieldFilter: state.respFilters.fieldId
            ? { fieldId: state.respFilters.fieldId, value: state.respFilters.fieldValue }
            : null
    });

    const analytics = computeQuestionAnalytics(form, filtered);
    const shareUrl = getFormShareUrl(form.slug);
    const pinnedWaCfg = getPinnedWhatsAppConfig(form.id);
    const phoneReachableCount = filtered.filter((s) => resolveSubmissionContact(form, s).whatsappPhone).length;

    root.innerHTML = `
        <div class="space-y-3 sm:space-y-5">
            <!-- Compact Breadcrumb & Export Top Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 sm:p-5 space-y-2.5 lg:space-y-0 lg:flex lg:items-center lg:justify-between gap-3">
                <div class="flex items-center gap-2.5 min-w-0">
                    <button type="button" id="btn-resp-back" class="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" aria-label="Back to forms list">
                        <i class="fas fa-arrow-left text-xs"></i>
                    </button>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-[#8E8E8E]">
                            <span>Forms</span>
                            <span aria-hidden="true">/</span>
                            <span class="truncate max-w-[160px] sm:max-w-[240px]">${escapeHtml(form.title)}</span>
                            <span aria-hidden="true">/</span>
                            <span>Responses</span>
                        </div>
                        <h2 class="text-sm sm:text-xl font-extrabold text-[#EFECE6] font-display truncate">${escapeHtml(form.title)} — Responses</h2>
                    </div>
                </div>

                <div class="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                    <button type="button" id="btn-open-email-studio" class="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-[11px] sm:text-xs font-extrabold hover:bg-white whitespace-nowrap text-center" title="Send Personalized Email to Respondents">
                        <i class="fas fa-paper-plane mr-1"></i>Email
                    </button>
                    <button type="button" id="btn-open-whatsapp-studio" class="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-[#16A34A]/15 border border-[#16A34A]/45 text-[#4ADE80] text-[11px] sm:text-xs font-extrabold hover:bg-[#16A34A]/25 whitespace-nowrap text-center inline-flex items-center justify-center gap-1" title="WhatsApp Direct Messaging & Pinned Templates (${phoneReachableCount} with phone)">
                        <i class="fab fa-whatsapp text-xs"></i><span>WhatsApp</span>${pinnedWaCfg.pinned ? `<span class="w-1.5 h-1.5 rounded-full bg-[#4ADE80]" title="Pinned template active"></span>` : ''}
                    </button>
                    <button type="button" id="btn-resp-copy-link" class="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap text-center">
                        <i class="fas fa-link mr-1"></i>Link
                    </button>
                    <button type="button" id="btn-export-xlsx" class="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap text-center" title="Export to Excel with Custom Columns">
                        <i class="fas fa-file-excel mr-1 text-[#16A34A]"></i>Excel
                    </button>
                    <button type="button" id="btn-export-csv" class="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap text-center" title="Export to CSV with Custom Columns">
                        <i class="fas fa-file-csv mr-1"></i>CSV
                    </button>
                    <button type="button" id="btn-print-summary" class="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap text-center">
                        <i class="fas fa-print mr-1"></i>PDF
                    </button>
                </div>
            </div>

            <!-- Compact 4-Column KPI Strip -->
            <div class="grid grid-cols-4 gap-2 sm:gap-4">
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">
                        <span class="sm:hidden">Total</span>
                        <span class="hidden sm:inline">Filtered / Total</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#EFECE6] font-mono tabular-nums mt-0.5">${filtered.length}<span class="text-xs sm:text-sm text-[#8E8E8E]">/${state.submissions.length}</span></p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">
                        <span class="sm:hidden">Pending</span>
                        <span class="hidden sm:inline">Pending Review</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-0.5">${analytics.statusCounts.pending}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">Accepted</p>
                    <p class="text-base sm:text-2xl font-bold text-[#16A34A] font-mono tabular-nums mt-0.5">${analytics.statusCounts.accepted}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">Rejected</p>
                    <p class="text-base sm:text-2xl font-bold text-[#DC2626] font-mono tabular-nums mt-0.5">${analytics.statusCounts.rejected}</p>
                </div>
            </div>

            <!-- View Switcher + Multi-Criteria Filter Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3 sm:p-4 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                    <div class="grid grid-cols-2 w-full sm:w-auto sm:inline-flex items-center gap-1 p-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl">
                        <button type="button" data-resp-tab="grid" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors text-center ${state.responsesTab === 'grid' ? 'bg-[#EFECE6] text-[#0D0D0D]' : 'text-[#8E8E8E] hover:text-[#EFECE6]'}">
                            <i class="fas fa-table mr-1.5"></i>Responses
                        </button>
                        <button type="button" data-resp-tab="analytics" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors text-center ${state.responsesTab === 'analytics' ? 'bg-[#EFECE6] text-[#0D0D0D]' : 'text-[#8E8E8E] hover:text-[#EFECE6]'}">
                            <i class="fas fa-chart-pie mr-1.5"></i>Analytics
                        </button>
                    </div>

                    ${state.selectedSubmissionIds.size > 0 ? `
                        <div class="flex flex-wrap items-center gap-1.5 text-xs">
                            <span class="font-mono text-[#EFECE6] font-bold">${state.selectedSubmissionIds.size} selected</span>
                            <button type="button" id="btn-bulk-copy-subs" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#EFECE6]/30 text-[#EFECE6] font-bold hover:border-[#EFECE6]" title="Copy all selected responses data to clipboard">
                                <i class="fas fa-copy mr-1"></i>Copy Selected (${state.selectedSubmissionIds.size})
                            </button>
                            <button type="button" id="btn-bulk-whatsapp-subs" class="px-2.5 py-1 rounded-lg bg-[#16A34A]/15 border border-[#16A34A]/45 text-[#4ADE80] font-bold hover:bg-[#16A34A]/25" title="Open WhatsApp Automation Studio for selected respondents">
                                <i class="fab fa-whatsapp mr-1"></i>WhatsApp
                            </button>
                            <button type="button" id="btn-bulk-email-subs" class="px-2.5 py-1 rounded-lg bg-[#EFECE6] text-[#0D0D0D] font-extrabold hover:bg-white">
                                <i class="fas fa-paper-plane mr-1"></i>Email Selected
                            </button>
                            <button type="button" data-bulk-status="accepted" class="px-2 py-1 rounded-lg bg-[#16A34A]/15 border border-[#16A34A]/40 text-[#16A34A] font-bold">Accept</button>
                            <button type="button" data-bulk-status="rejected" class="px-2 py-1 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#DC2626] font-bold">Reject</button>
                            <button type="button" data-bulk-status="pending" class="px-2 py-1 rounded-lg bg-[#D97706]/15 border border-[#D97706]/40 text-[#D97706] font-bold">Pending</button>
                            <button type="button" id="btn-bulk-delete-subs" class="px-2 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#DC2626] font-bold">Delete</button>
                        </div>
                    ` : ''}
                </div>

                <!-- Filters Row -->
                <div class="grid grid-cols-2 lg:grid-cols-6 gap-2">
                    <div class="relative col-span-2">
                        <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[#5A5A5A] text-xs"></i>
                        <input id="resp-filter-search" type="text" value="${escapeHtml(state.respFilters.search)}" placeholder="Search answers, names, emails..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl pl-8 pr-3 py-1.5 sm:py-2 text-xs text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                    </div>
                    <select id="resp-filter-status" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] cursor-pointer">
                        <option value="all" ${state.respFilters.reviewStatus === 'all' ? 'selected' : ''}>Status: All</option>
                        <option value="pending" ${state.respFilters.reviewStatus === 'pending' ? 'selected' : ''}>Pending</option>
                        <option value="accepted" ${state.respFilters.reviewStatus === 'accepted' ? 'selected' : ''}>Accepted</option>
                        <option value="rejected" ${state.respFilters.reviewStatus === 'rejected' ? 'selected' : ''}>Rejected</option>
                    </select>
                    <select id="resp-filter-role" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] cursor-pointer">
                        <option value="all" ${state.respFilters.role === 'all' ? 'selected' : ''}>Role: All</option>
                        <option value="student" ${state.respFilters.role === 'student' ? 'selected' : ''}>Student</option>
                        <option value="leader" ${state.respFilters.role === 'leader' ? 'selected' : ''}>Leader</option>
                        <option value="admin" ${state.respFilters.role === 'admin' ? 'selected' : ''}>Admin</option>
                        <option value="guest" ${state.respFilters.role === 'guest' ? 'selected' : ''}>Guest</option>
                    </select>
                    <input id="resp-filter-from" type="date" value="${escapeHtml(state.respFilters.dateFrom)}" title="Submitted From" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs font-mono text-[#EFECE6]">
                    <input id="resp-filter-to" type="date" value="${escapeHtml(state.respFilters.dateTo)}" title="Submitted To" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs font-mono text-[#EFECE6]">
                </div>

                <!-- Dynamic Question Filter -->
                <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <select id="resp-filter-field-id" class="sm:col-span-5 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] cursor-pointer">
                        <option value="">Filter by Specific Question...</option>
                        ${fields.map((f) => `<option value="${escapeHtml(f.id)}" ${state.respFilters.fieldId === f.id ? 'selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
                    </select>
                    <div class="grid grid-cols-3 sm:col-span-7 gap-2">
                        <input id="resp-filter-field-val" type="text" value="${escapeHtml(state.respFilters.fieldValue)}" placeholder="Match answer..." ${state.respFilters.fieldId ? '' : 'disabled'} class="col-span-2 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] disabled:opacity-40">
                        <button type="button" id="btn-resp-reset-filters" class="px-2.5 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#8E8E8E] hover:text-[#EFECE6] whitespace-nowrap">Reset</button>
                    </div>
                </div>
            </div>

            ${state.loadingSubmissions ? renderFormsSkeleton() : state.responsesTab === 'analytics'
                ? renderResponsesAnalytics(analytics)
                : renderResponsesTable(form, fields, filtered)}
        </div>
    `;

    // Mount active modals in a direct child of document.body so fixed overlays
    // ALWAYS center directly in the user's visible viewport regardless of page scroll.
    const modalHtml = [
        state.inspectingSubmission ? renderSubmissionInspectorModal(form, fields, state.inspectingSubmission) : '',
        state.exportModal?.open ? renderExportConfigModal(form, filtered) : '',
        state.emailModal?.open ? renderEmailCampaignModal(form, filtered) : '',
        state.whatsappModal?.open ? renderWhatsAppStudioModal(form, filtered) : ''
    ].filter(Boolean).join('');

    if (modalHtml) {
        const portal = getOrCreateFormsModalPortal();
        portal.innerHTML = modalHtml;
        document.body.style.overflow = 'hidden';
    } else {
        clearFormsModalPortal();
    }

    bindResponsesEvents(root, form, fields, filtered, analytics, shareUrl);
}

function renderResponsesTable(form, fields, filtered) {
    if (filtered.length === 0) {
        return `
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-8 sm:p-12 text-center space-y-2">
                <i class="fas fa-inbox text-2xl text-[#5A5A5A]"></i>
                <h3 class="text-sm font-bold text-[#EFECE6]">No Responses Found</h3>
                <p class="text-xs text-[#8E8E8E]">Responses will appear here as soon as users submit this form or adjust your active filters.</p>
            </div>
        `;
    }

    const previewFields = fields.slice(0, 5);
    const mobilePreviewFields = fields.slice(0, 3);
    const allChecked = filtered.length > 0 && filtered.every((s) => state.selectedSubmissionIds.has(s.id));

    return `
        <!-- Mobile Response Cards -->
        <div class="md:hidden space-y-2.5">
            ${filtered.map((sub) => {
                const contact = resolveSubmissionContact(form, sub);
                const st = sub.review_status || 'pending';
                const statusCls = st === 'accepted'
                    ? 'text-[#16A34A]'
                    : st === 'rejected'
                        ? 'text-[#DC2626]'
                        : 'text-[#D97706]';
                const statusIcon = st === 'accepted' ? 'fa-check-circle' : st === 'rejected' ? 'fa-times-circle' : 'fa-clock';
                return `
                    <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 space-y-2.5">
                        <div class="flex items-start justify-between gap-2">
                            <label class="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                                <input type="checkbox" data-select-sub="${sub.id}" ${state.selectedSubmissionIds.has(sub.id) ? 'checked' : ''} class="w-4 h-4 mt-0.5 accent-[#EFECE6] shrink-0" aria-label="Select response ${sub.id}">
                                <div class="min-w-0 flex-1">
                                    <p class="font-bold text-[#EFECE6] text-xs truncate">${escapeHtml(contact.name || 'Guest Respondent')}</p>
                                    <p class="text-[11px] text-[#8E8E8E] font-mono truncate">${escapeHtml(contact.email || sub.respondent_role || 'guest')}</p>
                                </div>
                            </label>
                            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0D0D0D] border border-[#2E2E2E] text-[10px] font-bold capitalize shrink-0 ${statusCls}">
                                <i class="fas ${statusIcon} text-[9px]"></i>${st}
                            </span>
                        </div>

                        ${mobilePreviewFields.length > 0 ? `
                            <div class="space-y-1.5 pt-2 border-t border-[#2E2E2E]">
                                ${mobilePreviewFields.map((f) => {
                                    const raw = sub.answers_json?.[f.id];
                                    return `
                                        <div class="flex items-baseline justify-between gap-2 text-[11px]">
                                            <span class="text-[#8E8E8E] truncate max-w-[45%]">${escapeHtml(f.label)}</span>
                                            <span class="text-[#EFECE6] font-medium truncate max-w-[55%] text-right">${escapeHtml(formatAnswerDisplay(f, raw))}</span>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        ` : ''}

                        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                            <span class="text-[10px] font-mono tabular-nums text-[#8E8E8E]">
                                ${new Date(sub.submitted_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                            <div class="flex items-center gap-1.5">
                                <button type="button" data-copy-single-sub="${sub.id}" class="px-2.5 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40" aria-label="Copy response data for ${escapeHtml(contact.name)}" title="Copy response data">
                                    <i class="fas fa-copy"></i>
                                </button>
                                ${contact.whatsappPhone ? `
                                    <button type="button" data-wa-direct-sub="${sub.id}" class="px-2.5 py-1.5 rounded-xl bg-[#16A34A]/15 border border-[#16A34A]/45 text-xs font-bold text-[#4ADE80] hover:bg-[#16A34A]/25 inline-flex items-center gap-1" aria-label="Message ${escapeHtml(contact.name)} on WhatsApp" title="Direct WhatsApp (${escapeHtml(contact.phone)})">
                                        <i class="fab fa-whatsapp"></i>${state.whatsappSentIds.has(sub.id) ? `<i class="fas fa-check text-[9px]"></i>` : ''}
                                    </button>
                                ` : ''}
                                <button type="button" data-email-single-sub="${sub.id}" class="px-2.5 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40" aria-label="Email ${escapeHtml(contact.name)}" title="Email this respondent">
                                    <i class="fas fa-paper-plane"></i>
                                </button>
                                <button type="button" data-inspect-sub="${sub.id}" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                    Inspect
                                </button>
                            </div>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>

        <!-- Desktop Responses Table -->
        <div class="hidden md:block bg-[#161616] border border-[#2E2E2E] rounded-2xl overflow-hidden">
            <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse">
                    <thead class="bg-[#0D0D0D] border-b border-[#2E2E2E] text-[11px] font-bold text-[#8E8E8E]">
                        <tr>
                            <th class="py-3 px-3 w-10 text-center">
                                <input id="resp-select-all" type="checkbox" ${allChecked ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]" aria-label="Select all responses">
                            </th>
                            <th class="py-3 px-3">Respondent</th>
                            <th class="py-3 px-3">Submitted</th>
                            ${previewFields.map((f) => `<th class="py-3 px-3 max-w-[180px] truncate">${escapeHtml(f.label)}</th>`).join('')}
                            <th class="py-3 px-3">Status</th>
                            <th class="py-3 px-3 text-right sticky right-0 bg-[#0D0D0D] border-l border-[#2E2E2E]">Action</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-[#2E2E2E] text-xs">
                        ${filtered.map((sub) => {
                            const contact = resolveSubmissionContact(form, sub);
                            const st = sub.review_status || 'pending';
                            const statusCls = st === 'accepted'
                                ? 'text-[#16A34A]'
                                : st === 'rejected'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#D97706]';
                            const statusIcon = st === 'accepted' ? 'fa-check-circle' : st === 'rejected' ? 'fa-times-circle' : 'fa-clock';
                            return `
                                <tr class="group hover:bg-[#222222]/50 transition-colors">
                                    <td class="py-3 px-3 text-center">
                                        <input type="checkbox" data-select-sub="${sub.id}" ${state.selectedSubmissionIds.has(sub.id) ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]" aria-label="Select response ${sub.id}">
                                    </td>
                                    <td class="py-3 px-3">
                                        <p class="font-bold text-[#EFECE6] truncate max-w-[170px]">${escapeHtml(contact.name || 'Guest Respondent')}</p>
                                        <p class="text-[11px] text-[#8E8E8E] font-mono truncate max-w-[170px]">${escapeHtml(contact.email || sub.respondent_role || 'guest')}</p>
                                    </td>
                                    <td class="py-3 px-3 font-mono tabular-nums text-[#8E8E8E] whitespace-nowrap">
                                        ${new Date(sub.submitted_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
                                    </td>
                                    ${previewFields.map((f) => {
                                        const raw = sub.answers_json?.[f.id];
                                        if (f.type === 'file' && raw && raw.url) {
                                            return `<td class="py-3 px-3"><a href="${escapeHtml(raw.url)}" target="_blank" rel="noopener noreferrer" class="text-[#EFECE6] underline hover:text-white truncate block max-w-[150px]"><i class="fas fa-paperclip mr-1"></i>${escapeHtml(raw.name || 'File')}</a></td>`;
                                        }
                                        return `<td class="py-3 px-3 text-[#EFECE6] max-w-[180px] truncate">${escapeHtml(formatAnswerDisplay(f, raw))}</td>`;
                                    }).join('')}
                                    <td class="py-3 px-3 whitespace-nowrap">
                                        <span class="inline-flex items-center gap-1.5 font-semibold capitalize ${statusCls}">
                                            <i class="fas ${statusIcon} text-[11px]"></i>${st}
                                        </span>
                                    </td>
                                    <td class="py-3 px-3 text-right whitespace-nowrap sticky right-0 bg-[#161616] group-hover:bg-[#1E1E1E] border-l border-[#2E2E2E]">
                                        <div class="inline-flex items-center gap-1.5">
                                            <button type="button" data-copy-single-sub="${sub.id}" class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40" aria-label="Copy response data for ${escapeHtml(contact.name)}" title="Copy response data">
                                                <i class="fas fa-copy"></i>
                                            </button>
                                            ${contact.whatsappPhone ? `
                                                <button type="button" data-wa-direct-sub="${sub.id}" class="px-2.5 py-1.5 rounded-lg bg-[#16A34A]/15 border border-[#16A34A]/45 text-xs font-bold text-[#4ADE80] hover:bg-[#16A34A]/25 inline-flex items-center gap-1" aria-label="WhatsApp ${escapeHtml(contact.name)}" title="Direct WhatsApp (${escapeHtml(contact.phone)})">
                                                    <i class="fab fa-whatsapp"></i>${state.whatsappSentIds.has(sub.id) ? `<i class="fas fa-check text-[9px]"></i>` : ''}
                                                </button>
                                            ` : ''}
                                            <button type="button" data-email-single-sub="${sub.id}" class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40" aria-label="Send email to ${escapeHtml(contact.name)}" title="Send personalized email to ${escapeHtml(contact.name)}">
                                                <i class="fas fa-paper-plane"></i>
                                            </button>
                                            <button type="button" data-inspect-sub="${sub.id}" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap">
                                                Inspect
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderResponsesAnalytics(analytics) {
    if (analytics.totalResponses === 0) {
        return `
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-12 text-center text-xs text-[#8E8E8E]">
                No responses available to chart yet.
            </div>
        `;
    }

    return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
            ${analytics.questions.map((q) => {
                const isChartable = ['radio', 'checkbox', 'select', 'linear_scale', 'rating'].includes(q.type);
                return `
                    <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 space-y-4">
                        <div class="flex items-start justify-between gap-3">
                            <div>
                                <h4 class="text-sm font-bold text-[#EFECE6]">${escapeHtml(q.label)}</h4>
                                <p class="text-[11px] text-[#8E8E8E] font-mono tabular-nums mt-0.5">${q.answeredCount} responses${q.average !== null ? ` · Avg: ${q.average}` : ''}</p>
                            </div>
                        </div>

                        ${isChartable && Object.keys(q.counts).length > 0 ? `
                            <div class="h-52 relative">
                                <canvas id="resp-chart-${escapeHtml(q.fieldId)}"></canvas>
                            </div>
                        ` : `
                            <div class="space-y-2 max-h-52 overflow-y-auto custom-scroll">
                                ${q.samples.length === 0 ? `<p class="text-xs text-[#5A5A5A]">No text entries recorded.</p>` : q.samples.map((s) => `
                                    <div class="p-2.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-xs text-[#EFECE6]">${escapeHtml(s)}</div>
                                `).join('')}
                            </div>
                        `}
                    </div>
                `;
            }).join('')}
        </div>
    `;
}

function renderSubmissionInspectorModal(form, fields, sub) {
    const contact = resolveSubmissionContact(form, sub);
    const shortId = String(sub.id || '').slice(0, 8);
    const st = sub.review_status || 'pending';
    const statusCls = st === 'accepted'
        ? 'bg-[#16A34A]/15 border-[#16A34A]/40 text-[#4ADE80]'
        : st === 'rejected'
            ? 'bg-[#DC2626]/15 border-[#DC2626]/40 text-[#F87171]'
            : 'bg-[#D97706]/15 border-[#D97706]/40 text-[#FBBF24]';
    const pinnedWa = getPinnedWhatsAppConfig(form.id);

    return `
        <div id="submission-inspector-overlay" role="dialog" aria-modal="true" aria-labelledby="inspector-respondent-title" class="fixed inset-0 w-screen h-[100dvh] z-[9999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl my-auto">
                <!-- Clean Stacked Header (Mobile & Desktop Friendly) -->
                <div class="p-4 sm:p-5 border-b border-[#2E2E2E] bg-[#121212] space-y-3 shrink-0">
                    <!-- Row 1: Compact ID + Status + Close -->
                    <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2 min-w-0">
                            <button type="button" id="btn-copy-inspector-id" class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#1E1E1E] border border-[#2E2E2E] text-[11px] font-mono text-[#A09D96] hover:text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors shrink-0" title="Click to copy full Submission ID: ${escapeHtml(sub.id)}">
                                <i class="fas fa-hashtag text-[9px] text-[#8E8E8E]"></i>
                                <span>${escapeHtml(shortId)}</span>
                            </button>
                            <span class="inline-flex items-center px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider shrink-0 ${statusCls}">
                                ${escapeHtml(st)}
                            </span>
                        </div>
                        <button type="button" id="btn-close-inspector" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" aria-label="Close inspector">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>

                    <!-- Row 2: Full-Width Respondent Identity -->
                    <div class="min-w-0 space-y-1">
                        <h3 id="inspector-respondent-title" class="text-base sm:text-lg font-extrabold text-[#EFECE6] leading-snug break-words">
                            ${escapeHtml(contact.name || 'Guest Respondent')}
                        </h3>
                        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#8E8E8E]">
                            ${contact.email ? `<span class="inline-flex items-center gap-1 break-all"><i class="fas fa-envelope text-[10px] text-[#6E6B65]"></i>${escapeHtml(contact.email)}</span>` : ''}
                            ${contact.phone ? `<span class="inline-flex items-center gap-1 font-mono text-[#EFECE6]/90"><i class="fas fa-phone text-[10px] text-[#4ADE80]"></i>${escapeHtml(contact.phone)}</span>` : ''}
                            <span class="inline-flex items-center gap-1 capitalize"><i class="fas fa-user-tag text-[10px] text-[#6E6B65]"></i>${escapeHtml(sub.respondent_role || 'guest')}</span>
                            <span class="inline-flex items-center gap-1 font-mono tabular-nums"><i class="far fa-clock text-[10px] text-[#6E6B65]"></i>${new Date(sub.submitted_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}</span>
                        </div>
                    </div>

                    <!-- Row 3: Dedicated Wrapping Action Toolbar -->
                    <div class="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#242424]">
                        <button type="button" id="btn-inspector-copy-sub" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 inline-flex items-center gap-1.5">
                            <i class="fas fa-copy text-[11px]"></i>Copy Data
                        </button>
                        ${contact.whatsappPhone ? `
                            <div class="inline-flex items-center rounded-xl overflow-hidden border border-[#16A34A]/45 bg-[#16A34A]/15">
                                <button type="button" id="btn-inspector-wa-sub" class="px-3 py-1.5 text-xs font-extrabold text-[#4ADE80] hover:bg-[#16A34A]/25 inline-flex items-center gap-1.5" title="${pinnedWa.pinned ? 'Send pinned WhatsApp template directly' : 'Open direct WhatsApp chat'}">
                                    <i class="fab fa-whatsapp text-sm"></i><span>WhatsApp</span>
                                </button>
                                <button type="button" id="btn-inspector-wa-studio" class="px-2 py-1.5 border-l border-[#16A34A]/35 text-[#4ADE80]/90 hover:bg-[#16A34A]/25 text-xs" aria-label="Customize WhatsApp message template" title="Customize & pin WhatsApp message">
                                    <i class="fas fa-sliders-h text-[10px]"></i>
                                </button>
                            </div>
                        ` : ''}
                        <button type="button" id="btn-inspector-email-sub" class="px-3 py-1.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white inline-flex items-center gap-1.5">
                            <i class="fas fa-paper-plane text-[11px]"></i>Send Email
                        </button>
                        <button type="button" id="btn-print-single-sub" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 inline-flex items-center gap-1.5">
                            <i class="fas fa-print text-[11px]"></i>Print / PDF
                        </button>
                    </div>
                </div>

                <!-- Scrollable Answers & Review Decision Body -->
                <div class="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scroll">
                    <div class="space-y-2.5 sm:space-y-3">
                        ${fields.map((f) => {
                            const val = sub.answers_json?.[f.id];
                            return `
                                <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-1">
                                    <p class="text-[11px] font-bold text-[#8E8E8E]">${escapeHtml(f.label)}</p>
                                    ${f.type === 'file' && val && val.url ? `
                                        <a href="${escapeHtml(val.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 text-xs font-bold text-[#EFECE6] underline hover:text-white break-all">
                                            <i class="fas fa-download"></i>${escapeHtml(val.name || 'Download Attachment')}
                                        </a>
                                    ` : `<p class="text-sm text-[#EFECE6] whitespace-pre-wrap break-words">${escapeHtml(formatAnswerDisplay(f, val))}</p>`}
                                </div>
                            `;
                        }).join('')}
                    </div>

                    <div class="pt-4 border-t border-[#2E2E2E] space-y-3">
                        <h4 class="text-xs font-bold text-[#EFECE6]">Admin Review Decision</h4>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label for="insp-review-status" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Status</label>
                                <select id="insp-review-status" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs text-[#EFECE6]">
                                    <option value="pending" ${(sub.review_status || 'pending') === 'pending' ? 'selected' : ''}>Pending</option>
                                    <option value="accepted" ${sub.review_status === 'accepted' ? 'selected' : ''}>Accepted</option>
                                    <option value="rejected" ${sub.review_status === 'rejected' ? 'selected' : ''}>Rejected</option>
                                </select>
                            </div>
                            ${sub.respondent_user_id ? `
                                <label class="flex items-center gap-2 self-end pb-2 text-xs text-[#EFECE6] cursor-pointer">
                                    <input id="insp-notify-user" type="checkbox" checked class="w-4 h-4 accent-[#EFECE6]">
                                    Notify user of decision
                                </label>
                            ` : ''}
                        </div>
                        <div>
                            <label for="insp-review-notes" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Reviewer Notes</label>
                            <textarea id="insp-review-notes" rows="2" placeholder="Optional feedback or internal review notes..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs text-[#EFECE6] resize-none">${escapeHtml(sub.review_notes || '')}</textarea>
                        </div>
                    </div>
                </div>

                <!-- Sticky Footer -->
                <div class="p-3.5 sm:p-4 border-t border-[#2E2E2E] bg-[#121212] flex items-center justify-end gap-2.5 shrink-0">
                    <button type="button" id="btn-cancel-inspector" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6]">Close</button>
                    <button type="button" id="btn-save-review" class="px-5 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Save Decision</button>
                </div>
            </div>
        </div>
    `;
}

// ============================================================================
// CUSTOMIZABLE EXCEL & CSV COLUMN EXPORT MODAL
// ============================================================================

function openExportConfigModal(form, format = 'xlsx') {
    const allColumns = getAvailableExportColumns(form);
    const allKeySet = new Set(allColumns.map((c) => c.key));
    const storageKey = `zdc_export_cols_${form.id || 'default'}`;

    let orderedKeys = allColumns.map((c) => c.key);
    let selectedKeys = new Set(allColumns.map((c) => c.key));

    try {
        const rawSaved = localStorage.getItem(storageKey);
        if (rawSaved) {
            const parsed = JSON.parse(rawSaved);
            if (Array.isArray(parsed.orderedKeys) && Array.isArray(parsed.selectedKeys)) {
                const validOrdered = parsed.orderedKeys.filter((k) => allKeySet.has(k));
                const missingKeys = allColumns.map((c) => c.key).filter((k) => !validOrdered.includes(k));
                orderedKeys = [...validOrdered, ...missingKeys];
                const validSelected = parsed.selectedKeys.filter((k) => allKeySet.has(k));
                if (validSelected.length > 0) {
                    selectedKeys = new Set(validSelected);
                }
            }
        }
    } catch {
        // Ignore storage parse error
    }

    state.exportModal = {
        open: true,
        format: format === 'csv' ? 'csv' : 'xlsx',
        scope: state.selectedSubmissionIds.size > 0 ? 'selected' : 'filtered',
        orderedKeys,
        selectedKeys
    };
    render();
}

function saveExportColumnPrefs(form) {
    if (!state.exportModal || !form?.id) return;
    try {
        localStorage.setItem(
            `zdc_export_cols_${form.id}`,
            JSON.stringify({
                orderedKeys: state.exportModal.orderedKeys,
                selectedKeys: Array.from(state.exportModal.selectedKeys)
            })
        );
    } catch {
        // Ignore storage write error
    }
}

function renderExportConfigModal(form, filtered) {
    const ex = state.exportModal;
    if (!ex?.open) return '';

    const allColumns = getAvailableExportColumns(form);
    const colMap = new Map(allColumns.map((c) => [c.key, c]));
    const orderedCols = ex.orderedKeys.map((k) => colMap.get(k)).filter(Boolean);

    const selectedRowsCount = filtered.filter((s) => state.selectedSubmissionIds.has(s.id)).length;
    const targetRowsCount = ex.scope === 'selected' ? selectedRowsCount : filtered.length;
    const activeOrderedSelected = orderedCols.filter((c) => ex.selectedKeys.has(c.key));
    const indexByKey = new Map(activeOrderedSelected.map((c, idx) => [c.key, idx + 1]));

    const questionColsCount = allColumns.filter((c) => c.category === 'question').length;

    return `
        <div id="export-config-overlay" role="dialog" aria-modal="true" class="fixed inset-0 w-screen h-[100dvh] z-[9999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl my-auto">
                <!-- Header -->
                <div class="p-4 sm:p-5 border-b border-[#2E2E2E] flex items-center justify-between gap-3 bg-[#121212]">
                    <div>
                        <div class="flex items-center gap-2">
                            <span class="px-2 py-0.5 rounded-md bg-[#222222] border border-[#2E2E2E] text-[10px] font-mono font-bold uppercase tracking-wider text-[#EFECE6]">
                                Export Studio
                            </span>
                            <span class="text-xs text-[#8E8E8E] font-mono">${activeOrderedSelected.length} of ${allColumns.length} columns selected</span>
                        </div>
                        <h3 class="text-base sm:text-lg font-extrabold text-[#EFECE6] mt-1">Customize Export Columns &amp; Format</h3>
                    </div>
                    <button type="button" id="btn-close-export-modal" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center" aria-label="Close export configuration">
                        <i class="fas fa-times"></i>
                    </button>
                </div>

                <!-- Body -->
                <div class="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scroll">
                    <!-- Format & Row Scope -->
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div class="p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-2">
                            <label class="block text-[11px] font-bold text-[#8E8E8E] uppercase tracking-wider">File Format</label>
                            <div class="grid grid-cols-2 gap-1.5">
                                <button type="button" data-export-format="xlsx" class="px-3 py-2 rounded-lg text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 ${ex.format === 'xlsx' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E] hover:border-[#EFECE6]/40'}">
                                    <i class="fas fa-file-excel ${ex.format === 'xlsx' ? 'text-[#15803D]' : 'text-[#16A34A]'}"></i>Excel (.xlsx)
                                </button>
                                <button type="button" data-export-format="csv" class="px-3 py-2 rounded-lg text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 ${ex.format === 'csv' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E] hover:border-[#EFECE6]/40'}">
                                    <i class="fas fa-file-csv"></i>CSV (.csv)
                                </button>
                            </div>
                        </div>

                        <div class="p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-2">
                            <label class="block text-[11px] font-bold text-[#8E8E8E] uppercase tracking-wider">Responses Scope</label>
                            <div class="grid grid-cols-2 gap-1.5">
                                <button type="button" data-export-scope="filtered" class="px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${ex.scope === 'filtered' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E] hover:border-[#EFECE6]/40'}">
                                    All Filtered (${filtered.length})
                                </button>
                                <button type="button" data-export-scope="selected" ${selectedRowsCount === 0 ? 'disabled' : ''} class="px-3 py-2 rounded-lg text-xs font-bold border transition-colors disabled:opacity-40 ${ex.scope === 'selected' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E] hover:border-[#EFECE6]/40'}">
                                    Selected Only (${selectedRowsCount})
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- Quick Column Presets -->
                    <div class="space-y-2">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <label class="text-xs font-bold text-[#EFECE6]">Select &amp; Reorder Columns to Export</label>
                            <div class="flex flex-wrap items-center gap-1.5">
                                <button type="button" data-export-preset="all" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                    Select All (${allColumns.length})
                                </button>
                                <button type="button" data-export-preset="questions_only" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                    Form Questions Only (${questionColsCount})
                                </button>
                                <button type="button" data-export-preset="contact_only" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                    Contact &amp; Status
                                </button>
                                <button type="button" data-export-preset="none" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#8E8E8E] hover:text-[#EFECE6]">
                                    Clear All
                                </button>
                            </div>
                        </div>

                        <!-- Column Checklist -->
                        <div class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl divide-y divide-[#222222] max-h-80 overflow-y-auto custom-scroll">
                            ${orderedCols.map((col, idx) => {
                                const isChecked = ex.selectedKeys.has(col.key);
                                const exportOrderNum = indexByKey.get(col.key);
                                const isQuestion = col.category === 'question';
                                return `
                                    <div class="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-[#161616] transition-colors ${isChecked ? '' : 'opacity-55'}">
                                        <label class="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                                            <input type="checkbox" data-export-col-toggle="${escapeHtml(col.key)}" ${isChecked ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6] shrink-0">
                                            <span class="w-6 h-5 rounded bg-[#222222] border border-[#2E2E2E] text-[10px] font-mono font-bold flex items-center justify-center shrink-0 ${isChecked ? 'text-[#EFECE6]' : 'text-[#5A5A5A]'}">
                                                ${isChecked ? `#${exportOrderNum}` : '—'}
                                            </span>
                                            <span class="text-xs font-bold text-[#EFECE6] truncate">${escapeHtml(col.label)}</span>
                                            <span class="px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${isQuestion ? 'bg-[#EFECE6]/10 text-[#EFECE6]' : 'bg-[#222222] text-[#8E8E8E]'}">
                                                ${isQuestion ? 'Question' : 'System'}
                                            </span>
                                        </label>
                                        <div class="flex items-center gap-1 shrink-0">
                                            <button type="button" data-export-col-move="${escapeHtml(col.key)}" data-dir="up" ${idx === 0 ? 'disabled' : ''} class="w-6 h-6 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[10px] text-[#8E8E8E] hover:text-[#EFECE6] disabled:opacity-30 flex items-center justify-center" title="Move column earlier">
                                                <i class="fas fa-chevron-up"></i>
                                            </button>
                                            <button type="button" data-export-col-move="${escapeHtml(col.key)}" data-dir="down" ${idx === orderedCols.length - 1 ? 'disabled' : ''} class="w-6 h-6 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[10px] text-[#8E8E8E] hover:text-[#EFECE6] disabled:opacity-30 flex items-center justify-center" title="Move column later">
                                                <i class="fas fa-chevron-down"></i>
                                            </button>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>

                    <!-- Preview of Exported Header Order -->
                    <div class="p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-1.5">
                        <p class="text-[11px] font-bold text-[#8E8E8E]">Exported Column Sequence Preview (${activeOrderedSelected.length} columns):</p>
                        ${activeOrderedSelected.length > 0 ? `
                            <div class="flex flex-wrap gap-1.5">
                                ${activeOrderedSelected.map((col, i) => `
                                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#161616] border border-[#2E2E2E] text-[11px] text-[#EFECE6]">
                                        <span class="text-[#8E8E8E] font-mono text-[10px]">${i + 1}.</span>${escapeHtml(col.label)}
                                    </span>
                                `).join('')}
                            </div>
                        ` : `<p class="text-xs text-[#DC2626]">Please select at least 1 column to export.</p>`}
                    </div>
                </div>

                <!-- Footer -->
                <div class="p-4 border-t border-[#2E2E2E] bg-[#121212] flex flex-wrap items-center justify-between gap-3">
                    <p class="text-xs text-[#8E8E8E] font-mono">
                        Ready to export <strong class="text-[#EFECE6]">${targetRowsCount}</strong> row(s) &times; <strong class="text-[#EFECE6]">${activeOrderedSelected.length}</strong> column(s)
                    </p>
                    <div class="flex items-center gap-2">
                        <button type="button" id="btn-cancel-export-modal" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6]">
                            Cancel
                        </button>
                        <button type="button" id="btn-confirm-custom-export" ${activeOrderedSelected.length === 0 || targetRowsCount === 0 ? 'disabled' : ''} class="px-5 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white disabled:opacity-40 flex items-center gap-1.5">
                            <i class="fas ${ex.format === 'xlsx' ? 'fa-file-excel text-[#15803D]' : 'fa-file-csv'}"></i>
                            Download ${ex.format === 'xlsx' ? 'Excel (.xlsx)' : 'CSV (.csv)'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function executeCustomExport(form, filtered) {
    const ex = state.exportModal;
    if (!ex) return;

    const targetSubmissions =
        ex.scope === 'selected'
            ? filtered.filter((s) => state.selectedSubmissionIds.has(s.id))
            : filtered;

    const selectedColumnKeys = ex.orderedKeys.filter((k) => ex.selectedKeys.has(k));
    if (selectedColumnKeys.length === 0) {
        notify('Please select at least one column to export.', 'error');
        return;
    }

    saveExportColumnPrefs(form);
    const { headers, rows, csvWithBom } = buildExportDataset(form, targetSubmissions, { selectedColumnKeys });
    const filenameBase = `${sanitizeSlug(form.slug || form.title || 'zdc-form')}-responses`;

    if (ex.format === 'xlsx' && typeof window.XLSX !== 'undefined') {
        const ws = window.XLSX.utils.aoa_to_sheet([headers, ...rows]);
        ws['!cols'] = headers.map((h, colIdx) => {
            let maxLen = String(h || '').length;
            rows.slice(0, 100).forEach((r) => {
                const cellLen = String(r[colIdx] ?? '').length;
                if (cellLen > maxLen) maxLen = cellLen;
            });
            return { wch: Math.min(Math.max(maxLen + 3, 12), 48) };
        });
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Responses');
        window.XLSX.writeFile(wb, `${filenameBase}.xlsx`);
        notify(`Exported ${targetSubmissions.length} row(s) and ${headers.length} column(s) to Excel (.xlsx)`, 'success');
    } else {
        const blob = new Blob([csvWithBom], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${filenameBase}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        notify(`Exported ${targetSubmissions.length} row(s) and ${headers.length} column(s) to CSV`, 'success');
    }

    state.exportModal = null;
    render();
}

// ============================================================================
// PERSONALIZED BULK & INDIVIDUAL EMAIL RESPONSE STUDIO
// ============================================================================


function getEmailPresetsForForm(form) {
    const title = form?.title || 'ZDC Form';
    return {
        confirmation: {
            label: 'Event / Registration Confirmation',
            subject: `Registration Confirmed: ${title}`,
            badgeText: 'Registration Confirmed',
            heading: 'Hello {{name}},',
            bodyText: `Thank you for registering for {{form_title}}.\n\nYour response has been officially recorded by the Zagazig Digital Community (ZDC) team. Below is a summary of your submitted details for your records.\n\nWe look forward to seeing you soon!`,
            ctaLabel: 'Visit ZDC Portal',
            ctaUrl: window.location.origin
        },
        accepted: {
            label: 'Application Accepted',
            subject: `Congratulations {{name}} — Accepted in ${title}`,
            badgeText: 'Application Accepted',
            heading: 'Welcome aboard, {{name}}!',
            bodyText: `Congratulations! Your submission for {{form_title}} has been reviewed and ACCEPTED.\n\nPlease verify your registered details below and use the button below to join our official communication channel and view your next steps.`,
            ctaLabel: 'Join Official Channel',
            ctaUrl: 'https://zdc-org.github.io'
        },
        reminder: {
            label: 'Important Reminder / Announcement',
            subject: `Reminder: ${title}`,
            badgeText: 'Official Announcement',
            heading: 'Hi {{name}},',
            bodyText: `This is an important update for all participants registered in {{form_title}}.\n\nPlease review the details below and make sure you are ready for the upcoming session.`,
            ctaLabel: '',
            ctaUrl: ''
        },
        status_update: {
            label: 'Review Status Update',
            subject: `Status Update regarding ${title}`,
            badgeText: 'Status: {{status}}',
            heading: 'Hello {{name}},',
            bodyText: `We are writing to inform you about the current status of your submission for {{form_title}}.\n\nCurrent Review Status: {{status}}\n\nThank you for your interest and engagement with Zagazig Digital Community.`,
            ctaLabel: '',
            ctaUrl: ''
        }
    };
}

function openEmailCampaignModal(form, options = {}) {
    const fields = getAllFieldsFromSchema(form?.schema_json);
    const presets = getEmailPresetsForForm(form);
    const defaultPreset = presets.confirmation;

    let savedBrevoKey = '';
    let savedBrevoSenderEmail = 'digital.ic.d3sign@gmail.com';
    let savedBrevoSenderName = 'ZDC — Zagazig Digital Community';
    try {
        savedBrevoKey = localStorage.getItem('zdc_brevo_api_key') || '';
        savedBrevoSenderEmail = localStorage.getItem('zdc_brevo_sender_email') || 'digital.ic.d3sign@gmail.com';
        savedBrevoSenderName = localStorage.getItem('zdc_brevo_sender_name') || 'ZDC — Zagazig Digital Community';
    } catch {
        // Ignore storage read errors
    }

    const targetMode = options.singleSubId
        ? 'single'
        : options.targetMode || (state.selectedSubmissionIds.size > 0 ? 'selected' : 'filtered');

    state.emailModal = {
        open: true,
        targetMode,
        singleSubId: options.singleSubId || null,
        excludedSubIds: new Set(),
        activeInputId: 'email-studio-body',
        presetKey: 'confirmation',
        subject: defaultPreset.subject,
        badgeText: defaultPreset.badgeText,
        heading: defaultPreset.heading,
        bodyText: defaultPreset.bodyText,
        ctaLabel: defaultPreset.ctaLabel,
        ctaUrl: defaultPreset.ctaUrl,
        includeSummaryBox: true,
        summaryFieldIds: fields.slice(0, 6).map((f) => f.id),
        footerNote: 'You are receiving this email because you submitted a form on the ZDC platform.',
        previewSubId: options.singleSubId || null,
        brevoApiKey: savedBrevoKey,
        brevoSenderEmail: savedBrevoSenderEmail,
        brevoSenderName: savedBrevoSenderName,
        hasServerBrevoKey: false,
        showBrevoConfig: !savedBrevoKey,
        alsoSendInAppNotification: true,
        sending: false,
        progressDone: 0,
        progressTotal: 0,
        sentCount: 0,
        failedCount: 0,
        lastError: ''
    };
    render();

    // Check if backend server already has BREVO_API_KEY configured in environment
    fetch('/api/email/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((status) => {
            if (status && state.emailModal?.open) {
                state.emailModal.hasServerBrevoKey = Boolean(status.hasServerBrevoKey);
                if (status.hasServerBrevoKey && !state.emailModal.brevoApiKey) {
                    state.emailModal.showBrevoConfig = false;
                }
                render();
            }
        })
        .catch(() => {
            // Ignore offline/static fallback
        });
}

function getEmailCampaignTargetSubmissions(form, filtered) {
    const em = state.emailModal;
    if (!em) return [];
    let baseList = filtered;
    if (em.targetMode === 'single' && em.singleSubId) {
        baseList = state.submissions.filter((s) => s.id === em.singleSubId);
    } else if (em.targetMode === 'selected') {
        baseList = filtered.filter((s) => state.selectedSubmissionIds.has(s.id));
    } else if (em.targetMode === 'pending' || em.targetMode === 'accepted' || em.targetMode === 'rejected') {
        baseList = state.submissions.filter((s) => (s.review_status || 'pending') === em.targetMode);
    }

    return baseList.map((sub) => {
        const contact = resolveSubmissionContact(form, sub);
        const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email || '');
        const isIncluded = hasValidEmail && !em.excludedSubIds.has(sub.id);
        return {
            sub,
            contact,
            hasValidEmail,
            isIncluded
        };
    });
}

function renderEmailCampaignModal(form, filtered) {
    const em = state.emailModal;
    if (!em?.open) return '';

    const fields = getAllFieldsFromSchema(form?.schema_json);
    const mergeTags = getEmailMergeTags(form);
    const targetEntries = getEmailCampaignTargetSubmissions(form, filtered);
    const activeRecipients = targetEntries.filter((e) => e.isIncluded);

    let previewEntry =
        targetEntries.find((e) => e.sub.id === em.previewSubId) ||
        activeRecipients[0] ||
        targetEntries[0] ||
        null;

    if (previewEntry && em.previewSubId !== previewEntry.sub.id) {
        em.previewSubId = previewEntry.sub.id;
    }

    const previewSubmission = previewEntry?.sub || {
        id: 'sample_preview',
        submitted_at: new Date().toISOString(),
        respondent_name: 'Belal Hatem Arafat',
        respondent_email: 'belal.hatem14@gmail.com',
        review_status: 'accepted',
        answers_json: Object.fromEntries(fields.map((f) => [f.id, f.label]))
    };

    const previewRendered = buildZdcBrandedEmailHtml({
        form,
        submission: previewSubmission,
        subject: em.subject,
        badgeText: em.badgeText,
        heading: em.heading,
        bodyText: em.bodyText,
        ctaLabel: em.ctaLabel,
        ctaUrl: em.ctaUrl,
        includeSummaryBox: em.includeSummaryBox,
        summaryFieldIds: em.summaryFieldIds,
        footerNote: em.footerNote,
        siteOrigin: window.location.origin
    });

    const selectedCount = filtered.filter((s) => state.selectedSubmissionIds.has(s.id)).length;
    const pendingCount = state.submissions.filter((s) => (s.review_status || 'pending') === 'pending').length;
    const acceptedCount = state.submissions.filter((s) => s.review_status === 'accepted').length;
    const rejectedCount = state.submissions.filter((s) => s.review_status === 'rejected').length;

    return `
        <div id="email-studio-overlay" role="dialog" aria-modal="true" class="fixed inset-0 w-screen h-[100dvh] z-[9999] bg-black/88 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl w-full max-w-6xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl my-auto">
                <!-- Header -->
                <div class="p-3.5 sm:p-5 border-b border-[#2E2E2E] bg-[#121212] flex items-center justify-between gap-3">
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="px-2 py-0.5 rounded-md bg-[#222222] border border-[#2E2E2E] text-[10px] font-mono font-bold uppercase tracking-wider text-[#EFECE6]">
                                ZDC Email Response Studio
                            </span>
                            <span class="text-xs font-mono text-[#16A34A] font-bold">
                                <i class="fas fa-users mr-1"></i>${activeRecipients.length} recipient(s) ready
                            </span>
                            <button type="button" id="btn-toggle-brevo-config" class="px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold transition-colors ${(em.brevoApiKey || em.hasServerBrevoKey) ? 'bg-[#16A34A]/15 border-[#16A34A]/40 text-[#16A34A]' : 'bg-[#D97706]/15 border-[#D97706]/40 text-[#D97706]'}" title="Configure Brevo API Key">
                                <i class="fas fa-key mr-1"></i>${(em.brevoApiKey || em.hasServerBrevoKey) ? 'Brevo Connected (digital.ic.d3sign)' : 'Connect Brevo API Key'}
                            </button>
                        </div>
                        <h3 class="text-sm sm:text-lg font-extrabold text-[#EFECE6] truncate mt-1">
                            Send Personalized Email — ${escapeHtml(form.title)}
                        </h3>
                    </div>
                    <button type="button" id="btn-close-email-studio" ${em.sending ? 'disabled' : ''} class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center shrink-0" aria-label="Close email studio">
                        <i class="fas fa-times"></i>
                    </button>
                </div>

                ${em.showBrevoConfig ? `
                    <div class="px-4 py-3 bg-[#121212] border-b border-[#2E2E2E] space-y-2">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="text-xs font-bold text-[#EFECE6]">
                                <i class="fas fa-bolt text-[#16A34A] mr-1.5"></i>Brevo SMTP / API Connection (Pre-filled with your Supabase Custom SMTP settings)
                            </div>
                            <span class="text-[11px] font-mono text-[#8E8E8E]">
                                Host: <strong class="text-[#EFECE6]">smtp-relay.brevo.com:587</strong> &middot; User: <strong class="text-[#EFECE6]">a53dd2001@smtp-brevo.com</strong>
                            </span>
                        </div>
                        <p class="text-[11px] text-[#8E8E8E]">
                            Supabase encrypts and hides your stored SMTP Password (<code class="text-[#EFECE6]">••••••••</code>) inside its own auth server, so the website cannot read it automatically. Paste the same Brevo SMTP Password (<code class="text-[#EFECE6]">xsmtpsib-...</code>) or API Key (<code class="text-[#EFECE6]">xkeysib-...</code>) once below—it saves permanently so you never have to enter it again.
                        </p>
                        <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div class="sm:col-span-7">
                                <input id="email-brevo-api-key" type="password" value="${escapeHtml(em.brevoApiKey)}" placeholder="Paste Brevo SMTP Password (xsmtpsib-...) or API Key (xkeysib-...)" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                            </div>
                            <div class="sm:col-span-3">
                                <input id="email-brevo-sender-email" type="email" value="${escapeHtml(em.brevoSenderEmail)}" placeholder="digital.ic.d3sign@gmail.com" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6] outline-none focus:border-[#EFECE6]" title="Verified Brevo Sender Email">
                            </div>
                            <div class="sm:col-span-2">
                                <button type="button" id="btn-save-brevo-key" class="w-full h-full px-3 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">
                                    Save Password
                                </button>
                            </div>
                        </div>
                    </div>
                ` : ''}

                <!-- Main Two-Column Split (Composer Left + Live Per-Respondent Preview Right) -->
                <div class="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#2E2E2E] custom-scroll">
                    <!-- Left Column: Recipients, Merge Tags, Composer & Delivery -->
                    <div class="lg:col-span-7 p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll">
                        <!-- 1. Target Audience & Recipient Checklist -->
                        <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <label class="text-xs font-bold text-[#EFECE6]">1. Target Recipients</label>
                                <span class="text-[11px] font-mono text-[#8E8E8E]">${activeRecipients.length} of ${targetEntries.length} with valid email selected</span>
                            </div>
                            <div class="flex flex-wrap gap-1.5">
                                <button type="button" data-email-target="filtered" class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${em.targetMode === 'filtered' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E] hover:border-[#EFECE6]/40'}">
                                    All Filtered (${filtered.length})
                                </button>
                                <button type="button" data-email-target="selected" ${selectedCount === 0 ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors disabled:opacity-40 ${em.targetMode === 'selected' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E] hover:border-[#EFECE6]/40'}">
                                    Selected (${selectedCount})
                                </button>
                                <button type="button" data-email-target="pending" class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${em.targetMode === 'pending' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#D97706] border-[#2E2E2E] hover:border-[#D97706]/40'}">
                                    Pending (${pendingCount})
                                </button>
                                <button type="button" data-email-target="accepted" class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${em.targetMode === 'accepted' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#16A34A] border-[#2E2E2E] hover:border-[#16A34A]/40'}">
                                    Accepted (${acceptedCount})
                                </button>
                                <button type="button" data-email-target="rejected" class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${em.targetMode === 'rejected' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#DC2626] border-[#2E2E2E] hover:border-[#DC2626]/40'}">
                                    Rejected (${rejectedCount})
                                </button>
                                ${em.singleSubId ? `
                                    <button type="button" data-email-target="single" class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${em.targetMode === 'single' ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E]'}">
                                        Single Respondent (1)
                                    </button>
                                ` : ''}
                            </div>

                            <!-- Compact Scrollable Recipient Checklist -->
                            <div class="max-h-32 overflow-y-auto bg-[#161616] border border-[#2E2E2E] rounded-xl divide-y divide-[#222222] custom-scroll">
                                ${targetEntries.length === 0 ? `
                                    <p class="p-3 text-xs text-[#8E8E8E] text-center">No respondents match this filter.</p>
                                ` : targetEntries.map((entry) => `
                                    <div class="flex items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-[#222222]/60">
                                        <label class="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                            <input type="checkbox" data-email-recip-toggle="${escapeHtml(entry.sub.id)}" ${entry.isIncluded ? 'checked' : ''} ${entry.hasValidEmail ? '' : 'disabled'} class="w-3.5 h-3.5 accent-[#EFECE6] shrink-0">
                                            <span class="font-bold text-[#EFECE6] truncate">${escapeHtml(entry.contact.name)}</span>
                                            <span class="font-mono text-[11px] ${entry.hasValidEmail ? 'text-[#8E8E8E]' : 'text-[#DC2626]'} truncate">
                                                &lt;${escapeHtml(entry.contact.email || 'No valid email')}&gt;
                                            </span>
                                        </label>
                                        <button type="button" data-email-preview-pick="${escapeHtml(entry.sub.id)}" class="px-2 py-0.5 rounded text-[10px] font-bold ${em.previewSubId === entry.sub.id ? 'bg-[#EFECE6] text-[#0D0D0D]' : 'bg-[#222222] text-[#8E8E8E] hover:text-[#EFECE6]'}">
                                            Preview
                                        </button>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <!-- 2. Quick Message Presets & Clickable Merge Tags -->
                        <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <label class="text-xs font-bold text-[#EFECE6]">2. Message Template &amp; Dynamic Respondent Data Tags</label>
                                <div class="flex flex-wrap gap-1">
                                    <button type="button" data-email-preset="confirmation" class="px-2 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">Confirmation</button>
                                    <button type="button" data-email-preset="accepted" class="px-2 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#16A34A] hover:border-[#16A34A]/40">Accepted</button>
                                    <button type="button" data-email-preset="reminder" class="px-2 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">Reminder</button>
                                    <button type="button" data-email-preset="status_update" class="px-2 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#D97706] hover:border-[#D97706]/40">Status Update</button>
                                </div>
                            </div>

                            <div class="space-y-1.5">
                                <p class="text-[11px] text-[#8E8E8E]">
                                    Click any tag below to insert that respondent's personal value into the active field (automatically personalized for each person):
                                </p>
                                <div class="flex flex-wrap gap-1.5">
                                    ${mergeTags.map((t) => `
                                        <button type="button" data-insert-merge-tag="${escapeHtml(t.tag)}" class="px-2 py-1 rounded-lg text-[11px] font-mono font-bold border transition-colors ${t.category === 'question' ? 'bg-[#161616] border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]' : 'bg-[#222222] border-[#2E2E2E] text-[#D4CFC6] hover:border-[#EFECE6]'}" title="Insert ${escapeHtml(t.label)} (${escapeHtml(t.tag)})">
                                            <i class="fas ${t.category === 'question' ? 'fa-tag text-[9px] text-[#8E8E8E]' : 'fa-bolt text-[9px] text-[#D97706]'} mr-1"></i>${escapeHtml(t.tag)}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>
                        </div>

                        <!-- 3. Email Content Fields -->
                        <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                            <label class="block text-xs font-bold text-[#EFECE6]">3. Compose Email Content</label>
                            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div class="sm:col-span-2">
                                    <label for="email-studio-subject" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Email Subject Line</label>
                                    <input id="email-studio-subject" data-merge-target="true" type="text" value="${escapeHtml(em.subject)}" placeholder="e.g. Registration Confirmed: {{form_title}}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                                </div>
                                <div>
                                    <label for="email-studio-badge" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Top Badge Pill</label>
                                    <input id="email-studio-badge" data-merge-target="true" type="text" value="${escapeHtml(em.badgeText)}" placeholder="e.g. Event Confirmation" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                                </div>
                            </div>

                            <div>
                                <label for="email-studio-heading" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Greeting / Headline</label>
                                <input id="email-studio-heading" data-merge-target="true" type="text" value="${escapeHtml(em.heading)}" placeholder="e.g. Hello {{name}}," class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-bold text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                            </div>

                            <div>
                                <label for="email-studio-body" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Message Body (supports {{name}}, {{email}}, and any question tag)</label>
                                <textarea id="email-studio-body" data-merge-target="true" rows="5" placeholder="Write your message here..." class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2.5 text-xs text-[#EFECE6] leading-relaxed outline-none focus:border-[#EFECE6] resize-y">${escapeHtml(em.bodyText)}</textarea>
                            </div>

                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div>
                                    <label for="email-studio-cta-label" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Action Button Label (Optional)</label>
                                    <input id="email-studio-cta-label" data-merge-target="true" type="text" value="${escapeHtml(em.ctaLabel)}" placeholder="e.g. Join WhatsApp Group" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                                </div>
                                <div>
                                    <label for="email-studio-cta-url" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Action Button Link URL (Optional)</label>
                                    <input id="email-studio-cta-url" data-merge-target="true" type="text" value="${escapeHtml(em.ctaUrl)}" placeholder="https://..." class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                                </div>
                            </div>

                            <!-- Personal Data Summary Card Selector -->
                            <div class="pt-2 border-t border-[#222222] space-y-2">
                                <label class="flex items-center gap-2 text-xs font-bold text-[#EFECE6] cursor-pointer">
                                    <input id="email-studio-include-summary" type="checkbox" ${em.includeSummaryBox ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                                    Include Personalized "Recorded Submission Details" Table in Email
                                </label>
                                ${em.includeSummaryBox ? `
                                    <div class="pl-6 space-y-1.5">
                                        <p class="text-[11px] text-[#8E8E8E]">Choose which fields from each respondent's submission appear inside their email summary card:</p>
                                        <div class="flex flex-wrap gap-1.5">
                                            ${fields.map((f) => {
                                                const checked = em.summaryFieldIds.includes(f.id);
                                                return `
                                                    <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer transition-colors ${checked ? 'bg-[#222222] border-[#EFECE6]/50 text-[#EFECE6] font-bold' : 'bg-[#161616] border-[#2E2E2E] text-[#8E8E8E]'}">
                                                        <input type="checkbox" data-summary-field-toggle="${escapeHtml(f.id)}" ${checked ? 'checked' : ''} class="w-3.5 h-3.5 accent-[#EFECE6]">
                                                        ${escapeHtml(f.label)}
                                                    </label>
                                                `;
                                            }).join('')}
                                        </div>
                                    </div>
                                ` : ''}
                            </div>
                        </div>
                    </div>

                    <!-- Right Column: Live Per-Recipient Branded Email Preview -->
                    <div class="lg:col-span-5 p-4 sm:p-5 bg-[#111111] flex flex-col space-y-3 overflow-y-auto custom-scroll">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="text-xs font-bold text-[#EFECE6]">
                                <i class="fas fa-eye mr-1.5 text-[#8E8E8E]"></i>Live Personalized Email Preview
                            </span>
                            <div class="flex items-center gap-1.5">
                                <button type="button" id="btn-copy-preview-html" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40" title="Copy personalized HTML for this recipient">
                                    <i class="fas fa-code mr-1"></i>Copy HTML
                                </button>
                                <button type="button" id="btn-open-gmail-compose" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40" title="Open in Gmail for this recipient">
                                    <i class="fab fa-google mr-1"></i>Gmail Compose
                                </button>
                            </div>
                        </div>

                        <!-- Recipient Switcher for Preview -->
                        <div class="p-2.5 rounded-xl bg-[#161616] border border-[#2E2E2E] space-y-2">
                            <div class="flex items-center gap-2">
                                <label for="email-preview-recipient-select" class="text-[11px] font-bold text-[#8E8E8E] shrink-0">Previewing As:</label>
                                <select id="email-preview-recipient-select" class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6] font-bold truncate">
                                    ${targetEntries.map((entry, idx) => `
                                        <option value="${escapeHtml(entry.sub.id)}" ${em.previewSubId === entry.sub.id ? 'selected' : ''}>
                                            #${idx + 1} — ${escapeHtml(entry.contact.name)} (${escapeHtml(entry.contact.email || 'no email')})
                                        </option>
                                    `).join('')}
                                </select>
                            </div>
                            <div class="text-[11px] space-y-0.5 pt-1 border-t border-[#222222]">
                                <p class="text-[#8E8E8E] truncate">To: <strong class="text-[#EFECE6] font-mono">${escapeHtml(previewRendered.recipientName)} &lt;${escapeHtml(previewRendered.recipientEmail || 'no-email')}&gt;</strong></p>
                                <p class="text-[#8E8E8E] truncate">Subject: <strong id="email-preview-subject-line" class="text-[#EFECE6]">${escapeHtml(previewRendered.subject)}</strong></p>
                            </div>
                        </div>

                        <!-- Rendered ZDC Monochrome Email Preview Frame -->
                        <div class="flex-1 min-h-[380px] rounded-xl border border-[#2E2E2E] overflow-hidden bg-[#0D0D0D]">
                            <iframe id="email-live-preview-iframe" title="ZDC Branded Email Preview" sandbox="allow-same-origin" class="w-full h-full min-h-[380px] border-0" srcdoc="${escapeHtml(previewRendered.html)}"></iframe>
                        </div>
                    </div>
                </div>

                <!-- Footer / Progress & Send Controls -->
                <div class="p-3.5 sm:p-4 border-t border-[#2E2E2E] bg-[#121212] flex flex-wrap items-center justify-between gap-3">
                    <div class="flex-1 min-w-[200px]">
                        ${em.sending ? `
                            <div class="space-y-1.5">
                                <div class="flex items-center justify-between text-xs font-mono">
                                    <span class="text-[#EFECE6] font-bold"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Sending personalized emails... (${em.progressDone}/${em.progressTotal})</span>
                                    <span class="text-[#16A34A]">Sent: ${em.sentCount}</span>
                                </div>
                                <div class="w-full h-2 rounded-full bg-[#222222] overflow-hidden">
                                    <div class="h-full bg-[#EFECE6] transition-all duration-200" style="width: ${em.progressTotal > 0 ? Math.round((em.progressDone / em.progressTotal) * 100) : 0}%"></div>
                                </div>
                            </div>
                        ` : em.lastError ? `
                            <p class="text-xs text-[#DC2626] font-bold"><i class="fas fa-exclamation-triangle mr-1"></i>${escapeHtml(em.lastError)}</p>
                        ` : em.sentCount > 0 ? `
                            <p class="text-xs text-[#16A34A] font-bold"><i class="fas fa-check-circle mr-1"></i>Successfully sent ${em.sentCount} personalized email(s)${em.failedCount > 0 ? ` (${em.failedCount} failed)` : ''}.</p>
                        ` : `
                            <p class="text-xs text-[#8E8E8E]">
                                Each recipient receives their own personalized email with their individual name, email, and form answers.
                            </p>
                        `}
                    </div>

                    <div class="flex flex-wrap items-center gap-2">
                        <button type="button" id="btn-download-mail-merge-pack" ${activeRecipients.length === 0 || em.sending ? 'disabled' : ''} class="px-3 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 disabled:opacity-40" title="Download all personalized HTML emails as an archive/bundle">
                            <i class="fas fa-download mr-1"></i>Download HTML Pack
                        </button>
                        <button type="button" id="btn-cancel-email-studio" ${em.sending ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6]">
                            Close
                        </button>
                        <button type="button" id="btn-send-personalized-emails" ${activeRecipients.length === 0 || em.sending ? 'disabled' : ''} class="px-5 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white disabled:opacity-40 flex items-center gap-1.5">
                            <i class="fas fa-paper-plane"></i>
                            Send to ${activeRecipients.length} Recipient${activeRecipients.length === 1 ? '' : 's'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function refreshEmailLivePreviewOnly(root, form, filtered) {
    const em = state.emailModal;
    if (!em?.open) return;
    const fields = getAllFieldsFromSchema(form?.schema_json);
    const targetEntries = getEmailCampaignTargetSubmissions(form, filtered);
    const activeRecipients = targetEntries.filter((e) => e.isIncluded);
    const previewEntry =
        targetEntries.find((e) => e.sub.id === em.previewSubId) ||
        activeRecipients[0] ||
        targetEntries[0] ||
        null;

    const previewSubmission = previewEntry?.sub || {
        id: 'sample_preview',
        submitted_at: new Date().toISOString(),
        respondent_name: 'Belal Hatem Arafat',
        respondent_email: 'belal.hatem14@gmail.com',
        review_status: 'accepted',
        answers_json: Object.fromEntries(fields.map((f) => [f.id, f.label]))
    };

    const rendered = buildZdcBrandedEmailHtml({
        form,
        submission: previewSubmission,
        subject: em.subject,
        badgeText: em.badgeText,
        heading: em.heading,
        bodyText: em.bodyText,
        ctaLabel: em.ctaLabel,
        ctaUrl: em.ctaUrl,
        includeSummaryBox: em.includeSummaryBox,
        summaryFieldIds: em.summaryFieldIds,
        footerNote: em.footerNote,
        siteOrigin: window.location.origin
    });

    const subjEl = root.querySelector('#email-preview-subject-line');
    if (subjEl) subjEl.textContent = rendered.subject;

    const iframe = root.querySelector('#email-live-preview-iframe');
    if (iframe) iframe.setAttribute('srcdoc', rendered.html);
}

async function sendSinglePersonalizedEmail(em, form, sub) {
    const rendered = buildZdcBrandedEmailHtml({
        form,
        submission: sub,
        subject: em.subject,
        badgeText: em.badgeText,
        heading: em.heading,
        bodyText: em.bodyText,
        ctaLabel: em.ctaLabel,
        ctaUrl: em.ctaUrl,
        includeSummaryBox: em.includeSummaryBox,
        summaryFieldIds: em.summaryFieldIds,
        footerNote: em.footerNote,
        siteOrigin: window.location.origin
    });

    if (!rendered.recipientEmail) {
        throw new Error(`Missing recipient email for ${rendered.recipientName}`);
    }

    const apiKey = String(em.brevoApiKey || '').trim();
    const senderEmail = String(em.brevoSenderEmail || 'digital.ic.d3sign@gmail.com').trim();
    const senderName = String(em.brevoSenderName || 'BUSLA ICD').trim();

    let sentViaBrevo = false;

    // 1. Try server-side Brevo SMTP / API relay (/api/email/send) first (supports both xsmtpsib-... SMTP Password and xkeysib-... API Key)
    try {
        const serverRes = await fetch('/api/email/send', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                brevoApiKey: apiKey || undefined,
                smtpHost: 'smtp-relay.brevo.com',
                smtpPort: 587,
                smtpUser: 'a53dd2001@smtp-brevo.com',
                senderEmail,
                senderName,
                toEmail: rendered.recipientEmail,
                toName: rendered.recipientName,
                subject: rendered.subject,
                htmlContent: rendered.html,
                textContent: rendered.plainText
            })
        });

        if (serverRes.status !== 404) {
            const data = await serverRes.json().catch(() => ({}));
            if (!serverRes.ok || !data?.ok) {
                throw new Error(data?.error || `Brevo error (${serverRes.status})`);
            }
            sentViaBrevo = true;
        }
    } catch (proxyErr) {
        if (proxyErr?.message && !/Failed to fetch|NetworkError|404/i.test(proxyErr.message)) {
            throw proxyErr;
        }
    }

    // 2. Fallback: Direct browser call to https://api.brevo.com/v3/smtp/email (supports CORS)
    if (!sentViaBrevo) {
        if (!apiKey) {
            throw new Error('Please paste your Brevo SMTP Password (xsmtpsib-...) or API Key (xkeysib-...) in the top bar once.');
        }

        const directRes = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'accept': 'application/json',
                'content-type': 'application/json',
                'api-key': apiKey
            },
            body: JSON.stringify({
                sender: {
                    name: senderName,
                    email: senderEmail
                },
                to: [
                    {
                        email: rendered.recipientEmail,
                        name: rendered.recipientName || rendered.recipientEmail
                    }
                ],
                subject: rendered.subject,
                htmlContent: rendered.html,
                textContent: rendered.plainText
            })
        });

        if (!directRes.ok) {
            const errData = await directRes.json().catch(() => ({}));
            throw new Error(errData?.message || `Brevo API error (${directRes.status})`);
        }
    }

    const interpolatedBody = interpolateEmailTemplate(em.bodyText, form, sub);
    if (em.alsoSendInAppNotification && sub.respondent_user_id) {
        try {
            await supabase.from('system_notifications').insert([{
                title: rendered.subject,
                content: interpolatedBody.slice(0, 500),
                type: 'info',
                target_leader_id: sub.respondent_user_id
            }]);
        } catch {
            // Non-blocking notification insert
        }
    }
}

async function executeEmailCampaignSend(form, filtered) {
    const em = state.emailModal;
    if (!em || em.sending) return;

    const targetEntries = getEmailCampaignTargetSubmissions(form, filtered);
    const activeRecipients = targetEntries.filter((e) => e.isIncluded);
    if (activeRecipients.length === 0) {
        notify('No recipients with valid email addresses selected.', 'error');
        return;
    }

    const apiKey = String(em.brevoApiKey || '').trim();
    if (!apiKey && !em.hasServerBrevoKey) {
        em.showBrevoConfig = true;
        em.lastError = 'Supabase hides your stored SMTP Password (••••••••) inside its own auth server. Paste your Brevo SMTP Password (xsmtpsib-...) or API Key (xkeysib-...) once in the top bar.';
        render();
        setTimeout(() => {
            document.getElementById('email-brevo-api-key')?.focus();
        }, 50);
        return;
    }

    if (apiKey) {
        try {
            localStorage.setItem('zdc_brevo_api_key', apiKey);
            localStorage.setItem('zdc_brevo_sender_email', em.brevoSenderEmail || 'digital.ic.d3sign@gmail.com');
            localStorage.setItem('zdc_brevo_sender_name', em.brevoSenderName || 'ZDC — Zagazig Digital Community');
        } catch {
            // Ignore storage write errors
        }
    }

    em.sending = true;
    em.progressDone = 0;
    em.progressTotal = activeRecipients.length;
    em.sentCount = 0;
    em.failedCount = 0;
    em.lastError = '';
    render();

    for (const entry of activeRecipients) {
        try {
            await sendSinglePersonalizedEmail(em, form, entry.sub);
            em.sentCount += 1;
        } catch (err) {
            em.failedCount += 1;
            em.lastError = err?.message || err?.text || String(err);
        }
        em.progressDone += 1;
        render();
    }

    em.sending = false;
    render();

    if (em.sentCount > 0) {
        notify(`Sent ${em.sentCount} personalized email(s) via Brevo!`, 'success');
    } else if (em.lastError) {
        notify(`Brevo email send failed: ${em.lastError}`, 'error');
    }
}

function downloadPersonalizedHtmlPack(form, filtered) {
    const em = state.emailModal;
    if (!em) return;
    const targetEntries = getEmailCampaignTargetSubmissions(form, filtered).filter((e) => e.isIncluded);
    if (targetEntries.length === 0) return;

    const rows = targetEntries.map((entry) => {
        const rendered = buildZdcBrandedEmailHtml({
            form,
            submission: entry.sub,
            subject: em.subject,
            badgeText: em.badgeText,
            heading: em.heading,
            bodyText: em.bodyText,
            ctaLabel: em.ctaLabel,
            ctaUrl: em.ctaUrl,
            includeSummaryBox: em.includeSummaryBox,
            summaryFieldIds: em.summaryFieldIds,
            footerNote: em.footerNote,
            siteOrigin: window.location.origin
        });
        return {
            name: rendered.recipientName,
            email: rendered.recipientEmail,
            subject: rendered.subject,
            html: rendered.html
        };
    });

    const combinedHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Personalized ZDC Email Campaign Pack (${rows.length} Recipients)</title>
<style>
  body { background: #090909; color: #EFECE6; font-family: system-ui, sans-serif; margin: 0; padding: 24px; }
  .pack-header { max-width: 720px; margin: 0 auto 24px auto; padding: 16px 20px; background: #161616; border: 1px solid #2E2E2E; border-radius: 12px; }
  .email-item { max-width: 720px; margin: 0 auto 32px auto; border: 1px solid #2E2E2E; border-radius: 14px; overflow: hidden; background: #121212; }
  .email-meta { padding: 12px 18px; border-bottom: 1px solid #2E2E2E; font-size: 12px; font-family: monospace; color: #A09D96; }
</style>
</head>
<body>
  <div class="pack-header">
    <h1 style="margin:0 0 6px 0;font-size:18px;">${escapeHtml(form.title)} — Personalized Email Campaign Pack</h1>
    <p style="margin:0;font-size:12px;color:#8E8E8E;">Generated ${rows.length} personalized ZDC HTML emails.</p>
  </div>
  ${rows.map((r, i) => `
    <div class="email-item">
      <div class="email-meta">
        <strong>#${i + 1} To:</strong> ${escapeHtml(r.name)} &lt;${escapeHtml(r.email)}&gt;<br/>
        <strong>Subject:</strong> ${escapeHtml(r.subject)}
      </div>
      <div>${r.html}</div>
    </div>
  `).join('')}
</body>
</html>`;

    const blob = new Blob([combinedHtml], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeSlug(form.slug || form.title || 'zdc-form')}-personalized-emails.html`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Downloaded ${rows.length} personalized HTML emails`, 'success');
}

// ============================================================================
// WHATSAPP DIRECT MESSAGING & PINNED TEMPLATE AUTOMATION STUDIO
// ============================================================================

function getWhatsAppStorageKey(formId) {
    return `zdc_forms_wa_template_${formId || 'default'}`;
}

function getPinnedWhatsAppConfig(formId) {
    const fallback = {
        pinned: false,
        message: '',
        countryCode: '20'
    };
    try {
        const raw = localStorage.getItem(getWhatsAppStorageKey(formId));
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return {
            pinned: Boolean(parsed?.pinned && String(parsed?.message || '').trim()),
            message: String(parsed?.message || ''),
            countryCode: String(parsed?.countryCode || '20').replace(/\D/g, '') || '20'
        };
    } catch {
        return fallback;
    }
}

function savePinnedWhatsAppConfig(formId, config) {
    try {
        localStorage.setItem(
            getWhatsAppStorageKey(formId),
            JSON.stringify({
                pinned: Boolean(config?.pinned),
                message: String(config?.message || ''),
                countryCode: String(config?.countryCode || '20').replace(/\D/g, '') || '20'
            })
        );
    } catch {
        // Ignore storage write errors
    }
}

function getDefaultWhatsAppPresets(form) {
    const title = form?.title || 'ZDC Form';
    return {
        arabic_welcome: {
            label: 'أهلاً وتأكيد (عربي)',
            message: `أهلاً بك يا {{name}} 👋\n\nتم استلام تسجيلك بنجاح في *${title}*.\n\nبياناتك المسجلة:\n• الإيميل: {{email}}\n• رقم الهاتف: {{phone}}\n\nنتشرف بوجودك معنا في Zagazig Digital Community (ZDC) 🚀`
        },
        confirmation: {
            label: 'Confirmation',
            message: `Hello {{name}} 👋\n\nThank you for registering for *{{form_title}}*.\nYour submission has been received and is currently *{{status}}*.\n\nWe will keep you updated with the next steps shortly.\n— Zagazig Digital Community (ZDC)`
        },
        accepted: {
            label: 'Accepted',
            message: `Congratulations {{name}}! 🎉\n\nYour registration for *{{form_title}}* has been *ACCEPTED*.\nPlease reply to confirm your attendance.\n\n— ZDC Team`
        },
        reminder: {
            label: 'Reminder',
            message: `Hi {{name}}! ⏰\n\nQuick reminder regarding *{{form_title}}*.\nWe look forward to seeing you soon!\n\n— Zagazig Digital Community (ZDC)`
        }
    };
}

function launchDirectWhatsAppForSubmission(form, sub, overrideMessage = null, overrideCountryCode = null) {
    const pinnedCfg = getPinnedWhatsAppConfig(form?.id);
    const countryCode = overrideCountryCode || pinnedCfg.countryCode || '20';
    const contact = resolveSubmissionContact(form, sub);
    const normalizedPhone = normalizeWhatsAppPhone(contact.phone, countryCode);

    if (!normalizedPhone) {
        notify(`No valid phone number found for ${contact.name || 'this respondent'}.`, 'error');
        return false;
    }

    let rawTemplate = '';
    if (overrideMessage !== null) {
        rawTemplate = String(overrideMessage);
    } else if (pinnedCfg.pinned && pinnedCfg.message.trim()) {
        rawTemplate = pinnedCfg.message;
    }

    const personalizedMsg = rawTemplate.trim()
        ? interpolateEmailTemplate(rawTemplate, form, sub)
        : '';

    const waUrl = buildWhatsAppDirectUrl(normalizedPhone, personalizedMsg, countryCode);
    if (!waUrl) {
        notify('Could not build WhatsApp link for this phone number.', 'error');
        return false;
    }

    state.whatsappSentIds.add(sub.id);
    openExternalUrl(waUrl);

    if (personalizedMsg) {
        notify(`Opened WhatsApp for ${contact.name} with personalized message`, 'success');
    } else {
        notify(`Opened WhatsApp chat for ${contact.name} (Pin a template in WhatsApp Studio for auto-filled messages)`, 'success');
    }
    return true;
}

function openWhatsAppStudioModal(form, options = {}) {
    const pinnedCfg = getPinnedWhatsAppConfig(form?.id);
    const presets = getDefaultWhatsAppPresets(form);
    const initialMsg = pinnedCfg.message.trim() || presets.arabic_welcome.message;
    const singleSubId = options.singleSubId || null;

    let targetMode = options.targetMode || 'filtered';
    if (singleSubId) targetMode = 'single';
    else if (!options.targetMode && state.selectedSubmissionIds.size > 0) targetMode = 'selected';

    state.whatsappModal = {
        open: true,
        targetMode,
        singleSubId,
        previewSubId: singleSubId || null,
        message: initialMsg,
        countryCode: pinnedCfg.countryCode || '20',
        pinned: pinnedCfg.pinned,
        presetKey: pinnedCfg.message.trim() ? 'custom' : 'arabic_welcome'
    };
    render();
}

function getWhatsAppTargetSubmissions(form, filtered) {
    const wm = state.whatsappModal;
    if (!wm) return [];
    const cc = wm.countryCode || '20';

    let base = [];
    if (wm.targetMode === 'single' && wm.singleSubId) {
        const found = state.submissions.find((s) => s.id === wm.singleSubId);
        if (found) base = [found];
    } else if (wm.targetMode === 'selected') {
        base = state.submissions.filter((s) => state.selectedSubmissionIds.has(s.id));
    } else if (wm.targetMode === 'pending') {
        base = filtered.filter((s) => (s.review_status || 'pending') === 'pending');
    } else if (wm.targetMode === 'accepted') {
        base = filtered.filter((s) => s.review_status === 'accepted');
    } else if (wm.targetMode === 'rejected') {
        base = filtered.filter((s) => s.review_status === 'rejected');
    } else {
        base = filtered;
    }

    return base.map((sub) => {
        const contact = resolveSubmissionContact(form, sub);
        const waDigits = normalizeWhatsAppPhone(contact.phone, cc);
        return {
            sub,
            contact,
            waDigits,
            hasPhone: Boolean(waDigits),
            isSent: state.whatsappSentIds.has(sub.id)
        };
    });
}

function renderWhatsAppStudioModal(form, filtered) {
    const wm = state.whatsappModal;
    if (!wm?.open) return '';

    const mergeTags = getEmailMergeTags(form);
    const systemTags = mergeTags.filter((t) => t.category === 'system');
    const questionTags = mergeTags.filter((t) => t.category === 'question');
    const presets = getDefaultWhatsAppPresets(form);

    const allTargetEntries = getWhatsAppTargetSubmissions(form, filtered);
    const reachable = allTargetEntries.filter((e) => e.hasPhone);
    const missingPhoneCount = allTargetEntries.length - reachable.length;
    const sentCount = reachable.filter((e) => e.isSent).length;
    const nextUnsent = reachable.find((e) => !e.isSent) || null;

    const previewEntry =
        reachable.find((e) => e.sub.id === wm.previewSubId) ||
        reachable[0] ||
        allTargetEntries[0] ||
        null;

    const previewSub = previewEntry?.sub || {
        id: 'sample_wa',
        submitted_at: new Date().toISOString(),
        respondent_name: 'Mohamed Afifi Hassan',
        respondent_email: 'mohamedafifi6464@gmail.com',
        review_status: 'accepted',
        answers_json: {}
    };
    const previewContact = previewEntry?.contact || resolveSubmissionContact(form, previewSub);
    const previewPhoneDigits = previewEntry?.waDigits || normalizeWhatsAppPhone(previewContact.phone || '01069087162', wm.countryCode);
    const resolvedPreviewMsg = interpolateEmailTemplate(wm.message, form, previewSub);

    const targetModes = [
        { id: 'filtered', label: `Filtered (${filtered.length})` },
        { id: 'selected', label: `Selected (${state.selectedSubmissionIds.size})`, disabled: state.selectedSubmissionIds.size === 0 },
        { id: 'pending', label: 'Pending' },
        { id: 'accepted', label: 'Accepted' },
        { id: 'rejected', label: 'Rejected' }
    ];
    if (wm.singleSubId) {
        targetModes.unshift({ id: 'single', label: 'Single Respondent' });
    }

    return `
        <div id="whatsapp-studio-overlay" role="dialog" aria-modal="true" aria-labelledby="wa-studio-title" class="fixed inset-0 w-screen h-[100dvh] z-[9999] bg-black/88 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl w-full max-w-5xl max-h-[93dvh] flex flex-col overflow-hidden shadow-2xl my-auto">
                <!-- Header -->
                <div class="p-4 sm:p-5 border-b border-[#2E2E2E] bg-[#121212] flex items-start justify-between gap-3 shrink-0">
                    <div class="min-w-0 space-y-1">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#16A34A]/15 border border-[#16A34A]/40 text-[10px] font-mono font-bold uppercase tracking-wider text-[#4ADE80]">
                                <i class="fab fa-whatsapp"></i>WhatsApp Automation Studio
                            </span>
                            <span class="text-xs font-mono text-[#EFECE6] font-bold">
                                ${reachable.length} reachable${missingPhoneCount > 0 ? ` · ${missingPhoneCount} no phone` : ''}
                            </span>
                            ${wm.pinned ? `
                                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EFECE6]/10 border border-[#EFECE6]/30 text-[10px] font-bold text-[#EFECE6]">
                                    <i class="fas fa-thumbtack text-[9px] text-[#4ADE80]"></i>Template Pinned
                                </span>
                            ` : ''}
                        </div>
                        <h3 id="wa-studio-title" class="text-sm sm:text-lg font-extrabold text-[#EFECE6] truncate">
                            Direct Personalized WhatsApp — ${escapeHtml(form.title)}
                        </h3>
                    </div>
                    <button type="button" id="btn-close-wa-studio" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center shrink-0" aria-label="Close WhatsApp studio">
                        <i class="fas fa-times"></i>
                    </button>
                </div>

                <!-- 2-Column Responsive Body -->
                <div class="flex-1 overflow-y-auto p-4 sm:p-5 custom-scroll">
                    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
                        <!-- Left Column: Template Builder, Merge Tags, Pinning -->
                        <div class="lg:col-span-7 space-y-4">
                            <!-- Target Scope & Country Code -->
                            <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <span class="text-[11px] font-bold uppercase tracking-wider text-[#8E8E8E]">1. Target Respondents</span>
                                    <div class="flex items-center gap-1.5">
                                        <label for="wa-studio-cc" class="text-[11px] text-[#8E8E8E]">Default Country Code:</label>
                                        <div class="relative flex items-center">
                                            <span class="absolute left-2 text-xs font-mono text-[#8E8E8E]">+</span>
                                            <input id="wa-studio-cc" type="text" value="${escapeHtml(wm.countryCode)}" maxlength="4" class="w-16 bg-[#161616] border border-[#2E2E2E] rounded-lg pl-5 pr-2 py-1 text-xs font-mono text-[#EFECE6] outline-none focus:border-[#4ADE80]">
                                        </div>
                                    </div>
                                </div>
                                <div class="flex flex-wrap gap-1.5">
                                    ${targetModes.map((m) => `
                                        <button type="button" data-wa-target="${m.id}" ${m.disabled ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors disabled:opacity-35 ${wm.targetMode === m.id ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#EFECE6] border-[#2E2E2E] hover:border-[#EFECE6]/40'}">
                                            ${escapeHtml(m.label)}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>

                            <!-- Quick Presets -->
                            <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-2.5">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="text-[11px] font-bold uppercase tracking-wider text-[#8E8E8E]">2. Quick Presets</span>
                                    <span class="text-[10px] text-[#6E6B65]">Auto-personalizes per user</span>
                                </div>
                                <div class="flex flex-wrap gap-1.5">
                                    ${Object.entries(presets).map(([key, p]) => `
                                        <button type="button" data-wa-preset="${key}" class="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${wm.presetKey === key ? 'bg-[#16A34A]/20 border-[#16A34A]/60 text-[#4ADE80]' : 'bg-[#161616] border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40'}">
                                            ${escapeHtml(p.label)}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>

                            <!-- Dynamic Parameters & Message Composer -->
                            <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                                <div class="flex items-center justify-between gap-2">
                                    <label for="wa-studio-message" class="text-[11px] font-bold uppercase tracking-wider text-[#8E8E8E]">3. Personalized Message Template</label>
                                    <span class="text-[10px] text-[#6E6B65]">Click any parameter to insert</span>
                                </div>

                                <!-- Parameter Chips -->
                                <div class="flex flex-wrap gap-1.5">
                                    ${systemTags.map((t) => `
                                        <button type="button" data-wa-insert-tag="${escapeHtml(t.tag)}" class="px-2 py-1 rounded-lg bg-[#161616] border border-[#2E2E2E] hover:border-[#4ADE80]/60 text-[11px] font-mono text-[#EFECE6] transition-colors" title="Insert ${escapeHtml(t.label)}">
                                            ${escapeHtml(t.tag)}
                                        </button>
                                    `).join('')}
                                    ${questionTags.map((t) => `
                                        <button type="button" data-wa-insert-tag="${escapeHtml(t.tag)}" class="px-2 py-1 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/35 hover:border-[#4ADE80] text-[11px] font-mono text-[#4ADE80] transition-colors" title="Insert answer for ${escapeHtml(t.label)}">
                                            ${escapeHtml(t.tag)}
                                        </button>
                                    `).join('')}
                                </div>

                                <textarea id="wa-studio-message" rows="6" dir="auto" placeholder="Write your WhatsApp message... Use {{name}}, {{phone}}, {{University}}, etc." class="w-full bg-[#161616] border border-[#2E2E2E] rounded-xl p-3 text-xs sm:text-sm text-[#EFECE6] leading-relaxed outline-none focus:border-[#4ADE80] resize-y">${escapeHtml(wm.message)}</textarea>

                                <!-- Pin Template Bar -->
                                <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#222222]">
                                    <p class="text-[11px] text-[#8E8E8E] max-w-md">
                                        <i class="fas fa-thumbtack text-[#4ADE80] mr-1"></i>
                                        ${wm.pinned
                                            ? 'Pinned! Clicking any green WhatsApp button in this form automatically fills this personalized message.'
                                            : 'Pin this message so every 1-click WhatsApp button in this form opens with this personalized text.'}
                                    </p>
                                    <div class="flex items-center gap-1.5 shrink-0">
                                        ${wm.pinned ? `
                                            <button type="button" id="btn-wa-unpin-template" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#8E8E8E] hover:text-[#EFECE6]">
                                                Unpin
                                            </button>
                                        ` : ''}
                                        <button type="button" id="btn-wa-pin-template" class="px-3.5 py-1.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white inline-flex items-center gap-1.5">
                                            <i class="fas fa-thumbtack text-[11px]"></i>${wm.pinned ? 'Update Pinned' : 'Save & Pin Template'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Right Column: Live WhatsApp Preview + Rapid-Send Queue -->
                        <div class="lg:col-span-5 space-y-4">
                            <!-- Live Preview Card -->
                            <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="text-[11px] font-bold uppercase tracking-wider text-[#8E8E8E]">Live Chat Preview</span>
                                    ${reachable.length > 0 ? `
                                        <select id="wa-preview-recipient-select" class="max-w-[190px] bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1 text-[11px] text-[#EFECE6] truncate">
                                            ${reachable.map((e) => `<option value="${escapeHtml(e.sub.id)}" ${previewEntry?.sub?.id === e.sub.id ? 'selected' : ''}>${escapeHtml(e.contact.name)} (${escapeHtml(e.contact.phone)})</option>`).join('')}
                                        </select>
                                    ` : ''}
                                </div>

                                <!-- WhatsApp Chat Bubble Simulation -->
                                <div class="rounded-xl bg-[#0B141A] border border-[#1F2C33] p-3 space-y-2">
                                    <div class="flex items-center justify-between gap-2 pb-2 border-b border-[#1F2C33]">
                                        <div class="min-w-0">
                                            <p id="wa-preview-name" class="text-xs font-bold text-[#EFECE6] truncate">${escapeHtml(previewContact.name || 'Respondent')}</p>
                                            <p id="wa-preview-phone" class="text-[10px] font-mono text-[#8696A0]">${previewPhoneDigits ? `+${escapeHtml(previewPhoneDigits)}` : 'No valid phone detected'}</p>
                                        </div>
                                        <i class="fab fa-whatsapp text-[#25D366] text-base"></i>
                                    </div>
                                    <div class="flex justify-end">
                                        <div id="wa-live-preview-bubble" dir="auto" class="max-w-[95%] rounded-xl rounded-tr-none bg-[#005C4B] text-[#E9EDEF] px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words shadow-sm">${escapeHtml(resolvedPreviewMsg || '(Empty message — opens chat directly)')}</div>
                                    </div>
                                </div>

                                <div class="flex items-center gap-2">
                                    <button type="button" id="btn-wa-copy-preview" class="flex-1 px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                        <i class="fas fa-copy mr-1"></i>Copy Text
                                    </button>
                                    <button type="button" id="btn-wa-open-preview" ${!previewEntry?.hasPhone ? 'disabled' : ''} class="flex-1 px-3 py-1.5 rounded-xl bg-[#16A34A] text-white text-xs font-extrabold hover:bg-[#15803D] disabled:opacity-40 inline-flex items-center justify-center gap-1.5">
                                        <i class="fab fa-whatsapp text-sm"></i>Open Chat
                                    </button>
                                </div>
                            </div>

                            <!-- Rapid-Send Queue -->
                            <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-2.5">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="text-[11px] font-bold uppercase tracking-wider text-[#8E8E8E]">Rapid-Send Queue</span>
                                    <span class="text-[11px] font-mono text-[#4ADE80] font-bold">${sentCount}/${reachable.length} opened</span>
                                </div>

                                ${reachable.length === 0 ? `
                                    <div class="p-4 rounded-xl bg-[#161616] border border-[#2E2E2E] text-center space-y-1">
                                        <i class="fas fa-phone-slash text-[#5A5A5A] text-lg"></i>
                                        <p class="text-xs font-bold text-[#EFECE6]">No Phone Numbers Found</p>
                                        <p class="text-[11px] text-[#8E8E8E]">Add a Phone field to this form or adjust your audience filter.</p>
                                    </div>
                                ` : `
                                    <div class="space-y-1.5 max-h-56 overflow-y-auto custom-scroll pr-1">
                                        ${reachable.map((entry) => `
                                            <div class="p-2.5 rounded-xl bg-[#161616] border ${entry.isSent ? 'border-[#16A34A]/40' : 'border-[#2E2E2E]'} flex items-center justify-between gap-2">
                                                <button type="button" data-wa-preview-pick="${entry.sub.id}" class="min-w-0 flex-1 text-left">
                                                    <p class="text-xs font-bold text-[#EFECE6] truncate">${escapeHtml(entry.contact.name)}</p>
                                                    <p class="text-[10px] font-mono text-[#8E8E8E] truncate">+${escapeHtml(entry.waDigits)}</p>
                                                </button>
                                                <button type="button" data-wa-queue-send="${entry.sub.id}" class="px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1 transition-colors ${entry.isSent ? 'bg-[#16A34A]/15 border border-[#16A34A]/45 text-[#4ADE80]' : 'bg-[#16A34A] text-white hover:bg-[#15803D]'}">
                                                    <i class="fab fa-whatsapp"></i>${entry.isSent ? 'Sent ✓' : 'Send'}
                                                </button>
                                            </div>
                                        `).join('')}
                                    </div>
                                `}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Sticky Footer -->
                <div class="p-3.5 sm:p-4 border-t border-[#2E2E2E] bg-[#121212] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                    <div class="text-[11px] text-[#8E8E8E] font-mono">
                        ${nextUnsent ? `Next up: <span class="text-[#EFECE6] font-bold">${escapeHtml(nextUnsent.contact.name)}</span>` : reachable.length > 0 ? 'All recipients in queue have been opened!' : '0 reachable phone numbers'}
                    </div>
                    <div class="flex items-center gap-2">
                        <button type="button" id="btn-cancel-wa-studio" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6]">Close</button>
                        <button type="button" id="btn-wa-send-next" ${!nextUnsent ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-[#16A34A] text-white text-xs font-extrabold hover:bg-[#15803D] disabled:opacity-40 inline-flex items-center gap-1.5">
                            <i class="fab fa-whatsapp text-sm"></i>Send Next Unsent
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function refreshWhatsAppLivePreviewOnly(portal, form, filtered) {
    const wm = state.whatsappModal;
    if (!wm?.open) return;
    const allEntries = getWhatsAppTargetSubmissions(form, filtered);
    const reachable = allEntries.filter((e) => e.hasPhone);
    const previewEntry = reachable.find((e) => e.sub.id === wm.previewSubId) || reachable[0] || allEntries[0] || null;
    const previewSub = previewEntry?.sub || {
        id: 'sample_wa',
        submitted_at: new Date().toISOString(),
        respondent_name: 'Mohamed Afifi Hassan',
        respondent_email: 'mohamedafifi6464@gmail.com',
        review_status: 'accepted',
        answers_json: {}
    };
    const resolved = interpolateEmailTemplate(wm.message, form, previewSub);
    const bubble = portal.querySelector('#wa-live-preview-bubble');
    if (bubble) bubble.textContent = resolved || '(Empty message — opens chat directly)';
}

function bindResponsesEvents(root, form, fields, filtered, analytics, shareUrl) {
    root.querySelector('#btn-resp-back')?.addEventListener('click', () => {
        state.view = 'directory';
        fetchFormsDirectory();
    });

    root.querySelector('#btn-resp-copy-link')?.addEventListener('click', () => copyText(shareUrl));

    root.querySelectorAll('[data-resp-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.responsesTab = btn.getAttribute('data-resp-tab');
            render();
        });
    });

    // Filters
    root.querySelector('#resp-filter-search')?.addEventListener('input', (e) => {
        state.respFilters.search = e.target.value;
        render();
        const inp = getRoot()?.querySelector('#resp-filter-search');
        if (inp) {
            inp.focus();
            inp.setSelectionRange(state.respFilters.search.length, state.respFilters.search.length);
        }
    });
    root.querySelector('#resp-filter-status')?.addEventListener('change', (e) => {
        state.respFilters.reviewStatus = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-role')?.addEventListener('change', (e) => {
        state.respFilters.role = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-from')?.addEventListener('change', (e) => {
        state.respFilters.dateFrom = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-to')?.addEventListener('change', (e) => {
        state.respFilters.dateTo = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-field-id')?.addEventListener('change', (e) => {
        state.respFilters.fieldId = e.target.value;
        if (!e.target.value) state.respFilters.fieldValue = '';
        render();
    });
    root.querySelector('#resp-filter-field-val')?.addEventListener('input', (e) => {
        state.respFilters.fieldValue = e.target.value;
        render();
        const inp = getRoot()?.querySelector('#resp-filter-field-val');
        if (inp) {
            inp.focus();
            inp.setSelectionRange(state.respFilters.fieldValue.length, state.respFilters.fieldValue.length);
        }
    });
    root.querySelector('#btn-resp-reset-filters')?.addEventListener('click', () => {
        state.respFilters = { search: '', reviewStatus: 'all', role: 'all', dateFrom: '', dateTo: '', fieldId: '', fieldValue: '' };
        render();
    });

    // Bulk selection & actions
    root.querySelector('#resp-select-all')?.addEventListener('change', (e) => {
        if (e.target.checked) filtered.forEach((s) => state.selectedSubmissionIds.add(s.id));
        else filtered.forEach((s) => state.selectedSubmissionIds.delete(s.id));
        render();
    });
    root.querySelectorAll('[data-select-sub]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const id = chk.getAttribute('data-select-sub');
            if (chk.checked) state.selectedSubmissionIds.add(id);
            else state.selectedSubmissionIds.delete(id);
            render();
        });
    });

    root.querySelectorAll('[data-bulk-status]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const status = btn.getAttribute('data-bulk-status');
            const ids = Array.from(state.selectedSubmissionIds);
            if (!ids.length) return;
            const { data: userRes } = await supabase.auth.getUser();
            const { error } = await supabase
                .from('form_submissions')
                .update({
                    review_status: status,
                    reviewed_by: userRes?.user?.id || null,
                    reviewed_at: new Date().toISOString()
                })
                .in('id', ids);
            if (error) {
                notify(`Bulk update failed: ${error.message}`, 'error');
                return;
            }
            notify(`Updated ${ids.length} responses to ${status}`, 'success');
            await fetchFormSubmissions(form.id);
        });
    });

    root.querySelector('#btn-bulk-delete-subs')?.addEventListener('click', async () => {
        const ids = Array.from(state.selectedSubmissionIds);
        if (!ids.length) return;
        const ok = await confirmDialog('Delete Responses', `Delete ${ids.length} selected response(s)? This cannot be undone.`);
        if (!ok) return;
        const { error } = await supabase.from('form_submissions').delete().in('id', ids);
        if (error) {
            notify(`Bulk delete failed: ${error.message}`, 'error');
            return;
        }
        notify(`Deleted ${ids.length} responses`, 'success');
        await fetchFormSubmissions(form.id);
    });

    // Copy single response or multiple selected responses
    root.querySelector('#btn-bulk-copy-subs')?.addEventListener('click', () => {
        const selectedSubs = filtered.filter((s) => state.selectedSubmissionIds.has(s.id));
        const fallbackSubs = selectedSubs.length
            ? selectedSubs
            : state.submissions.filter((s) => state.selectedSubmissionIds.has(s.id));
        if (!fallbackSubs.length) return;
        const formatted = formatMultipleSubmissionsForCopy(form, fallbackSubs);
        copyText(formatted, `Copied ${fallbackSubs.length} selected response${fallbackSubs.length === 1 ? '' : 's'} to clipboard`);
    });

    root.querySelectorAll('[data-copy-single-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const sub = state.submissions.find((s) => s.id === btn.getAttribute('data-copy-single-sub'));
            if (!sub) return;
            const contact = resolveSubmissionContact(form, sub);
            copyText(formatSubmissionForCopy(form, sub), `Copied response data for ${contact.name || 'respondent'}`);
        });
    });

    // Direct WhatsApp send & WhatsApp Automation Studio triggers
    root.querySelector('#btn-open-whatsapp-studio')?.addEventListener('click', () => {
        openWhatsAppStudioModal(form, {
            targetMode: state.selectedSubmissionIds.size > 0 ? 'selected' : 'filtered'
        });
    });
    root.querySelector('#btn-bulk-whatsapp-subs')?.addEventListener('click', () => {
        openWhatsAppStudioModal(form, { targetMode: 'selected' });
    });
    root.querySelectorAll('[data-wa-direct-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const sub = state.submissions.find((s) => s.id === btn.getAttribute('data-wa-direct-sub'));
            if (!sub) return;
            if (launchDirectWhatsAppForSubmission(form, sub)) {
                render();
            }
        });
    });

    // Open Custom Column Export Modal for Excel & CSV
    root.querySelector('#btn-export-xlsx')?.addEventListener('click', () => {
        openExportConfigModal(form, 'xlsx');
    });
    root.querySelector('#btn-export-csv')?.addEventListener('click', () => {
        openExportConfigModal(form, 'csv');
    });

    root.querySelector('#btn-print-summary')?.addEventListener('click', () => {
        triggerPrintReport(form, fields, filtered, null);
    });

    // Open Email Studio Modal (Top bar, Bulk bar, Single row)
    root.querySelector('#btn-open-email-studio')?.addEventListener('click', () => {
        openEmailCampaignModal(form, {
            targetMode: state.selectedSubmissionIds.size > 0 ? 'selected' : 'filtered'
        });
    });
    root.querySelector('#btn-bulk-email-subs')?.addEventListener('click', () => {
        openEmailCampaignModal(form, { targetMode: 'selected' });
    });
    root.querySelectorAll('[data-email-single-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const subId = btn.getAttribute('data-email-single-sub');
            if (subId) {
                openEmailCampaignModal(form, { singleSubId: subId });
            }
        });
    });

    // Modal portal container (direct child of document.body)
    const portal = getOrCreateFormsModalPortal();

    // Bind Export Config Modal Events (inside portal)
    if (state.exportModal?.open) {
        const closeExportModal = () => {
            state.exportModal = null;
            render();
        };
        portal.querySelector('#export-config-overlay')?.addEventListener('click', (e) => {
            if (e.target.id === 'export-config-overlay') closeExportModal();
        });
        portal.querySelector('#btn-close-export-modal')?.addEventListener('click', closeExportModal);
        portal.querySelector('#btn-cancel-export-modal')?.addEventListener('click', closeExportModal);

        portal.querySelectorAll('[data-export-format]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.exportModal.format = btn.getAttribute('data-export-format');
                render();
            });
        });

        portal.querySelectorAll('[data-export-scope]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.exportModal.scope = btn.getAttribute('data-export-scope');
                render();
            });
        });

        portal.querySelectorAll('[data-export-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const preset = btn.getAttribute('data-export-preset');
                const allCols = getAvailableExportColumns(form);
                if (preset === 'all') {
                    state.exportModal.selectedKeys = new Set(allCols.map((c) => c.key));
                } else if (preset === 'questions_only') {
                    state.exportModal.selectedKeys = new Set(
                        allCols.filter((c) => c.category === 'question').map((c) => c.key)
                    );
                } else if (preset === 'contact_only') {
                    const contactKeys = allCols
                        .filter(
                            (c) =>
                                c.key === 'meta:respondent_name' ||
                                c.key === 'meta:respondent_email' ||
                                c.key === 'meta:review_status' ||
                                c.key === 'meta:submitted_at' ||
                                /(name|email|phone|mobile|whatsapp|الاسم|بريد|تليفون|هاتف|موبايل)/i.test(c.label)
                        )
                        .map((c) => c.key);
                    state.exportModal.selectedKeys = new Set(contactKeys);
                } else if (preset === 'none') {
                    state.exportModal.selectedKeys = new Set();
                }
                saveExportColumnPrefs(form);
                render();
            });
        });

        portal.querySelectorAll('[data-export-col-toggle]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const key = chk.getAttribute('data-export-col-toggle');
                if (chk.checked) state.exportModal.selectedKeys.add(key);
                else state.exportModal.selectedKeys.delete(key);
                saveExportColumnPrefs(form);
                render();
            });
        });

        portal.querySelectorAll('[data-export-col-move]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.getAttribute('data-export-col-move');
                const dir = btn.getAttribute('data-dir');
                const list = [...state.exportModal.orderedKeys];
                const idx = list.indexOf(key);
                if (idx === -1) return;
                const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
                if (swapIdx < 0 || swapIdx >= list.length) return;
                [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
                state.exportModal.orderedKeys = list;
                saveExportColumnPrefs(form);
                render();
            });
        });

        portal.querySelector('#btn-confirm-custom-export')?.addEventListener('click', () => {
            executeCustomExport(form, filtered);
        });
    }

    // Bind Email Studio Modal Events (inside portal)
    if (state.emailModal?.open) {
        const em = state.emailModal;
        const closeEmailStudio = () => {
            if (em.sending) return;
            state.emailModal = null;
            render();
        };
        portal.querySelector('#email-studio-overlay')?.addEventListener('click', (e) => {
            if (e.target.id === 'email-studio-overlay') closeEmailStudio();
        });
        portal.querySelector('#btn-close-email-studio')?.addEventListener('click', closeEmailStudio);
        portal.querySelector('#btn-cancel-email-studio')?.addEventListener('click', closeEmailStudio);

        portal.querySelectorAll('[data-email-target]').forEach((btn) => {
            btn.addEventListener('click', () => {
                em.targetMode = btn.getAttribute('data-email-target');
                render();
            });
        });

        portal.querySelectorAll('[data-email-recip-toggle]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const subId = chk.getAttribute('data-email-recip-toggle');
                if (chk.checked) em.excludedSubIds.delete(subId);
                else em.excludedSubIds.add(subId);
                render();
            });
        });

        portal.querySelectorAll('[data-email-preview-pick]').forEach((btn) => {
            btn.addEventListener('click', () => {
                em.previewSubId = btn.getAttribute('data-email-preview-pick');
                render();
            });
        });

        portal.querySelector('#email-preview-recipient-select')?.addEventListener('change', (e) => {
            em.previewSubId = e.target.value;
            render();
        });

        portal.querySelectorAll('[data-email-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.getAttribute('data-email-preset');
                const presets = getEmailPresetsForForm(form);
                const p = presets[key];
                if (!p) return;
                em.presetKey = key;
                em.subject = p.subject;
                em.badgeText = p.badgeText;
                em.heading = p.heading;
                em.bodyText = p.bodyText;
                em.ctaLabel = p.ctaLabel;
                em.ctaUrl = p.ctaUrl;
                render();
            });
        });

        // Track focused input so merge tag chips insert at cursor position
        portal.querySelectorAll('[data-merge-target="true"]').forEach((inp) => {
            inp.addEventListener('focus', () => {
                em.activeInputId = inp.id;
            });
        });

        const bindLiveField = (selector, stateProp) => {
            const el = portal.querySelector(selector);
            el?.addEventListener('input', (e) => {
                em[stateProp] = e.target.value;
                refreshEmailLivePreviewOnly(portal, form, filtered);
            });
        };
        bindLiveField('#email-studio-subject', 'subject');
        bindLiveField('#email-studio-badge', 'badgeText');
        bindLiveField('#email-studio-heading', 'heading');
        bindLiveField('#email-studio-body', 'bodyText');
        bindLiveField('#email-studio-cta-label', 'ctaLabel');
        bindLiveField('#email-studio-cta-url', 'ctaUrl');

        portal.querySelectorAll('[data-insert-merge-tag]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const tag = btn.getAttribute('data-insert-merge-tag') || '';
                const targetId = em.activeInputId || 'email-studio-body';
                const inp = portal.querySelector(`#${CSS.escape(targetId)}`) || portal.querySelector('#email-studio-body');
                if (!inp) return;

                const start = typeof inp.selectionStart === 'number' ? inp.selectionStart : inp.value.length;
                const end = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : inp.value.length;
                const nextValue = inp.value.slice(0, start) + tag + inp.value.slice(end);
                inp.value = nextValue;

                const propMap = {
                    'email-studio-subject': 'subject',
                    'email-studio-badge': 'badgeText',
                    'email-studio-heading': 'heading',
                    'email-studio-body': 'bodyText',
                    'email-studio-cta-label': 'ctaLabel',
                    'email-studio-cta-url': 'ctaUrl'
                };
                const prop = propMap[inp.id] || 'bodyText';
                em[prop] = nextValue;

                inp.focus();
                const cursor = start + tag.length;
                inp.setSelectionRange(cursor, cursor);
                refreshEmailLivePreviewOnly(portal, form, filtered);
            });
        });

        portal.querySelector('#email-studio-include-summary')?.addEventListener('change', (e) => {
            em.includeSummaryBox = e.target.checked;
            render();
        });

        portal.querySelectorAll('[data-summary-field-toggle]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const fid = chk.getAttribute('data-summary-field-toggle');
                if (chk.checked && !em.summaryFieldIds.includes(fid)) {
                    em.summaryFieldIds.push(fid);
                } else if (!chk.checked) {
                    em.summaryFieldIds = em.summaryFieldIds.filter((id) => id !== fid);
                }
                render();
            });
        });

        portal.querySelector('#btn-toggle-brevo-config')?.addEventListener('click', () => {
            em.showBrevoConfig = !em.showBrevoConfig;
            render();
        });

        portal.querySelector('#email-brevo-api-key')?.addEventListener('input', (e) => {
            em.brevoApiKey = e.target.value.trim();
            try {
                localStorage.setItem('zdc_brevo_api_key', em.brevoApiKey);
            } catch {
                // Ignore
            }
        });

        portal.querySelector('#email-brevo-sender-email')?.addEventListener('input', (e) => {
            em.brevoSenderEmail = e.target.value.trim();
            try {
                localStorage.setItem('zdc_brevo_sender_email', em.brevoSenderEmail);
            } catch {
                // Ignore
            }
        });

        portal.querySelector('#btn-save-brevo-key')?.addEventListener('click', () => {
            const keyInput = portal.querySelector('#email-brevo-api-key');
            const senderInput = portal.querySelector('#email-brevo-sender-email');
            if (keyInput) em.brevoApiKey = keyInput.value.trim();
            if (senderInput && senderInput.value.trim()) em.brevoSenderEmail = senderInput.value.trim();
            if (!em.brevoApiKey) {
                notify('Please paste your Brevo SMTP Password (xsmtpsib-...) or API Key (xkeysib-...)', 'error');
                return;
            }
            try {
                localStorage.setItem('zdc_brevo_api_key', em.brevoApiKey);
                localStorage.setItem('zdc_brevo_sender_email', em.brevoSenderEmail);
            } catch {
                // Ignore
            }
            em.showBrevoConfig = false;
            em.lastError = '';
            notify('Brevo credentials saved! Ready to send emails.', 'success');
            render();
        });

        portal.querySelector('#btn-copy-preview-html')?.addEventListener('click', () => {
            const targetEntries = getEmailCampaignTargetSubmissions(form, filtered);
            const entry = targetEntries.find((e) => e.sub.id === em.previewSubId) || targetEntries[0];
            if (!entry) return;
            const rendered = buildZdcBrandedEmailHtml({
                form,
                submission: entry.sub,
                subject: em.subject,
                badgeText: em.badgeText,
                heading: em.heading,
                bodyText: em.bodyText,
                ctaLabel: em.ctaLabel,
                ctaUrl: em.ctaUrl,
                includeSummaryBox: em.includeSummaryBox,
                summaryFieldIds: em.summaryFieldIds,
                footerNote: em.footerNote,
                siteOrigin: window.location.origin
            });
            copyText(rendered.html, `Copied personalized HTML for ${rendered.recipientName}`);
        });

        portal.querySelector('#btn-open-gmail-compose')?.addEventListener('click', () => {
            const targetEntries = getEmailCampaignTargetSubmissions(form, filtered);
            const entry = targetEntries.find((e) => e.sub.id === em.previewSubId) || targetEntries[0];
            if (!entry) return;
            const rendered = buildZdcBrandedEmailHtml({
                form,
                submission: entry.sub,
                subject: em.subject,
                badgeText: em.badgeText,
                heading: em.heading,
                bodyText: em.bodyText,
                ctaLabel: em.ctaLabel,
                ctaUrl: em.ctaUrl,
                includeSummaryBox: em.includeSummaryBox,
                summaryFieldIds: em.summaryFieldIds,
                footerNote: em.footerNote,
                siteOrigin: window.location.origin
            });
            const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(rendered.recipientEmail)}&su=${encodeURIComponent(rendered.subject)}&body=${encodeURIComponent(rendered.plainText)}`;
            openExternalUrl(gmailUrl);
        });

        portal.querySelector('#btn-download-mail-merge-pack')?.addEventListener('click', () => {
            downloadPersonalizedHtmlPack(form, filtered);
        });

        portal.querySelector('#btn-send-personalized-emails')?.addEventListener('click', () => {
            executeEmailCampaignSend(form, filtered);
        });
    }

    // Bind WhatsApp Automation Studio Modal Events (inside portal)
    if (state.whatsappModal?.open) {
        const wm = state.whatsappModal;
        const closeWaStudio = () => {
            state.whatsappModal = null;
            render();
        };
        portal.querySelector('#whatsapp-studio-overlay')?.addEventListener('click', (e) => {
            if (e.target.id === 'whatsapp-studio-overlay') closeWaStudio();
        });
        portal.querySelector('#btn-close-wa-studio')?.addEventListener('click', closeWaStudio);
        portal.querySelector('#btn-cancel-wa-studio')?.addEventListener('click', closeWaStudio);

        portal.querySelectorAll('[data-wa-target]').forEach((btn) => {
            btn.addEventListener('click', () => {
                wm.targetMode = btn.getAttribute('data-wa-target');
                render();
            });
        });

        portal.querySelector('#wa-studio-cc')?.addEventListener('input', (e) => {
            wm.countryCode = e.target.value.replace(/\D/g, '') || '20';
            if (wm.pinned) {
                savePinnedWhatsAppConfig(form.id, { pinned: true, message: wm.message, countryCode: wm.countryCode });
            }
            render();
            const inp = getOrCreateFormsModalPortal().querySelector('#wa-studio-cc');
            if (inp) {
                inp.focus();
                inp.setSelectionRange(inp.value.length, inp.value.length);
            }
        });

        portal.querySelectorAll('[data-wa-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.getAttribute('data-wa-preset');
                const presets = getDefaultWhatsAppPresets(form);
                if (!presets[key]) return;
                wm.presetKey = key;
                wm.message = presets[key].message;
                render();
            });
        });

        portal.querySelector('#wa-studio-message')?.addEventListener('input', (e) => {
            wm.message = e.target.value;
            wm.presetKey = 'custom';
            refreshWhatsAppLivePreviewOnly(portal, form, filtered);
        });

        portal.querySelectorAll('[data-wa-insert-tag]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const tag = btn.getAttribute('data-wa-insert-tag') || '';
                const ta = portal.querySelector('#wa-studio-message');
                if (!ta) return;
                const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
                const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : ta.value.length;
                const nextVal = ta.value.slice(0, start) + tag + ta.value.slice(end);
                ta.value = nextVal;
                wm.message = nextVal;
                wm.presetKey = 'custom';
                ta.focus();
                const cursor = start + tag.length;
                ta.setSelectionRange(cursor, cursor);
                refreshWhatsAppLivePreviewOnly(portal, form, filtered);
            });
        });

        portal.querySelector('#btn-wa-pin-template')?.addEventListener('click', () => {
            if (!String(wm.message || '').trim()) {
                notify('Write a WhatsApp message template before pinning.', 'error');
                return;
            }
            wm.pinned = true;
            savePinnedWhatsAppConfig(form.id, {
                pinned: true,
                message: wm.message,
                countryCode: wm.countryCode
            });
            notify('WhatsApp template pinned! All 1-click WhatsApp buttons will auto-fill this personalized message.', 'success');
            render();
        });

        portal.querySelector('#btn-wa-unpin-template')?.addEventListener('click', () => {
            wm.pinned = false;
            savePinnedWhatsAppConfig(form.id, {
                pinned: false,
                message: wm.message,
                countryCode: wm.countryCode
            });
            notify('Template unpinned. Direct WhatsApp buttons will open blank chat.', 'success');
            render();
        });

        portal.querySelector('#wa-preview-recipient-select')?.addEventListener('change', (e) => {
            wm.previewSubId = e.target.value;
            render();
        });

        portal.querySelectorAll('[data-wa-preview-pick]').forEach((btn) => {
            btn.addEventListener('click', () => {
                wm.previewSubId = btn.getAttribute('data-wa-preview-pick');
                render();
            });
        });

        portal.querySelector('#btn-wa-copy-preview')?.addEventListener('click', () => {
            const entries = getWhatsAppTargetSubmissions(form, filtered);
            const entry = entries.find((e) => e.sub.id === wm.previewSubId) || entries.find((e) => e.hasPhone) || entries[0];
            if (!entry) return;
            const resolved = interpolateEmailTemplate(wm.message, form, entry.sub);
            copyText(resolved, `Copied personalized WhatsApp message for ${entry.contact.name}`);
        });

        portal.querySelector('#btn-wa-open-preview')?.addEventListener('click', () => {
            const entries = getWhatsAppTargetSubmissions(form, filtered).filter((e) => e.hasPhone);
            const entry = entries.find((e) => e.sub.id === wm.previewSubId) || entries[0];
            if (!entry) return;
            if (launchDirectWhatsAppForSubmission(form, entry.sub, wm.message, wm.countryCode)) {
                render();
            }
        });

        portal.querySelectorAll('[data-wa-queue-send]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const subId = btn.getAttribute('data-wa-queue-send');
                const sub = state.submissions.find((s) => s.id === subId);
                if (!sub) return;
                wm.previewSubId = sub.id;
                if (launchDirectWhatsAppForSubmission(form, sub, wm.message, wm.countryCode)) {
                    render();
                }
            });
        });

        portal.querySelector('#btn-wa-send-next')?.addEventListener('click', () => {
            const reachable = getWhatsAppTargetSubmissions(form, filtered).filter((e) => e.hasPhone);
            const nextUnsent = reachable.find((e) => !e.isSent);
            if (!nextUnsent) return;
            wm.previewSubId = nextUnsent.sub.id;
            if (launchDirectWhatsAppForSubmission(form, nextUnsent.sub, wm.message, wm.countryCode)) {
                render();
            }
        });
    }

    // Inspector modal open trigger (on page table/cards)
    root.querySelectorAll('[data-inspect-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const sub = state.submissions.find((s) => s.id === btn.getAttribute('data-inspect-sub'));
            if (sub) {
                state.inspectingSubmission = sub;
                render();
            }
        });
    });

    // Bind Inspector Modal Events (inside portal)
    if (state.inspectingSubmission) {
        const closeInsp = () => {
            state.inspectingSubmission = null;
            render();
        };
        portal.querySelector('#submission-inspector-overlay')?.addEventListener('click', (e) => {
            if (e.target.id === 'submission-inspector-overlay') closeInsp();
        });
        portal.querySelector('#btn-close-inspector')?.addEventListener('click', closeInsp);
        portal.querySelector('#btn-cancel-inspector')?.addEventListener('click', closeInsp);
        portal.querySelector('#btn-copy-inspector-id')?.addEventListener('click', () => {
            if (state.inspectingSubmission?.id) {
                copyText(state.inspectingSubmission.id, 'Submission ID copied');
            }
        });
        portal.querySelector('#btn-inspector-copy-sub')?.addEventListener('click', () => {
            if (state.inspectingSubmission) {
                const contact = resolveSubmissionContact(form, state.inspectingSubmission);
                copyText(
                    formatSubmissionForCopy(form, state.inspectingSubmission),
                    `Copied full response data for ${contact.name || 'respondent'}`
                );
            }
        });
        portal.querySelector('#btn-inspector-wa-sub')?.addEventListener('click', () => {
            if (state.inspectingSubmission) {
                if (launchDirectWhatsAppForSubmission(form, state.inspectingSubmission)) {
                    render();
                }
            }
        });
        portal.querySelector('#btn-inspector-wa-studio')?.addEventListener('click', () => {
            if (state.inspectingSubmission) {
                const subId = state.inspectingSubmission.id;
                state.inspectingSubmission = null;
                openWhatsAppStudioModal(form, { singleSubId: subId });
            }
        });
        portal.querySelector('#btn-inspector-email-sub')?.addEventListener('click', () => {
            if (state.inspectingSubmission) {
                const subId = state.inspectingSubmission.id;
                state.inspectingSubmission = null;
                openEmailCampaignModal(form, { singleSubId: subId });
            }
        });
        portal.querySelector('#btn-print-single-sub')?.addEventListener('click', () => {
            if (state.inspectingSubmission) {
                triggerPrintReport(form, fields, [], state.inspectingSubmission);
            }
        });

        portal.querySelector('#btn-save-review')?.addEventListener('click', async () => {
            const sub = state.inspectingSubmission;
            if (!sub) return;
            const newStatus = portal.querySelector('#insp-review-status')?.value || 'pending';
            const notes = portal.querySelector('#insp-review-notes')?.value || '';
            const shouldNotify = portal.querySelector('#insp-notify-user')?.checked;

            const { data: userRes } = await supabase.auth.getUser();
            const { error } = await supabase
                .from('form_submissions')
                .update({
                    review_status: newStatus,
                    review_notes: notes,
                    reviewed_by: userRes?.user?.id || null,
                    reviewed_at: new Date().toISOString()
                })
                .eq('id', sub.id);

            if (error) {
                notify(`Failed to save decision: ${error.message}`, 'error');
                return;
            }

            if (shouldNotify && sub.respondent_user_id && (newStatus === 'accepted' || newStatus === 'rejected')) {
                await supabase.from('system_notifications').insert([{
                    title: `Form Submission ${newStatus === 'accepted' ? 'Accepted' : 'Reviewed'}: ${form.title}`,
                    content: notes
                        ? `Your submission for "${form.title}" has been marked as ${newStatus.toUpperCase()}. Reviewer note: ${notes}`
                        : `Your submission for "${form.title}" has been marked as ${newStatus.toUpperCase()}.`,
                    type: newStatus === 'accepted' ? 'achievement' : 'warning',
                    target_leader_id: sub.respondent_user_id
                }]);
            }

            notify('Review decision saved', 'success');
            state.inspectingSubmission = null;
            await fetchFormSubmissions(form.id);
        });
    }

    // Mount Chart.js visualizations in Analytics tab
    if (state.responsesTab === 'analytics' && typeof window.Chart !== 'undefined') {
        analytics.questions.forEach((q) => {
            const canvas = root.querySelector(`#resp-chart-${CSS.escape(q.fieldId)}`);
            if (!canvas) return;
            const labels = Object.keys(q.counts);
            const values = Object.values(q.counts);
            const isChoice = q.type === 'radio' || q.type === 'select';
            const inst = new window.Chart(canvas.getContext('2d'), {
                type: isChoice ? 'doughnut' : 'bar',
                data: {
                    labels,
                    datasets: [{
                        label: 'Responses',
                        data: values,
                        backgroundColor: isChoice
                            ? ['#EFECE6', '#8E8E8E', '#5A5A5A', '#D4CFC6', '#444444', '#C8C5BE']
                            : '#EFECE6',
                        borderColor: '#161616',
                        borderWidth: 1,
                        borderRadius: isChoice ? 0 : 6,
                        maxBarThickness: isChoice ? undefined : 42
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            display: isChoice,
                            position: 'right',
                            labels: { color: '#EFECE6', font: { size: 11 } }
                        }
                    },
                    scales: isChoice ? {} : {
                        x: { ticks: { color: '#8E8E8E' }, grid: { color: '#222222' } },
                        y: { beginAtZero: true, ticks: { color: '#8E8E8E', precision: 0 }, grid: { color: '#222222' } }
                    }
                }
            });
            state.chartInstances.push(inst);
        });
    }
}

function triggerPrintReport(form, fields, submissionsList, singleSubmission) {
    let sheet = document.getElementById('zdc-forms-print-sheet');
    if (!sheet) {
        sheet = document.createElement('div');
        sheet.id = 'zdc-forms-print-sheet';
        document.body.appendChild(sheet);
    }

    if (singleSubmission) {
        const contact = resolveSubmissionContact(form, singleSubmission);
        sheet.innerHTML = `
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; color: #111; padding: 24px;">
                <h1 style="font-size: 20px; font-weight: 800; margin-bottom: 4px;">${escapeHtml(form.title)}</h1>
                <p style="font-size: 12px; color: #555; margin-bottom: 16px;">
                    Respondent: ${escapeHtml(contact.name || 'Guest')} (${escapeHtml(contact.email || 'N/A')}) ·
                    Submitted: ${new Date(singleSubmission.submitted_at).toLocaleString('en-GB')} ·
                    Status: ${(singleSubmission.review_status || 'pending').toUpperCase()}
                </p>
                <hr style="border: 0; border-top: 1px solid #ddd; margin-bottom: 16px;" />
                ${fields.map((f) => `
                    <div style="margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid #eee;">
                        <div style="font-size: 11px; font-weight: 700; color: #555; margin-bottom: 4px;">${escapeHtml(f.label)}</div>
                        <div style="font-size: 13px; color: #111; white-space: pre-wrap;">${escapeHtml(formatAnswerDisplay(f, singleSubmission.answers_json?.[f.id]))}</div>
                    </div>
                `).join('')}
                ${singleSubmission.review_notes ? `
                    <div style="margin-top: 16px; padding: 12px; background: #f5f5f5; border-radius: 8px;">
                        <div style="font-size: 11px; font-weight: 700; color: #555;">Reviewer Notes</div>
                        <div style="font-size: 13px; color: #111; margin-top: 4px;">${escapeHtml(singleSubmission.review_notes)}</div>
                    </div>
                ` : ''}
            </div>
        `;
    } else {
        sheet.innerHTML = `
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; color: #111; padding: 20px;">
                <h1 style="font-size: 18px; font-weight: 800; margin-bottom: 4px;">${escapeHtml(form.title)} — Responses Summary</h1>
                <p style="font-size: 12px; color: #555; margin-bottom: 14px;">Total Exported Responses: ${submissionsList.length} · Generated ${new Date().toLocaleString('en-GB')}</p>
                <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                    <thead>
                        <tr style="background: #f3f3f3;">
                            <th style="border: 1px solid #ccc; padding: 6px; text-align: left;">Respondent</th>
                            <th style="border: 1px solid #ccc; padding: 6px; text-align: left;">Submitted</th>
                            <th style="border: 1px solid #ccc; padding: 6px; text-align: left;">Status</th>
                            ${fields.slice(0, 5).map((f) => `<th style="border: 1px solid #ccc; padding: 6px; text-align: left;">${escapeHtml(f.label)}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${submissionsList.map((s) => {
                            const contact = resolveSubmissionContact(form, s);
                            return `
                            <tr>
                                <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(contact.name || 'Guest')}</td>
                                <td style="border: 1px solid #ccc; padding: 6px;">${new Date(s.submitted_at).toLocaleDateString('en-GB')}</td>
                                <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(s.review_status || 'pending')}</td>
                                ${fields.slice(0, 5).map((f) => `<td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(formatAnswerDisplay(f, s.answers_json?.[f.id]))}</td>`).join('')}
                            </tr>
                        `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    document.body.classList.add('zdc-printing-forms');
    window.print();
    setTimeout(() => {
        document.body.classList.remove('zdc-printing-forms');
    }, 300);
}

window.initFormsMgmt = () => {
    fetchFormsDirectory();
};
