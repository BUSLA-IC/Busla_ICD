// js/form-page.js
// Standalone Shareable Form Entry Controller (form.html?slug=...)

import { supabase } from './supabase-config.js';
import {
    escapeHtml,
    sanitizeSlug,
    evaluateFormAccess,
    isAdminRole
} from './forms-core.js';
import { mountFormRenderer } from './form-renderer.js';

function getBrowserFingerprint() {
    const key = 'zdc_form_client_fp';
    let fp = localStorage.getItem(key);
    if (!fp) {
        fp = `fp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem(key, fp);
    }
    return fp;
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

function renderStatusCard({ icon, iconCls, title, description, actionsHtml = '' }) {
    const root = document.getElementById('form-page-root');
    if (!root) return;
    root.innerHTML = `
        <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-8 sm:p-10 text-center space-y-5">
            <div class="w-14 h-14 mx-auto rounded-2xl bg-[#222222] border border-[#2E2E2E] flex items-center justify-center ${iconCls || 'text-[#EFECE6]'} text-2xl">
                <i class="fas ${icon}"></i>
            </div>
            <div class="space-y-2 max-w-md mx-auto">
                <h1 class="text-xl sm:text-2xl font-extrabold text-[#EFECE6] font-display">${escapeHtml(title)}</h1>
                <p class="text-sm text-[#8E8E8E] leading-relaxed">${escapeHtml(description)}</p>
            </div>
            ${actionsHtml ? `<div class="pt-4 border-t border-[#2E2E2E] flex flex-wrap items-center justify-center gap-3">${actionsHtml}</div>` : ''}
        </div>
    `;
}

function getDashboardLinkForRole(role, customAdminRoles = []) {
    const r = String(role || 'student').toLowerCase().trim();
    if (isAdminRole(r, customAdminRoles)) return 'admin/html/admin-dash.html';
    if (r === 'leader') return 'pages/leader-dash.html';
    return 'pages/student-dash.html';
}

async function initFormPage() {
    const params = new URLSearchParams(window.location.search);
    const rawSlug = params.get('slug') || '';
    const slug = sanitizeSlug(rawSlug);
    const root = document.getElementById('form-page-root');
    const topbarAction = document.getElementById('form-topbar-action');

    if (!slug) {
        renderStatusCard({
            icon: 'fa-link-slash',
            iconCls: 'text-[#D97706]',
            title: 'Missing Form Link',
            description: 'No form identifier was provided in this link. Please double-check the URL you received.',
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
                icon: 'fa-file-circle-question',
                iconCls: 'text-[#8E8E8E]',
                title: 'Form Not Found',
                description: 'This form does not exist, may have been unpublished, or its link was changed.',
                actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Back to Platform</a>`
            });
            return;
        }

        document.title = `${form.title} | ZDC Forms`;

        // 3. Fetch submission meta (count + duplicate check) safely via RPC
        const fp = getBrowserFingerprint();
        let meta = { total_responses: 0, already_submitted: false, existing_submission_id: null };
        try {
            const { data: rpcMeta } = await supabase.rpc('get_form_submission_meta', {
                target_form_id: form.id,
                client_fp: fp
            });
            if (rpcMeta) meta = rpcMeta;
        } catch (metaErr) {
            console.warn('Could not load form submission meta:', metaErr);
        }

        const userContext = {
            isAuthenticated: Boolean(session?.user),
            userId: session?.user?.id || null,
            role: userProfile?.role || 'guest'
        };

        const access = evaluateFormAccess(form, userContext, meta, new Date(), { customAdminRoles });

        if (!access.allowed) {
            const redirectUrl = encodeURIComponent(`/form.html?slug=${slug}`);
            if (access.reason === 'login_required') {
                renderStatusCard({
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

            renderStatusCard({
                icon: access.reason === 'already_submitted' ? 'fa-check-double' : 'fa-calendar-times',
                iconCls: access.reason === 'already_submitted' ? 'text-[#16A34A]' : 'text-[#D97706]',
                title: form.title,
                description: access.message,
                actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Back to Platform</a>`
            });
            return;
        }

        // 4. Mount Interactive Form Renderer
        mountFormRenderer(root, {
            form,
            userProfile,
            isPreview: false,
            onSubmit: async ({ answers, pendingFiles }) => {
                const finalAnswers = { ...answers };
                const attachments = [];

                // Upload files to Supabase Storage bucket 'form-uploads'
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

                // Derive respondent name & email cleanly from profile or answers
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

                const submissionPayload = {
                    form_id: form.id,
                    schema_version: form.schema_version || 1,
                    respondent_user_id: session?.user?.id || null,
                    respondent_role: userProfile?.role || 'guest',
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
                    showPageToast(insertErr.message || 'Could not submit response.', 'error');
                    throw insertErr;
                }

                if (form.notify_on_submit) {
                    await supabase.from('system_notifications').insert([{
                        title: `New Response: ${form.title}`,
                        content: `${rName || 'A respondent'} (${userProfile?.role || 'guest'}) submitted a response to "${form.title}".`,
                        type: 'info'
                    }]);
                }

                showPageToast('Response submitted successfully!', 'success');
            }
        });
    } catch (err) {
        console.error('Form Page Error:', err);
        renderStatusCard({
            icon: 'fa-exclamation-triangle',
            iconCls: 'text-[#DC2626]',
            title: 'Unable to Load Form',
            description: err.message || 'An unexpected error occurred while loading this form.',
            actionsHtml: `<a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Return Home</a>`
        });
    }
}

document.addEventListener('DOMContentLoaded', initFormPage);
