# ZDC — Supabase Authentication & Security Email Templates

- **Language:** English (`lang="en"`, `dir="ltr"`)
- **Palette:** ZDC Official Monochrome (`#0D0D0D` background, `#161616` surface, `#222222` card, `#2E2E2E` border, `#EFECE6` primary accent button with `#0D0D0D` ink, `#FFFFFF` headings, `#8E8E8E` muted copy)
- **Prerequisite:** Set your deployed HTTPS domain in **Supabase Dashboard → Authentication → URL Configuration → Site URL** and deploy `assets/icons/zdc-email-logo.png` so `{{ .SiteURL }}/assets/icons/zdc-email-logo.png` loads in email clients.

---

## 1. Confirm sign up

**Subject:**
```text
Confirm Your ZDC Account | Zagazig Digital Community
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Confirm Your ZDC Account</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Email Verification</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Welcome to ZDC</h2>
              <p style="margin: 0 0 14px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">You created a new Digital IC Design Platform account using:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 12px 16px; margin-bottom: 22px;">
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 600;">{{ .Email }}</p>
              </div>
              <p style="margin: 0 0 28px; color: #8E8E8E; font-size: 14px; line-height: 1.6;">Confirm your email address below to activate your account and access your roadmap, courses, and squad workspace.</p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="{{ .ConfirmationURL }}" style="display: inline-block; background-color: #EFECE6; color: #0D0D0D; border: 1px solid #5A5A5A; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-size: 14px; font-weight: 800; letter-spacing: 0.02em;">Confirm Account</a>
                  </td>
                </tr>
              </table>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Direct Verification Link</p>
                <a href="{{ .ConfirmationURL }}" style="color: #EFECE6; font-size: 12px; word-break: break-all; text-decoration: underline;">{{ .ConfirmationURL }}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">If you did not create this account, you can safely ignore this email.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 2. Invite user

**Subject:**
```text
You're Invited to Join ZDC | Zagazig Digital Community
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>ZDC Workspace Invitation</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Workspace Invitation</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">You Have Been Invited to ZDC</h2>
              <p style="margin: 0 0 16px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">An administrator invited you to create your engineering account on <strong style="color: #FFFFFF;">{{ .SiteURL }}</strong>.</p>
              <p style="margin: 0 0 28px; color: #8E8E8E; font-size: 14px; line-height: 1.6;">Accept the invitation below to set up your credentials and join your digital IC design track.</p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="{{ .ConfirmationURL }}" style="display: inline-block; background-color: #EFECE6; color: #0D0D0D; border: 1px solid #5A5A5A; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-size: 14px; font-weight: 800; letter-spacing: 0.02em;">Accept Invitation</a>
                  </td>
                </tr>
              </table>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Direct Invitation Link</p>
                <a href="{{ .ConfirmationURL }}" style="color: #EFECE6; font-size: 12px; word-break: break-all; text-decoration: underline;">{{ .ConfirmationURL }}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 3. Magic link or OTP

**Subject:**
```text
Your ZDC Sign-In Link & Code
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Sign In to ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">One-Time Access</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Your Sign-In Link is Ready</h2>
              <p style="margin: 0 0 24px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">Use the button below to sign in instantly, or enter the one-time verification code if prompted:</p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 24px;">
                <tr>
                  <td align="center">
                    <a href="{{ .ConfirmationURL }}" style="display: inline-block; background-color: #EFECE6; color: #0D0D0D; border: 1px solid #5A5A5A; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-size: 14px; font-weight: 800; letter-spacing: 0.02em;">Sign In to ZDC</a>
                  </td>
                </tr>
              </table>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 24px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px;">One-Time Code</p>
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 28px; font-weight: 800; letter-spacing: 6px;">{{ .Token }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Direct Sign-In URL</p>
                <a href="{{ .ConfirmationURL }}" style="color: #EFECE6; font-size: 12px; word-break: break-all; text-decoration: underline;">{{ .ConfirmationURL }}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">If you did not request this link, ignore this message.</p>
              <p style="margin: 0; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 4. Change email address

**Subject:**
```text
Confirm Your New Email Address | ZDC
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Confirm Email Change | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Email Update</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Confirm Email Address Change</h2>
              <p style="margin: 0 0 16px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">A request was made to update your ZDC account email address:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 24px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px;">From</p>
                <p style="margin: 0 0 12px; color: #C8C5BE; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 13px;">{{ .Email }}</p>
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px;">To New Email</p>
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 700;">{{ .NewEmail }}</p>
              </div>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="{{ .ConfirmationURL }}" style="display: inline-block; background-color: #EFECE6; color: #0D0D0D; border: 1px solid #5A5A5A; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-size: 14px; font-weight: 800; letter-spacing: 0.02em;">Confirm Email Change</a>
                  </td>
                </tr>
              </table>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Direct Confirmation Link</p>
                <a href="{{ .ConfirmationURL }}" style="color: #EFECE6; font-size: 12px; word-break: break-all; text-decoration: underline;">{{ .ConfirmationURL }}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">If you did not request this change, secure your account immediately.</p>
              <p style="margin: 0; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 5. Reset password

