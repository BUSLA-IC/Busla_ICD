/**
 * ZDC Brevo Transactional Email & SMTP Relay Router (/api/email)
 *
 * Supports BOTH:
 * 1. Brevo SMTP Relay (smtp-relay.brevo.com:587 with username a53dd2001@smtp-brevo.com + xsmtpsib-... password,
 *    matching the exact Custom SMTP configuration used in Supabase Auth).
 * 2. Brevo v3 Transactional Email HTTP API (https://api.brevo.com/v3/smtp/email with xkeysib-... API key).
 */

const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || 'digital.ic.d3sign@gmail.com';
const DEFAULT_BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'BUSLA ICD';
const DEFAULT_BREVO_SMTP_HOST = process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com';
const DEFAULT_BREVO_SMTP_PORT = Number(process.env.BREVO_SMTP_PORT) || 587;
const DEFAULT_BREVO_SMTP_USER = process.env.BREVO_SMTP_USER || 'a53dd2001@smtp-brevo.com';
const INLINE_LOGO_CID = 'zdc-logo@zdc';

let _cachedLogoBase64 = null;
function loadInlineLogoBase64() {
    if (_cachedLogoBase64 !== null) return _cachedLogoBase64;
    try {
        const logoPath = path.resolve(__dirname, '..', 'assets', 'icons', 'zdc-icon-192.png');
        const buf = fs.readFileSync(logoPath);
        _cachedLogoBase64 = buf.toString('base64');
    } catch {
        _cachedLogoBase64 = '';
    }
    return _cachedLogoBase64;
}

function resolveServerBrevoKey() {
    return String(
        process.env.BREVO_API_KEY ||
        process.env.BREVO_SMTP_KEY ||
        process.env.BREVO_SMTP_PASSWORD ||
        process.env.SENDINBLUE_API_KEY ||
        process.env.VITE_BREVO_API_KEY ||
        ''
    ).trim();
}

