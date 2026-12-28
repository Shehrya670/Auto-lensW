/**
 * Transactional email service.
 *
 * Uses SendGrid v3 REST API when SENDGRID_API_KEY and EMAIL_FROM are configured;
 * otherwise falls back to a safe development console logger so local testing
 * works without external mail credentials.
 */

function getClientBaseUrl() {
    const raw = (process.env.CLIENT_URL || process.env.CLIENT_URLS || 'http://localhost:3000')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s !== '*')[0];
    return (raw || 'http://localhost:3000').replace(/\/+$/, '');
}

function buildResetUrl(rawToken) {
    return `${getClientBaseUrl()}/reset-password?token=${encodeURIComponent(rawToken)}`;
}

async function sendViaSendGrid({ to, subject, text, html }) {
    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            personalizations: [{ to: [{ email: to }] }],
            from: { email: process.env.EMAIL_FROM, name: 'AutoLens' },
            subject,
            content: [
                { type: 'text/plain', value: text },
                { type: 'text/html', value: html },
            ],
        }),
    });

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`SendGrid error (${response.status}): ${body.slice(0, 200)}`);
    }
    return { provider: 'sendgrid' };
}

/**
 * Sends a password-reset email containing a single-use expiring link.
 * Returns { provider, resetUrl }.
 */
async function sendPasswordResetEmail({ to, name, token, expiresMinutes }) {
    const resetUrl = buildResetUrl(token);
    const displayName = name ? ` ${name.trim()}` : '';
    const subject = 'Reset your AutoLens password';
    const text = [
        `Hi${displayName},`,
        '',
        'We received a request to reset your AutoLens password.',
        `Reset link (valid for ${expiresMinutes} minutes, single use):`,
        resetUrl,
        '',
        'If you did not request this, you can safely ignore this email.',
    ].join('\n');

    const html = [
        `<p>Hi${displayName ? ` ${displayName.replace(/[<>&"]/g, '')}` : ''},</p>`,
        '<p>We received a request to reset your AutoLens password.</p>',
        `<p><a href="${resetUrl}">Reset your password</a> (valid for ${expiresMinutes} minutes, single use).</p>`,
        '<p>If you did not request this, you can safely ignore this email.</p>',
    ].join('');

    if (process.env.SENDGRID_API_KEY && process.env.EMAIL_FROM) {
        await sendViaSendGrid({ to, subject, text, html });
        return { provider: 'sendgrid', resetUrl };
    }

    if (process.env.NODE_ENV !== 'test') {
        console.log(
            `[email:dev] Password reset for ${to} (expires in ${expiresMinutes} min): ${resetUrl}`
        );
    }
    return { provider: 'console', resetUrl };
}

module.exports = {
    getClientBaseUrl,
    buildResetUrl,
    sendPasswordResetEmail,
};