**Subject:**
```text
Reset Your ZDC Password | Zagazig Digital Community
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Reset Password | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Password Recovery</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Reset Your Password</h2>
              <p style="margin: 0 0 14px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">We received a request to reset the password for your ZDC account:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 12px 16px; margin-bottom: 22px;">
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 600;">{{ .Email }}</p>
              </div>
              <p style="margin: 0 0 28px; color: #8E8E8E; font-size: 14px; line-height: 1.6;">Click the button below to choose a new password. This link expires automatically for your security.</p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="{{ .ConfirmationURL }}" style="display: inline-block; background-color: #EFECE6; color: #0D0D0D; border: 1px solid #5A5A5A; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-size: 14px; font-weight: 800; letter-spacing: 0.02em;">Reset Password</a>
                  </td>
                </tr>
              </table>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Direct Recovery Link</p>
                <a href="{{ .ConfirmationURL }}" style="color: #EFECE6; font-size: 12px; word-break: break-all; text-decoration: underline;">{{ .ConfirmationURL }}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">If you did not request a password reset, you can safely ignore this email.</p>
              <p style="margin: 0; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 6. Reauthentication

**Subject:**
```text
Your ZDC Verification Code
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Confirm Reauthentication | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Identity Check</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Verify Sensitive Action</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">Enter the one-time security code below to confirm your identity for <strong style="color: #FFFFFF;">{{ .Email }}</strong>:</p>
              <div style="background-color: #222222; border: 1px solid #EFECE6; border-radius: 12px; padding: 22px; text-align: center; margin-bottom: 22px;">
                <p style="margin: 0 0 8px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.4px;">Verification Code</p>
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px;">{{ .Token }}</p>
              </div>
              <p style="margin: 0; color: #8E8E8E; font-size: 13px; line-height: 1.6;">Never share this code with anyone. ZDC staff will never ask for your verification code.</p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 7. Password changed

**Subject:**
```text
Your ZDC Password Was Changed
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Password Changed | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Security Alert</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Password Updated</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">This is a confirmation that the password for your ZDC account has been recently changed:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Account</p>
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 600;">{{ .Email }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0; color: #C8C5BE; font-size: 13px; line-height: 1.6;">If you did not perform this change, reset your password immediately or contact ZDC support.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">This is an automated security notification from ZDC.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 8. Email address changed

**Subject:**
```text
Your ZDC Email Address Was Changed
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Email Address Changed | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Security Alert</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Email Address Updated</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">The email address associated with your ZDC account has been updated:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Previous Email</p>
                <p style="margin: 0 0 12px; color: #C8C5BE; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 13px;">{{ .OldEmail }}</p>
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Current Email</p>
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 700;">{{ .Email }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0; color: #C8C5BE; font-size: 13px; line-height: 1.6;">If you did not authorize this change, contact ZDC support immediately.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">This is an automated security notification from ZDC.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 9. Phone number changed

