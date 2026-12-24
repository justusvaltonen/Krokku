/**
 * Pluggable outbound mail.
 *
 * MAIL_MODE picks the transport:
 *  - `log`  (default): DevMailer prints to the console and keeps an in-memory
 *           outbox (what the test suite reads, and what a developer watches
 *           while trying the flow locally). Nothing leaves the machine.
 *  - `smtp`: SmtpMailer delivers through any SMTP relay (provider login, or a
 *           domain mailbox). Uses only node:net / node:tls, so no new package.
 *
 * Route code only sees the Mailer port; switching transports is config-only.
 */
import net from 'node:net'
import tls from 'node:tls'
import os from 'node:os'
import { randomBytes } from 'node:crypto'

import type { ServerConfig, SmtpConfig } from '../config'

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

const SMTP_TIMEOUT_MS = 15_000

function smtpTlsHost(host: string): tls.ConnectionOptions {
  // Keep the host for certificate verification; SNI is only for DNS names.
  return net.isIP(host) ? { host } : { host, servername: host }
}

interface Reply {
  code: number
  lines: string[]
}

/**
 * Minimal SMTP client session: one connection per message, line-buffered
 * replies, optional STARTTLS upgrade, PLAIN or LOGIN auth, DATA delivery.
 */
class SmtpSession {
  private socket!: net.Socket
  private buffer = ''
  private lines: string[] = []
  private waiter: { resolve: (line: string) => void; reject: (error: Error) => void } | null = null
  private failure: Error | null = null

  constructor(private readonly settings: SmtpConfig) {
    this.attach(
      settings.secure
        ? tls.connect({ ...smtpTlsHost(settings.host), port: settings.port })
        : net.connect({ host: settings.host, port: settings.port }),
    )
  }

  private attach(socket: net.Socket): void {
    this.socket = socket
    this.buffer = ''
    this.lines = []
    socket.setTimeout(SMTP_TIMEOUT_MS, () => socket.destroy(new Error('smtp_timeout')))
    socket.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8')
      let index: number
      while ((index = this.buffer.indexOf('\n')) >= 0) {
        this.lines.push(this.buffer.slice(0, index).replace(/\r$/, ''))
        this.buffer = this.buffer.slice(index + 1)
      }
      this.flush()
    })
    socket.on('error', (error: Error) => this.fail(error))
    socket.on('close', () => {
      this.fail(new Error('smtp_connection_closed'))
    })
  }

  private flush(): void {
    if (!this.waiter || this.lines.length === 0) return
    const waiter = this.waiter
    this.waiter = null
    waiter.resolve(this.lines.shift() as string)
  }

  private fail(error: Error): void {
    if (!this.failure) this.failure = error
    if (this.waiter) {
      const waiter = this.waiter
      this.waiter = null
      waiter.reject(this.failure)
    }
  }

  private readLine(): Promise<string> {
    if (this.lines.length > 0) return Promise.resolve(this.lines.shift() as string)
    if (this.failure) return Promise.reject(this.failure)
    return new Promise((resolve, reject) => {
      this.waiter = { resolve, reject }
    })
  }

  private async readReply(): Promise<Reply> {
    const first = await this.readLine()
    const match = /^(\d{3})([ -])/.exec(first)
    if (!match) throw new Error(`smtp_bad_reply:${first.slice(0, 80)}`)
    const code = Number(match[1])
    const lines = [first.slice(4)]
    let separator = match[2]
    while (separator === '-') {
      const next = await this.readLine()
      const nextMatch = /^(\d{3})([ -])/.exec(next)
      if (!nextMatch || Number(nextMatch[1]) !== code) throw new Error(`smtp_bad_reply:${next.slice(0, 80)}`)
      lines.push(next.slice(4))
      separator = nextMatch[2]
    }
    return { code, lines }
  }

  async expect(codes: number[]): Promise<Reply> {
    const reply = await this.readReply()
    if (!codes.includes(reply.code)) {
      throw new Error(`smtp_unexpected_reply:${reply.code}:${reply.lines.join(' ').slice(0, 200)}`)
    }
    return reply
  }

  async command(line: string, codes: number[]): Promise<Reply> {
    this.socket.write(`${line}\r\n`)
    return this.expect(codes)
  }

  /** Send the raw message after DATA was accepted, dot-stuffed, then read the reply. */
  async sendData(message: string): Promise<void> {
    const lines = message.replace(/\r?\n/g, '\r\n').split('\r\n')
    const stuffed = lines.map(line => (line.startsWith('.') ? `.${line}` : line)).join('\r\n')
    this.socket.write(`${stuffed}\r\n.\r\n`)
    await this.expect([250])
  }

  /** Upgrade a plain connection with STARTTLS and keep reading on the new socket. */
  async upgradeTls(): Promise<void> {
    this.socket.removeAllListeners()
    this.socket.on('error', () => {
      /* the TLS socket reports real errors from here on */
    })
    const secured = tls.connect({ ...smtpTlsHost(this.settings.host), socket: this.socket })
    this.failure = null
    this.attach(secured)
  }

  close(): void {
    this.socket.destroy()
  }
}