function encodeMimeHeaderUtf8(str) {
    const clean = String(str || '').replace(/[\r\n]+/g, ' ').trim();
    if (!clean) return '';
    if (/^[\x20-\x7E]*$/.test(clean)) return clean;
    return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function wrapBase64Lines(base64Str, lineLength = 76) {
    const out = [];
    for (let i = 0; i < base64Str.length; i += lineLength) {
        out.push(base64Str.slice(i, i + lineLength));
    }
    return out.join('\r\n');
}

function buildMimeEmailMessage({
    senderName,
    senderEmail,
    toName,
    toEmail,
    subject,
    htmlContent,
    textContent,
    inlineLogoBase64
}) {
    const relBoundary = `----=_ZDC_RelPart_${crypto.randomBytes(12).toString('hex')}`;
    const altBoundary = `----=_ZDC_AltPart_${crypto.randomBytes(12).toString('hex')}`;
    const msgId = `<${crypto.randomUUID()}@zdc-platform>`;
    const dateHeader = new Date().toUTCString();

    const fromHeader = senderName
        ? `${encodeMimeHeaderUtf8(senderName)} <${senderEmail}>`
        : `<${senderEmail}>`;
    const toHeader = toName
        ? `${encodeMimeHeaderUtf8(toName)} <${toEmail}>`
        : `<${toEmail}>`;

    let finalHtml = String(htmlContent || textContent || '');
    const logoB64Raw = typeof inlineLogoBase64 === 'string' ? inlineLogoBase64 : loadInlineLogoBase64();
    const referencesLogo = /(?:zdc-icon-192\.png|zdc-email-logo\.png|cid:zdc-logo@zdc)/i.test(finalHtml);
    const shouldAttachLogo = Boolean(logoB64Raw && referencesLogo);

    if (shouldAttachLogo) {
        finalHtml = finalHtml.replace(
            /src=(["'])[^"']*(?:zdc-icon-192\.png|zdc-email-logo\.png)[^"']*\1/gi,
            `src="cid:${INLINE_LOGO_CID}"`
        );
    }

    const plainB64 = wrapBase64Lines(Buffer.from(String(textContent || ''), 'utf8').toString('base64'));
    const htmlB64 = wrapBase64Lines(Buffer.from(finalHtml, 'utf8').toString('base64'));

    const altSection = [
        `--${altBoundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        plainB64,
        '',
        `--${altBoundary}`,
        'Content-Type: text/html; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        htmlB64,
        '',
        `--${altBoundary}--`
    ];

    if (!shouldAttachLogo) {
        const headers = [
            `Date: ${dateHeader}`,
            `Message-ID: ${msgId}`,
            `From: ${fromHeader}`,
            `To: ${toHeader}`,
            `Subject: ${encodeMimeHeaderUtf8(subject)}`,
            'MIME-Version: 1.0',
            `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
            '',
            ...altSection,
            ''
        ];
        return {
            messageId: msgId,
            rawMime: headers.join('\r\n')
        };
    }

    const headers = [
        `Date: ${dateHeader}`,
        `Message-ID: ${msgId}`,
        `From: ${fromHeader}`,
        `To: ${toHeader}`,
        `Subject: ${encodeMimeHeaderUtf8(subject)}`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/related; boundary="${relBoundary}"; type="multipart/alternative"`,
        '',
        `--${relBoundary}`,
        `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
        '',
        ...altSection,
        '',
        `--${relBoundary}`,
        'Content-Type: image/png; name="zdc-logo.png"',
        'Content-Transfer-Encoding: base64',
        `Content-ID: <${INLINE_LOGO_CID}>`,
        'Content-Disposition: inline; filename="zdc-logo.png"',
        '',
        wrapBase64Lines(logoB64Raw),
        '',
        `--${relBoundary}--`,
        ''
    ];

    return {
        messageId: msgId,
        rawMime: headers.join('\r\n')
    };
}

/**
 * Zero-dependency STARTTLS SMTP client for smtp-relay.brevo.com:587 (or port 465 implicit TLS).
 */
function sendViaSmtpRelay({
    host = DEFAULT_BREVO_SMTP_HOST,
    port = DEFAULT_BREVO_SMTP_PORT,
    username = DEFAULT_BREVO_SMTP_USER,
    password,
    senderEmail,
    senderName,
    toEmail,
    toName,
    subject,
    htmlContent,
    textContent,
    timeoutMs = 15000
}) {
    return new Promise((resolve, reject) => {
        let socket = null;
        let settled = false;
        let buffer = '';
        let currentWaiter = null;

        const finish = (err, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
                if (socket && !socket.destroyed) socket.destroy();
            } catch {
                // ignore
            }
            if (err) reject(err);
            else resolve(result);
        };

        const timer = setTimeout(() => {
            finish(new Error(`SMTP connection timed out after ${timeoutMs}ms (${host}:${port})`));
        }, timeoutMs);

        const processBuffer = () => {
            if (!currentWaiter) return;
            const lines = buffer.split('\r\n');
            // Last element is incomplete line (empty string if buffer ended with \r\n)
            for (let i = 0; i < lines.length - 1; i++) {
                const line = lines[i];
                // SMTP final reply line has a space at index 3 (e.g. "250 OK"), whereas continuation has "-" ("250-PIPELINING")
                if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
                    const fullResponse = lines.slice(0, i + 1).join('\n');
                    buffer = lines.slice(i + 1).join('\r\n');
                    const code = Number(line.slice(0, 3));
                    const waiter = currentWaiter;
                    currentWaiter = null;
                    waiter({ code, text: fullResponse });
                    return;
                }
            }
        };

        const attachDataListener = (sock) => {
            sock.on('data', (chunk) => {
                buffer += chunk.toString('utf8');
                processBuffer();
            });
            sock.on('error', (err) => finish(err));
            sock.on('close', () => {
                if (!settled) {
                    finish(new Error('SMTP connection closed unexpectedly by server.'));
                }
            });
        };

        const readResponse = () =>
            new Promise((res) => {
                currentWaiter = res;
                processBuffer();
            });

        const sendCommand = async (cmd, expectedCodes) => {
            socket.write(`${cmd}\r\n`);
            const resp = await readResponse();
            if (!expectedCodes.includes(resp.code)) {
                throw new Error(`SMTP error (${resp.code}): ${resp.text}`);
            }
            return resp;
        };

        const runSmtpSession = async () => {
            try {
                const greeting = await readResponse();
                if (greeting.code !== 220) {
                    throw new Error(`SMTP greeting failed (${greeting.code}): ${greeting.text}`);
                }

                await sendCommand('EHLO zdc-platform.local', [250]);

                if (Number(port) !== 465) {
                    await sendCommand('STARTTLS', [220]);
                    socket.removeAllListeners('data');
                    socket.removeAllListeners('error');
                    socket.removeAllListeners('close');
                    buffer = '';

                    socket = await new Promise((resTls, rejTls) => {
                        const tlsSock = tls.connect(
                            {
                                socket,
                                servername: host
                            },
                            () => resTls(tlsSock)
                        );
                        tlsSock.once('error', rejTls);
                    });

                    attachDataListener(socket);
                    await sendCommand('EHLO zdc-platform.local', [250]);
                }

                await sendCommand('AUTH LOGIN', [334]);
                await sendCommand(Buffer.from(String(username).trim(), 'utf8').toString('base64'), [334]);
                await sendCommand(Buffer.from(String(password).trim(), 'utf8').toString('base64'), [235]);

                await sendCommand(`MAIL FROM:<${senderEmail}>`, [250]);
                await sendCommand(`RCPT TO:<${toEmail}>`, [250, 251]);
                await sendCommand('DATA', [354]);

                const { messageId, rawMime } = buildMimeEmailMessage({
                    senderName,
                    senderEmail,
                    toName,
                    toEmail,
                    subject,
                    htmlContent,
                    textContent
                });

                // Dot-stuff lines starting with "." per RFC 5321
                const dotStuffed = rawMime.replace(/\r\n\./g, '\r\n..');
                await sendCommand(`${dotStuffed}\r\n.`, [250]);

                try {
                    socket.write('QUIT\r\n');
                } catch {
                    // ignore
                }

                finish(null, {
                    ok: true,
                    provider: 'brevo-smtp',
                    messageId,
                    to: toEmail
                });
            } catch (err) {
                finish(err);
            }
        };

        if (Number(port) === 465) {
            socket = tls.connect({ host, port: Number(port), servername: host }, () => {
                runSmtpSession();
            });
            attachDataListener(socket);
        } else {
            socket = net.createConnection({ host, port: Number(port) }, () => {
                runSmtpSession();
            });
            attachDataListener(socket);
        }
    });
}