**Subject:**
```text
Your ZDC Phone Number Was Changed
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Phone Number Changed | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Security Alert</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Phone Number Updated</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">The phone number for <strong style="color: #FFFFFF;">{{ .Email }}</strong> has been updated:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Previous Phone</p>
                <p style="margin: 0 0 12px; color: #C8C5BE; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 13px;">{{ .OldPhone }}</p>
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">New Phone</p>
                <p style="margin: 0; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 700;">{{ .Phone }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0; color: #C8C5BE; font-size: 13px; line-height: 1.6;">If you did not make this change, contact ZDC support immediately.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">This is an automated security notification from ZDC.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 10. Sign-in method linked

**Subject:**
```text
New Sign-In Method Linked | ZDC
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Sign-In Method Linked | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Security Notice</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">New Sign-In Method Linked</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">A new sign-in provider has been linked to your ZDC account:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Linked Provider</p>
                <p style="margin: 0 0 12px; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 600;">{{ .Provider }}</p>
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Account</p>
                <p style="margin: 0; color: #EFECE6; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 13px;">{{ .Email }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0; color: #C8C5BE; font-size: 13px; line-height: 1.6;">If you did not link this sign-in method, remove it immediately from your account settings and contact ZDC support.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">This is an automated security notification from ZDC.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 11. Sign-in method removed

**Subject:**
```text
Sign-In Method Removed | ZDC
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Sign-In Method Removed | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Security Notice</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">Sign-In Method Unlinked</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">The sign-in provider (<strong style="color: #FFFFFF;">{{ .Provider }}</strong>) has been removed from your ZDC account <strong style="color: #FFFFFF;">{{ .Email }}</strong>.</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Removed Provider</p>
                <p style="margin: 0 0 12px; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 600;">{{ .Provider }}</p>
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Account</p>
                <p style="margin: 0; color: #EFECE6; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 13px;">{{ .Email }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0; color: #C8C5BE; font-size: 13px; line-height: 1.6;">If you did not perform this action, secure your account immediately and contact ZDC support.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">This is an automated security notification from ZDC.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 12. MFA method added

**Subject:**
```text
MFA Factor Enrolled | ZDC
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>MFA Method Added | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Security Notice</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">MFA Method Enabled</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">A new multi-factor authentication method has been enabled on your ZDC account:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">MFA Factor</p>
                <p style="margin: 0 0 12px; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 600;">{{ .FactorType }}</p>
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Account</p>
                <p style="margin: 0; color: #EFECE6; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 13px;">{{ .Email }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0; color: #C8C5BE; font-size: 13px; line-height: 1.6;">If you did not enroll this MFA factor, secure your account immediately and contact ZDC support.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">This is an automated security notification from ZDC.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 13. MFA method removed

**Subject:**
```text
MFA Factor Removed | ZDC
```

**Body (Source):**
```html
<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>MFA Method Removed | ZDC</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0D0D0D; font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #EFECE6;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0D0D0D; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #161616; border: 1px solid #2E2E2E; border-radius: 16px; overflow: hidden;">
          <tr>
            <td align="center" style="padding: 36px 24px 28px; background-color: #121212; border-bottom: 1px solid #2E2E2E;">
              <img src="{{ .SiteURL }}/assets/icons/zdc-email-logo.png" alt="ZDC" width="64" height="64" style="display: block; border-radius: 14px; border: 1px solid #2E2E2E; background-color: #EFECE6; margin-bottom: 14px;">
              <h1 style="margin: 0; color: #FFFFFF; font-size: 24px; font-weight: 800; letter-spacing: 0.04em;">ZDC</h1>
              <p style="margin: 6px 0 0; color: #8E8E8E; font-size: 11px; font-weight: 600; letter-spacing: 2px; text-transform: uppercase;">Zagazig Digital Community</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; text-align: left;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 8px; background-color: #222222; border: 1px solid #2E2E2E; color: #EFECE6; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 16px;">Security Alert</span>
              <h2 style="margin: 0 0 14px; color: #FFFFFF; font-size: 22px; font-weight: 700; line-height: 1.3;">MFA Method Removed</h2>
              <p style="margin: 0 0 22px; color: #C8C5BE; font-size: 15px; line-height: 1.7;">A multi-factor authentication method was removed from your ZDC account:</p>
              <div style="background-color: #222222; border: 1px solid #2E2E2E; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Removed Factor</p>
                <p style="margin: 0 0 12px; color: #FFFFFF; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 14px; font-weight: 600;">{{ .FactorType }}</p>
                <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">Account</p>
                <p style="margin: 0; color: #EFECE6; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 13px;">{{ .Email }}</p>
              </div>
              <div style="background-color: #121212; border-left: 3px solid #EFECE6; border-radius: 8px; padding: 14px 16px;">
                <p style="margin: 0; color: #C8C5BE; font-size: 13px; line-height: 1.6;">If you did not remove this MFA method, reset your password immediately and contact ZDC support.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #121212; padding: 24px 28px; border-top: 1px solid #2E2E2E;">
              <p style="margin: 0 0 6px; color: #8E8E8E; font-size: 12px;">This is an automated security notification from ZDC.</p>
              <p style="margin: 0 0 8px; color: #5A5A5A; font-size: 11px;">&copy; 2026 ZDC — Zagazig Digital Community. All rights reserved.</p>
              <p style="margin: 0; color: #8E8E8E; font-size: 11px;">Developed by <a href="https://ahmed-attia-portfolio-git-main-ahm3d0xs-projects.vercel.app/" target="_blank" style="color: #EFECE6; text-decoration: none; border-bottom: 1px solid #5A5A5A;">Ahmed M Attia</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```
