/**
 * Pluggable outbound mail.
 *
 * The Mailer port exists so password-reset delivery has one seam: the dev
 * transport prints to the console and keeps an in-memory outbox (what the test
 * suite reads, and what a developer watches while trying the flow locally).
 * Real delivery plugs in later by implementing Mailer for SMTP/API and
 * selecting it from MAIL_MODE — no route code changes.
 */

export interface OutgoingMail {
  to: string
  subject: string
  text: string
}

export interface Mailer {
  send(mail: OutgoingMail): Promise<void>
}

/** Dev transport: logs and records everything in memory. Nothing leaves. */
export class DevMailer implements Mailer {
  readonly outbox: OutgoingMail[] = []

  async send(mail: OutgoingMail): Promise<void> {
    this.outbox.push(mail)
    console.log(`[mail:log] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`)
  }
}

export function createMailer(mode: string): Mailer {
  // Future: switch on mode ('smtp', …) once real credentials exist.
  void mode
  return new DevMailer()
}

/** Compose the reset message; the link points at the client app, not the API. */
export function passwordResetMail(to: string, appOrigin: string, token: string, expiresAt: string): OutgoingMail {
  const link = `${appOrigin}/?reset=${encodeURIComponent(token)}`
  return {
    to,
    subject: 'Reset your Wembly password',
    text: [
      'Someone asked to reset the Wembly password for this address.',
      '',
      `Open this link to choose a new password (it expires ${expiresAt}):`,
      link,
      '',
      'If this was not you, no action is needed — the link is single-use and expires on its own.',
    ].join('\n'),
  }
}