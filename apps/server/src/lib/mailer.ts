import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transport = config.smtp
  ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    })
  : null;

/** Last emails sent (only kept in tests / dev without SMTP, for inspection). */
export const outbox: { to: string; subject: string; text: string; link?: string }[] = [];

export async function sendMail(to: string, subject: string, text: string, link?: string) {
  if (transport && config.smtp) {
    await transport.sendMail({ from: config.smtp.from, to, subject, text });
    return;
  }
  outbox.push({ to, subject, text, link });
  if (outbox.length > 50) outbox.shift();
  if (!config.isTest) console.log(`\n✉️  [email sin SMTP] Para: ${to}\n   Asunto: ${subject}\n   ${link ?? text}\n`);
}