function envelopeAddress(value: string): string {
  const angle = /<([^>]+)>/.exec(value)
  const address = (angle ? angle[1] : value).trim()
  if (!/^[^\s<>@]+@[^\s<>@]+$/.test(address)) throw new Error('smtp_invalid_address')
  return address
}

function headerValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

function encodeHeader(value: string): string {
  const clean = headerValue(value)
  if (/^[\x20-\x7E]*$/.test(clean)) return clean
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`
}

function ehloName(): string {
  const name = os.hostname().replace(/[^A-Za-z0-9.-]/g, '-')
  return name && name.includes('.') ? name : 'wembly.local'
}

function buildMimeMessage(mail: OutgoingMail, from: string): string {
  const fromAddress = envelopeAddress(from)
  const domain = fromAddress.split('@')[1] ?? 'wembly.local'
  const body = Buffer.from(mail.text, 'utf8')
    .toString('base64')
    .replace(/.{1,76}/g, '$&\r\n')
  const headers = [
    `From: ${headerValue(from)}`,
    `To: ${headerValue(mail.to)}`,
    `Subject: ${encodeHeader(mail.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ]
  return `${headers.join('\r\n')}\r\n\r\n${body}`
}

/** Real delivery through an SMTP relay. One connection per message. */
export class SmtpMailer implements Mailer {
  constructor(private readonly settings: SmtpConfig) {}

  async send(mail: OutgoingMail): Promise<void> {
    const session = new SmtpSession(this.settings)
    try {
      await session.expect([220])
      const caps = await this.handshake(session)
      if (this.settings.user) await this.authenticate(session, caps)
      await session.command(`MAIL FROM:<${envelopeAddress(this.settings.from)}>`, [250])
      await session.command(`RCPT TO:<${envelopeAddress(mail.to)}>`, [250, 251])
      await session.command('DATA', [354])
      await session.sendData(buildMimeMessage(mail, this.settings.from))
      try {
        await session.command('QUIT', [221])
      } catch {
        /* delivery already accepted — a lost goodbye is not a failure */
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`smtp_send_failed:${reason}`)
    } finally {
      session.close()
    }
  }

  private async handshake(session: SmtpSession): Promise<string[]> {
    const reply = await session.command(`EHLO ${ehloName()}`, [250])
    if (this.settings.secure) return reply.lines
    const offersStartTls = reply.lines.some(line => line.toUpperCase().startsWith('STARTTLS'))
    if (!offersStartTls) return reply.lines
    await session.command('STARTTLS', [220])
    await session.upgradeTls()
    const upgraded = await session.command(`EHLO ${ehloName()}`, [250])
    return upgraded.lines
  }

  private async authenticate(session: SmtpSession, caps: string[]): Promise<void> {
    const authLine = caps.find(line => line.toUpperCase().startsWith('AUTH ')) ?? ''
    const methods = authLine.toUpperCase().slice('AUTH '.length).split(/\s+/).filter(Boolean)
    if (methods.length === 0 || methods.includes('PLAIN')) {
      const token = Buffer.from(`\0${this.settings.user}\0${this.settings.pass}`, 'utf8').toString('base64')
      await session.command(`AUTH PLAIN ${token}`, [235])
      return
    }
    if (methods.includes('LOGIN')) {
      await session.command('AUTH LOGIN', [334])
      await session.command(Buffer.from(this.settings.user, 'utf8').toString('base64'), [334])
      await session.command(Buffer.from(this.settings.pass, 'utf8').toString('base64'), [235])
      return
    }
    throw new Error(`smtp_auth_unsupported:${methods.join(',')}`)
  }
}

export function createMailer(config: Pick<ServerConfig, 'mailMode' | 'smtp'>): Mailer {
  if (config.mailMode === 'smtp') {
    if (!config.smtp) throw new Error('MAIL_MODE=smtp needs MAIL_HOST and MAIL_FROM.')
    return new SmtpMailer(config.smtp)
  }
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