function createEmailApiRouter(expressLib, options = {}) {
    const router = expressLib.Router();
    const fetchImpl = options.fetchImpl || global.fetch;
    const smtpSenderImpl = options.smtpSenderImpl || sendViaSmtpRelay;

    router.get('/status', (_req, res) => {
        const serverKey = resolveServerBrevoKey();
        return res.json({
            ok: true,
            hasServerBrevoKey: Boolean(serverKey),
            defaultSenderEmail: DEFAULT_BREVO_SENDER_EMAIL,
            defaultSenderName: DEFAULT_BREVO_SENDER_NAME,
            defaultSmtpHost: DEFAULT_BREVO_SMTP_HOST,
            defaultSmtpPort: DEFAULT_BREVO_SMTP_PORT,
            defaultSmtpUser: DEFAULT_BREVO_SMTP_USER
        });
    });

    router.post('/send', async (req, res) => {
        try {
            const body = req.body || {};
            const credential = String(
                body.brevoApiKey ||
                body.smtpPassword ||
                req.headers['x-brevo-api-key'] ||
                resolveServerBrevoKey()
            ).trim();

            if (!credential) {
                return res.status(400).json({
                    ok: false,
                    code: 'MISSING_BREVO_KEY',
                    error: 'Brevo SMTP Password (xsmtpsib-...) or API Key (xkeysib-...) is required.'
                });
            }

            const toEmail = String(body.toEmail || body.to || '').trim();
            const toName = String(body.toName || body.recipientName || toEmail).trim();
            const subject = String(body.subject || '').trim();
            const htmlContent = String(body.htmlContent || body.html || '').trim();
            const textContent = String(body.textContent || body.plainText || '').trim();
            const senderEmail = String(body.senderEmail || DEFAULT_BREVO_SENDER_EMAIL).trim();
            const senderName = String(body.senderName || DEFAULT_BREVO_SENDER_NAME).trim();
            const smtpHost = String(body.smtpHost || DEFAULT_BREVO_SMTP_HOST).trim();
            const smtpPort = Number(body.smtpPort || DEFAULT_BREVO_SMTP_PORT) || 587;
            const smtpUser = String(body.smtpUser || DEFAULT_BREVO_SMTP_USER).trim();

            if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
                return res.status(400).json({
                    ok: false,
                    code: 'INVALID_RECIPIENT',
                    error: `Invalid recipient email address: "${toEmail}"`
                });
            }

            if (!subject) {
                return res.status(400).json({
                    ok: false,
                    code: 'MISSING_SUBJECT',
                    error: 'Email subject line cannot be empty.'
                });
            }

            if (!htmlContent && !textContent) {
                return res.status(400).json({
                    ok: false,
                    code: 'MISSING_CONTENT',
                    error: 'Email body content cannot be empty.'
                });
            }

            // Route 1: If credential is a Brevo SMTP Key (xsmtpsib-...) or explicit smtpMode, send via SMTP Relay (smtp-relay.brevo.com:587)
            const isSmtpCredential = /^xsmtpsib-/i.test(credential) || body.mode === 'smtp';

            if (isSmtpCredential) {
                const smtpResult = await smtpSenderImpl({
                    host: smtpHost,
                    port: smtpPort,
                    username: smtpUser,
                    password: credential,
                    senderEmail,
                    senderName,
                    toEmail,
                    toName,
                    subject,
                    htmlContent: htmlContent || `<pre>${textContent}</pre>`,
                    textContent
                });
                return res.status(200).json(smtpResult);
            }

            // Route 2: Send via Brevo v3 Transactional Email HTTP API (xkeysib-...)
            const brevoPayload = {
                sender: {
                    name: senderName,
                    email: senderEmail
                },
                to: [
                    {
                        email: toEmail,
                        name: toName || toEmail
                    }
                ],
                subject,
                htmlContent: htmlContent || `<pre>${textContent}</pre>`,
                textContent: textContent || undefined
            };

            const response = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                headers: {
                    'accept': 'application/json',
                    'content-type': 'application/json',
                    'api-key': credential
                },
                body: JSON.stringify(brevoPayload)
            });

            const rawText = await response.text();
            let parsed = null;
            try {
                parsed = rawText ? JSON.parse(rawText) : null;
            } catch {
                parsed = { message: rawText };
            }

            if (!response.ok) {
                const errMsg = parsed?.message || parsed?.error || `Brevo API error (${response.status})`;
                return res.status(response.status).json({
                    ok: false,
                    code: parsed?.code || 'BREVO_API_ERROR',
                    error: errMsg
                });
            }

            return res.status(200).json({
                ok: true,
                provider: 'brevo',
                messageId: parsed?.messageId || null,
                to: toEmail
            });
        } catch (err) {
            return res.status(500).json({
                ok: false,
                code: 'INTERNAL_SEND_ERROR',
                error: err?.message || String(err)
            });
        }
    });

    return router;
}

module.exports = {
    createEmailApiRouter,
    sendViaSmtpRelay,
    buildMimeEmailMessage,
    DEFAULT_BREVO_SENDER_EMAIL,
    DEFAULT_BREVO_SENDER_NAME,
    DEFAULT_BREVO_SMTP_HOST,
    DEFAULT_BREVO_SMTP_PORT,
    DEFAULT_BREVO_SMTP_USER
};
