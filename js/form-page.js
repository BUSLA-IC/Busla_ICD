// js/form-page.js
// Standalone Shareable Form Entry Controller (form.html?slug=...)

import { supabase } from './supabase-config.js';
import {
    escapeHtml,
    sanitizeSlug,
    normalizeFormSchema,
    evaluateFormAccess,
    isAdminRole,
    generateSubmissionUuid,
    formatSubmissionError
} from './forms-core.js?v=2.10.0';
import { mountFormRenderer, renderFormHeaderBrandMarkup } from './form-renderer.js?v=2.10.0';

function getBrowserFingerprint() {
    const key = 'zdc_form_client_fp';
    let fp = localStorage.getItem(key);
    if (!fp) {
        fp = `fp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem(key, fp);
    }
    return fp;
}

function getLocalSubmissionCacheKey(formId) {
    return `zdc_form_sub_cache_${formId}`;
}

function loadLocalSubmissionCache(formId) {
    try {
        const raw = localStorage.getItem(getLocalSubmissionCacheKey(formId));
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function saveLocalSubmissionCache(formId, data) {
    try {
        localStorage.setItem(getLocalSubmissionCacheKey(formId), JSON.stringify(data));
    } catch {}
}

function showPageToast(msg, type = 'success') {
    if (typeof window.showToast === 'function') {
        window.showToast(msg, type);
        return;
    }
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `px-4 py-3 rounded-xl border text-xs font-bold shadow-xl pointer-events-auto ${
        type === 'error'
            ? 'bg-[#161616] border-[#DC2626] text-[#DC2626]'
            : 'bg-[#161616] border-[#2E2E2E] text-[#EFECE6]'
    }`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4000);
}

function renderStatusCard({
    form = null,
    badgeText = '',
    badgeCls = 'bg-[#222222] text-[#EFECE6] border-[#2E2E2E]',
    icon,
    iconCls,
    title,
    description,
    detailsHtml = '',
    actionsHtml = ''
}) {
    const root = document.getElementById('form-page-root');
    if (!root) return;

    const schema = form ? normalizeFormSchema(form.schema_json) : null;
    const brand = schema ? renderFormHeaderBrandMarkup(schema.header) : { coverHtml: '', iconHtml: '' };

    root.innerHTML = `
        <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-6 sm:p-10 space-y-6" data-form-status-screen>
            ${brand.coverHtml}
            <div class="text-center space-y-4">
                <div class="w-16 h-16 mx-auto rounded-2xl bg-[#222222] border border-[#2E2E2E] flex items-center justify-center ${iconCls || 'text-[#EFECE6]'} text-2xl shadow-lg">
                    <i class="fas ${icon}"></i>
                </div>
                ${badgeText ? `
                    <div>
                        <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-bold ${badgeCls}">
                            ${escapeHtml(badgeText)}
                        </span>
                    </div>
                ` : ''}
                <div class="space-y-2 max-w-lg mx-auto">
                    <h1 class="text-2xl sm:text-3xl font-extrabold text-[#EFECE6] font-display">${escapeHtml(title)}</h1>
                    ${form?.description && title === form?.title ? `<p class="text-xs text-[#8E8E8E]">${escapeHtml(form.description)}</p>` : ''}
                    <p class="text-sm text-[#EFECE6]/90 leading-relaxed pt-1">${escapeHtml(description)}</p>
                </div>
                ${detailsHtml ? `<div class="max-w-md mx-auto pt-2">${detailsHtml}</div>` : ''}
            </div>
            ${actionsHtml ? `<div class="pt-5 border-t border-[#2E2E2E] flex flex-wrap items-center justify-center gap-3">${actionsHtml}</div>` : ''}
        </div>
    `;
}

function getDashboardLinkForRole(role, customAdminRoles = []) {
    const r = String(role || 'student').toLowerCase().trim();
    if (isAdminRole(r, customAdminRoles)) return 'admin/html/admin-dash.html';
    if (r === 'leader') return 'pages/leader-dash.html';
    return 'pages/student-dash.html';
}

function formatDateTimeDisplay(isoString) {
    if (!isoString) return '';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

async function initFormPage() {
    const params = new URLSearchParams(window.location.search);
    const rawSlug = params.get('slug') || '';
    const slug = sanitizeSlug(rawSlug);
    const root = document.getElementById('form-page-root');
    const topbarAction = document.getElementById('form-topbar-action');

    if (!slug) {
        renderStatusCard({
            badgeText: 'Invalid Link',
            badgeCls: 'bg-[#D97706]/15 text-[#D97706] border-[#D97706]/40',
            icon: 'fa-link-slash',
            iconCls: 'text-[#D97706]',
            title: 'Missing Form Link',
            description: 'No form identifier was provided in this URL. Please double-check the link shared with you.',
            actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Return Home</a>`
        });
        return;
    }

    try {
        // 1. Check current user session & profile
        const { data: { session } } = await supabase.auth.getSession();
        let userProfile = null;
        let customAdminRoles = [];

        if (session?.user) {
            const [profRes, rolesRes] = await Promise.all([
                supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle(),
                supabase.from('admin_roles').select('name')
            ]);
            userProfile = profRes.data || { id: session.user.id, email: session.user.email, role: 'student' };
            customAdminRoles = (rolesRes.data || []).map((r) => r.name);

            if (topbarAction) {
                const dashHref = getDashboardLinkForRole(userProfile.role, customAdminRoles);
                topbarAction.innerHTML = `
                    <a href="${dashHref}" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors whitespace-nowrap shrink-0">
                        My Dashboard
                    </a>
                `;
            }
        } else if (topbarAction) {
            const redirectTarget = encodeURIComponent(`/form.html?slug=${slug}`);
            topbarAction.innerHTML = `
                <a href="pages/auth.html?redirect=${redirectTarget}" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors whitespace-nowrap shrink-0">
                    Sign In
                </a>
            `;
        }

        // 2. Fetch form by slug
        const { data: form, error: formErr } = await supabase
            .from('forms')
            .select('*')
            .eq('slug', slug)
            .maybeSingle();

        if (formErr) throw formErr;

        if (!form) {
            renderStatusCard({
                badgeText: '404 · Not Found',
                badgeCls: 'bg-[#222222] text-[#8E8E8E] border-[#2E2E2E]',
                icon: 'fa-file-circle-question',
                iconCls: 'text-[#8E8E8E]',
                title: 'Form Not Found',
                description: 'No form exists at this URL slug, or the link may have been changed by the organizer.',
                actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Back to Platform</a>`
            });
            return;
        }

        document.title = `${form.title} | ZDC Forms`;

        // 3. Fetch submission meta (count + duplicate check + existing answers) via RPC + local fallback
        const fp = getBrowserFingerprint();
        const localCache = loadLocalSubmissionCache(form.id);
        let meta = {
            total_responses: 0,
            user_submission_count: localCache?.count || 0,
            already_submitted: Boolean(localCache?.submissionId),
            existing_submission_id: localCache?.submissionId || null,
            existing_answers: localCache?.answers || {},
            existing_submitted_at: localCache?.submittedAt || null
        };
        try {
            const { data: rpcMeta } = await supabase.rpc('get_form_submission_meta', {
                target_form_id: form.id,
                client_fp: fp
            });
            if (rpcMeta) {
                meta = {
                    total_responses: Number(rpcMeta.total_responses ?? 0),
                    user_submission_count: Number(rpcMeta.user_submission_count ?? (rpcMeta.already_submitted ? 1 : (localCache?.count || 0))),
                    already_submitted: Boolean(rpcMeta.already_submitted || localCache?.submissionId),
                    existing_submission_id: rpcMeta.existing_submission_id || localCache?.submissionId || null,
                    existing_answers: (rpcMeta.existing_answers && Object.keys(rpcMeta.existing_answers).length > 0)
                        ? rpcMeta.existing_answers
                        : (localCache?.answers || {}),
                    existing_submitted_at: rpcMeta.existing_submitted_at || localCache?.submittedAt || null
                };
            }
        } catch (metaErr) {
            console.warn('Could not load form submission meta:', metaErr);
        }

        // For authenticated users, also fetch their own latest submission directly if existing_answers wasn't populated
        if (session?.user && meta.already_submitted && (!meta.existing_answers || Object.keys(meta.existing_answers).length === 0)) {
            try {
                const { data: ownSub } = await supabase
                    .from('form_submissions')
                    .select('id, answers_json, submitted_at')
                    .eq('form_id', form.id)
                    .eq('respondent_user_id', session.user.id)
                    .order('submitted_at', { ascending: false })
                    .limit(1)
                    .maybeSingle();
                if (ownSub) {
                    meta.existing_submission_id = ownSub.id;
                    meta.existing_answers = ownSub.answers_json || {};
                    meta.existing_submitted_at = ownSub.submitted_at;
                }
            } catch {}
        }

        const userContext = {
            isAuthenticated: Boolean(session?.user),
            userId: session?.user?.id || null,
            role: userProfile?.role || 'guest'
        };

        const access = evaluateFormAccess(form, userContext, meta, new Date(), { customAdminRoles });

        // 4. Dedicated Status Screens for Closed, Not Opened Yet, Ended, Quota Reached, Login/Role Gate, or Already Submitted
        if (!access.allowed) {
            const redirectUrl = encodeURIComponent(`/form.html?slug=${slug}`);

            if (access.reason === 'not_published' || access.reason === 'scheduled_not_started') {
                const opensStr = formatDateTimeDisplay(form.starts_at);
                const closesStr = formatDateTimeDisplay(form.ends_at);
                renderStatusCard({
                    form,
                    badgeText: 'Not Open Yet',
                    badgeCls: 'bg-[#D97706]/15 text-[#D97706] border-[#D97706]/40',
                    icon: 'fa-clock',
                    iconCls: 'text-[#D97706]',
                    title: form.title,
                    description: access.reason === 'scheduled_not_started'
                        ? 'This form is scheduled to open soon and is not accepting submissions yet.'
                        : 'This form is currently being prepared by the organizers and has not opened for submissions yet.',
                    detailsHtml: `
                        <div class="p-4 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-left space-y-2 text-xs">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-[#8E8E8E]">Current Status</span>
                                <span class="font-bold text-[#D97706]">Waiting to Open</span>
                            </div>
                            ${opensStr ? `
                                <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                    <span class="text-[#8E8E8E]">Opens On</span>
                                    <span class="font-mono font-bold text-[#EFECE6]">${escapeHtml(opensStr)}</span>
                                </div>
                            ` : ''}
                            ${closesStr ? `
                                <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                    <span class="text-[#8E8E8E]">Closes On</span>
                                    <span class="font-mono text-[#8E8E8E]">${escapeHtml(closesStr)}</span>
                                </div>
                            ` : ''}
                        </div>
                    `,
                    actionsHtml: `
                        <button type="button" id="btn-refresh-form-status" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                            <i class="fas fa-sync-alt mr-1.5"></i>Check Again
                        </button>
                        <a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Back to Platform</a>
                    `
                });
                document.getElementById('btn-refresh-form-status')?.addEventListener('click', () => window.location.reload());
                return;
            }

            if (access.reason === 'closed' || access.reason === 'ended') {
                const endedStr = formatDateTimeDisplay(form.ends_at);
                renderStatusCard({
                    form,
                    badgeText: access.reason === 'ended' ? 'Submission Window Ended' : 'Form Closed',
                    badgeCls: 'bg-[#DC2626]/15 text-[#DC2626] border-[#DC2626]/40',
                    icon: 'fa-calendar-times',
                    iconCls: 'text-[#DC2626]',
                    title: form.title,
                    description: access.reason === 'ended'
                        ? 'The deadline for submitting responses to this form has passed.'
                        : 'This form has been closed by the organizer and is no longer accepting responses.',
                    detailsHtml: `
                        <div class="p-4 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-left space-y-2 text-xs">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-[#8E8E8E]">Status</span>
                                <span class="font-bold text-[#DC2626]">Closed</span>
                            </div>
                            ${endedStr ? `
                                <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                    <span class="text-[#8E8E8E]">Closed On</span>
                                    <span class="font-mono font-bold text-[#EFECE6]">${escapeHtml(endedStr)}</span>
                                </div>
                            ` : ''}
                            ${meta.already_submitted ? `
                                <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                    <span class="text-[#8E8E8E]">Your Submission</span>
                                    <span class="font-bold text-[#16A34A]"><i class="fas fa-check-circle mr-1"></i>Recorded (${meta.user_submission_count || 1})</span>
                                </div>
                            ` : ''}
                        </div>
                    `,
                    actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Back to Platform</a>`
                });
                return;
            }

            if (access.reason === 'quota_reached') {
                const maxCap = Number(form.max_responses || meta.total_responses || 0);
                renderStatusCard({
                    form,
                    badgeText: 'Maximum Capacity Reached',
                    badgeCls: 'bg-[#D97706]/15 text-[#D97706] border-[#D97706]/40',
                    icon: 'fa-users-slash',
                    iconCls: 'text-[#D97706]',
                    title: form.title,
                    description: `This form has reached its maximum limit of ${maxCap} registrations/responses and cannot accept new submissions.`,
                    detailsHtml: `
                        <div class="p-4 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-left space-y-2 text-xs">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-[#8E8E8E]">Capacity</span>
                                <span class="font-mono font-bold text-[#EFECE6]">${meta.total_responses} / ${maxCap} Responses Full</span>
                            </div>
                            ${meta.already_submitted ? `
                                <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                    <span class="text-[#8E8E8E]">Your Status</span>
                                    <span class="font-bold text-[#16A34A]"><i class="fas fa-check-circle mr-1"></i>You already registered (${meta.user_submission_count || 1})</span>
                                </div>
                            ` : ''}
                        </div>
                    `,
                    actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Back to Platform</a>`
                });
                return;
            }

            if (access.reason === 'login_required') {
                renderStatusCard({
                    form,
                    badgeText: 'Authentication Required',
                    badgeCls: 'bg-[#222222] text-[#EFECE6] border-[#2E2E2E]',
                    icon: 'fa-lock',
                    iconCls: 'text-[#EFECE6]',
                    title: form.title,
                    description: access.message,
                    actionsHtml: `
                        <a href="pages/auth.html?redirect=${redirectUrl}" class="px-5 py-2.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">
                            <i class="fas fa-sign-in-alt mr-1.5"></i>Sign In to Continue
                        </a>
                    `
                });
                return;
            }

            if (access.reason === 'role_forbidden') {
                const dashHref = getDashboardLinkForRole(userProfile?.role, customAdminRoles);
                const allowedLabel = (form.allowed_roles || []).map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join(', ');
                renderStatusCard({
                    form,
                    badgeText: 'Role Restricted',
                    badgeCls: 'bg-[#DC2626]/15 text-[#DC2626] border-[#DC2626]/40',
                    icon: 'fa-shield-alt',
                    iconCls: 'text-[#DC2626]',
                    title: 'Access Restricted',
                    description: `${access.message} Allowed audience: ${allowedLabel || 'Authorized roles'}. You are currently signed in as "${userProfile?.role || 'student'}".`,
                    actionsHtml: `
                        <a href="${dashHref}" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Go to My Dashboard</a>
                        <button type="button" id="btn-switch-account" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6]">Switch Account</button>
                    `
                });
                document.getElementById('btn-switch-account')?.addEventListener('click', async () => {
                    await supabase.auth.signOut();
                    window.location.href = `pages/auth.html?redirect=${redirectUrl}`;
                });
                return;
            }

            if (access.reason === 'already_submitted') {
                const subDateStr = formatDateTimeDisplay(meta.existing_submitted_at);
                renderStatusCard({
                    form,
                    badgeText: 'Already Submitted · Locked',
                    badgeCls: 'bg-[#16A34A]/15 text-[#16A34A] border-[#16A34A]/40',
                    icon: 'fa-check-double',
                    iconCls: 'text-[#16A34A]',
                    title: form.title,
                    description: 'You have already submitted your response to this form. This form is limited to 1 response per user and responses cannot be modified after submission.',
                    detailsHtml: `
                        <div class="p-4 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-left space-y-2 text-xs">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-[#8E8E8E]">Submissions Recorded</span>
                                <span class="font-mono font-bold text-[#16A34A]">${meta.user_submission_count || 1} / 1 Allowed</span>
                            </div>
                            ${subDateStr ? `
                                <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                    <span class="text-[#8E8E8E]">Submitted On</span>
                                    <span class="font-mono text-[#EFECE6]">${escapeHtml(subDateStr)}</span>
                                </div>
                            ` : ''}
                            <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                <span class="text-[#8E8E8E]">Response Editing</span>
                                <span class="font-semibold text-[#8E8E8E]"><i class="fas fa-lock mr-1"></i>Disabled by Organizer</span>
                            </div>
                        </div>
                    `,
                    actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Back to Platform</a>`
                });
                return;
            }
        }

        // 5. If user already submitted and editing is allowed on a single-submission form, show clear status screen with "Edit My Response" button
        const startRunner = (editMode = false) => {
            mountFormRenderer(root, {
                form,
                userProfile,
                initialAnswers: editMode ? (meta.existing_answers || {}) : {},
                isPreview: false,
                isEditingExisting: editMode,
                existingSubmissionId: meta.existing_submission_id || null,
                userSubmissionCount: meta.user_submission_count || 0,
                onEditExistingRequest: (wantEdit) => {
                    startRunner(Boolean(wantEdit));
                },
                onSubmit: async ({ answers, pendingFiles, isEditing, editingSubmissionId }) => {
                    const finalAnswers = { ...answers };
                    const attachments = [];

                    for (const [fieldId, file] of Object.entries(pendingFiles || {})) {
                        if (!file) continue;
                        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
                        const path = `${form.id}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safeName}`;
                        const { data: upData, error: upErr } = await supabase.storage
                            .from('form-uploads')
                            .upload(path, file, { upsert: false });

                        if (upErr) {
                            showPageToast(`File upload failed (${file.name}): ${upErr.message}`, 'error');
                            throw upErr;
                        }

                        const { data: urlData } = supabase.storage.from('form-uploads').getPublicUrl(upData.path);
                        const fileObj = {
                            fieldId,
                            name: file.name,
                            size: file.size,
                            type: file.type,
                            path: upData.path,
                            url: urlData.publicUrl
                        };
                        finalAnswers[fieldId] = fileObj;
                        attachments.push(fileObj);
                    }

                    let rName = userProfile?.full_name || null;
                    let rEmail = userProfile?.email || session?.user?.email || null;
                    const allFields = (form.schema_json?.sections || []).flatMap((s) => s.fields || []);
                    if (!rName) {
                        const nameField = allFields.find((f) => f.type === 'short_text' && f.label.toLowerCase().includes('name'));
                        if (nameField && finalAnswers[nameField.id]) rName = String(finalAnswers[nameField.id]);
                    }
                    if (!rEmail) {
                        const emailField = allFields.find((f) => f.type === 'email');
                        if (emailField && finalAnswers[emailField.id]) rEmail = String(finalAnswers[emailField.id]);
                    }

                    let savedSubmissionId = editingSubmissionId || meta.existing_submission_id || null;

                    if (isEditing && savedSubmissionId) {
                        // Try RPC first (works for both signed-in and public fingerprint respondents), fallback to direct update
                        let updatedOk = false;
                        try {
                            const { error: rpcErr } = await supabase.rpc('update_own_form_submission', {
                                target_submission_id: savedSubmissionId,
                                client_fp: fp,
                                new_answers: finalAnswers,
                                new_attachments: attachments,
                                new_name: rName,
                                new_email: rEmail
                            });
                            if (!rpcErr) updatedOk = true;
                        } catch {}

                        if (!updatedOk) {
                            const { error: updErr } = await supabase
                                .from('form_submissions')
                                .update({
                                    answers_json: finalAnswers,
                                    respondent_name: rName,
                                    respondent_email: rEmail,
                                    updated_at: new Date().toISOString()
                                })
                                .eq('id', savedSubmissionId);
                            if (updErr) {
                                const friendly = formatSubmissionError(updErr, form, userContext);
                                showPageToast(friendly, 'error');
                                updErr.friendlyMessage = friendly;
                                throw updErr;
                            }
                        }

                        meta.existing_answers = finalAnswers;
                        meta.existing_submitted_at = new Date().toISOString();
                        saveLocalSubmissionCache(form.id, {
                            submissionId: savedSubmissionId,
                            answers: finalAnswers,
                            count: meta.user_submission_count || 1,
                            submittedAt: meta.existing_submitted_at
                        });
                        showPageToast('Your response has been updated!', 'success');
                        return { submissionId: savedSubmissionId, updated: true };
                    }

                    // Re-verify live access rules before sending the insert
                    const liveAccess = evaluateFormAccess(form, userContext, meta, new Date(), { customAdminRoles });
                    if (!liveAccess.allowed && liveAccess.reason !== 'already_submitted_editable') {
                        const accessErr = new Error(liveAccess.message || 'You do not have permission to submit this form.');
                        accessErr.friendlyMessage = accessErr.message;
                        showPageToast(accessErr.message, 'error');
                        throw accessErr;
                    }

                    // Pre-generate UUID so we can use Prefer: return=minimal (no .select('id'))
                    // Calling .select('id') forces PostgreSQL RETURNING which requires a SELECT RLS policy,
                    // intentionally absent for anonymous guests on form_submissions.
                    const newSubmissionId = generateSubmissionUuid();
                    const submissionPayload = {
                        id: newSubmissionId,
                        form_id: form.id,
                        schema_version: form.schema_version || 1,
                        respondent_user_id: session?.user?.id || null,
                        respondent_role: session?.user ? (userProfile?.role || 'student') : 'guest',
                        respondent_name: rName,
                        respondent_email: rEmail,
                        client_fingerprint: fp,
                        answers_json: finalAnswers,
                        attachments_json: attachments,
                        review_status: 'pending'
                    };

                    const { error: insertErr } = await supabase
                        .from('form_submissions')
                        .insert([submissionPayload]);

                    if (insertErr) {
                        const friendly = formatSubmissionError(insertErr, form, userContext);
                        showPageToast(friendly, 'error');
                        insertErr.friendlyMessage = friendly;
                        throw insertErr;
                    }

                    savedSubmissionId = newSubmissionId;
                    meta.already_submitted = true;
                    meta.existing_submission_id = savedSubmissionId;
                    meta.existing_answers = finalAnswers;
                    meta.user_submission_count = (meta.user_submission_count || 0) + 1;
                    meta.existing_submitted_at = new Date().toISOString();

                    saveLocalSubmissionCache(form.id, {
                        submissionId: savedSubmissionId,
                        answers: finalAnswers,
                        count: meta.user_submission_count,
                        submittedAt: meta.existing_submitted_at
                    });

                    if (form.notify_on_submit) {
                        try {
                            await supabase.from('system_notifications').insert([{
                                title: `New Response: ${form.title}`,
                                content: `${rName || 'A respondent'} (${session?.user ? (userProfile?.role || 'student') : 'guest'}) submitted a response to "${form.title}".`,
                                type: 'info'
                            }]);
                        } catch (notifErr) {
                            console.warn('Non-blocking form notification skipped:', notifErr);
                        }
                    }

                    showPageToast('Response submitted successfully!', 'success');
                    return { submissionId: savedSubmissionId, updated: false };
                }
            });
        };

        if (access.reason === 'already_submitted_editable') {
            const subDateStr = formatDateTimeDisplay(meta.existing_submitted_at);
            renderStatusCard({
                form,
                badgeText: 'Response Recorded · Editable',
                badgeCls: 'bg-[#16A34A]/15 text-[#16A34A] border-[#16A34A]/40',
                icon: 'fa-pen-to-square',
                iconCls: 'text-[#16A34A]',
                title: form.title,
                description: 'You have already submitted a response to this form. Because response editing is enabled, you can review and modify your submitted answers below.',
                detailsHtml: `
                    <div class="p-4 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-left space-y-2 text-xs">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-[#8E8E8E]">Your Submissions</span>
                            <span class="font-mono font-bold text-[#16A34A]">${meta.user_submission_count || 1} Recorded</span>
                        </div>
                        ${subDateStr ? `
                            <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                                <span class="text-[#8E8E8E]">Last Submitted</span>
                                <span class="font-mono text-[#EFECE6]">${escapeHtml(subDateStr)}</span>
                            </div>
                        ` : ''}
                        <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                            <span class="text-[#8E8E8E]">Response Editing</span>
                            <span class="font-bold text-[#16A34A]"><i class="fas fa-unlock mr-1"></i>Available</span>
                        </div>
                    </div>
                `,
                actionsHtml: `
                    <button type="button" id="btn-edit-existing-response" class="px-5 py-2.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">
                        <i class="fas fa-pen mr-1.5"></i>Edit Your Response
                    </button>
                    <a href="index.html" class="px-4 py-2.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                        Back to Platform
                    </a>
                `
            });
            document.getElementById('btn-edit-existing-response')?.addEventListener('click', () => {
                startRunner(true);
            });
            return;
        }

        // Default: Mount interactive form runner
        startRunner(false);
    } catch (err) {
        console.error('Form Page Error:', err);
        renderStatusCard({
            badgeText: 'Error',
            badgeCls: 'bg-[#DC2626]/15 text-[#DC2626] border-[#DC2626]/40',
            icon: 'fa-exclamation-triangle',
            iconCls: 'text-[#DC2626]',
            title: 'Unable to Load Form',
            description: err.message || 'An unexpected error occurred while loading this form.',
            actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Return Home</a>`
        });
    }
}

document.addEventListener('DOMContentLoaded', initFormPage);
