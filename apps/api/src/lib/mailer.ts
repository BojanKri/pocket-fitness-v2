import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface SentMail extends MailMessage {
  id: string;
  sentAt: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
  /** Poslednji poslati mejlovi (samo dev/test). */
  recent(): SentMail[];
}

/**
 * Lokalno: ništa se ne šalje. Mejl se čuva u memoriji (pregled na /api/dev/mailbox)
 * i, ako je zadat folder, kao JSON fajl. Pravi SMTP dolazi u Fazi 7.
 */
export function createLocalMailer(opts: { dir?: string; log?: (msg: string) => void } = {}): Mailer {
  const sent: SentMail[] = [];
  const dir = opts.dir ? resolve(opts.dir) : undefined;
  return {
    async send(msg) {
      const mail: SentMail = { ...msg, id: crypto.randomUUID(), sentAt: new Date().toISOString() };
      sent.unshift(mail);
      sent.length = Math.min(sent.length, 50);
      if (dir) {
        await mkdir(dir, { recursive: true });
        await writeFile(
          join(dir, `${mail.sentAt.replace(/[:.]/g, '-')}.json`),
          JSON.stringify(mail, null, 2),
        );
      }
      opts.log?.(`mail → ${msg.to}: ${msg.subject}`);
    },
    recent: () => [...sent],
  };
}
