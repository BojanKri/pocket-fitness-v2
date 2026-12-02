import type { Locale } from '@pf/contracts';
import type { MailMessage } from './mailer.js';

export function passwordResetMail(to: string, locale: Locale, name: string, link: string): MailMessage {
  if (locale === 'sr') {
    return {
      to,
      subject: 'Pocket Fitness – nova lozinka',
      text: `Zdravo ${name},\n\nZa novu lozinku otvori link (važi 1 sat):\n${link}\n\nAko nisi ti tražio/la promenu, ignoriši ovaj mejl.`,
    };
  }
  return {
    to,
    subject: 'Pocket Fitness – reset your password',
    text: `Hi ${name},\n\nOpen this link to set a new password (valid for 1 hour):\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
  };
}
