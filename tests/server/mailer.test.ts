/**
 * Production config + SMTP transport tests.
 *
 * The SMTP client is exercised against a tiny in-process fake SMTP server on
 * 127.0.0.1 — real sockets, no outside network, no real provider. The TLS
 * paths (STARTTLS and implicit TLS) use a throwaway self-signed certificate
 * from ./fixtures, so the client skips certificate checks for those tests.
 */
import fs from 'node:fs'
import net from 'node:net'
import tls from 'node:tls'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { loadConfig } from '../../server/config'
import { createMailer, passwordResetMail, SmtpMailer, type OutgoingMail } from '../../server/auth/mailer'

const fixture = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const tlsCert = fs.readFileSync(fixture('smtp-tls-cert.pem'), 'utf8')
const tlsKey = fs.readFileSync(fixture('smtp-tls-key.pem'), 'utf8')

interface FakeSmtp {
  port: number
  messages: string[]
  commands: string[]
  close(): Promise<void>
}

interface FakeOptions {
  /** EHLO capability line (upper case-ish is fine). */
  auth?: string
  /** Reply to auth attempts: false sends 535. */
  acceptAuth?: boolean
  /** Advertise STARTTLS and upgrade the connection when the client asks. */
  startTls?: boolean
  /** Start as implicit TLS (port 465 style). */
  implicitTls?: boolean
}

async function startFakeSmtp(options: FakeOptions = {}): Promise<FakeSmtp> {
  const messages: string[] = []
  const commands: string[] = []
  const sockets = new Set<net.Socket>()
  const secureContext = options.startTls ? tls.createSecureContext({ key: tlsKey, cert: tlsCert }) : undefined
  const authLine = options.auth ?? 'AUTH PLAIN LOGIN'

  const attach = (socket: net.Socket, secured: boolean, greet: boolean): void => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {
      /* client went away */
    })
    let buffer = ''
    let inData = false
    let data = ''
    let authStep = 0
    if (greet) socket.write('220 fake.smtp ESMTP\r\n')

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8')
      let index: number
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)

        if (inData) {
          if (line === '.') {
            inData = false
            messages.push(data)
            data = ''
            socket.write('250 2.0.0 queued\r\n')
          } else {
            data += `${line}\r\n`
          }
          continue
        }

        // The two LOGIN challenge answers are base64 blobs, not commands.
        if (authStep === 1) {
          authStep = 2
          commands.push(`<user>${Buffer.from(line, 'base64').toString('utf8')}`)
          socket.write(options.acceptAuth === false ? '535 5.7.8 auth failed\r\n' : '334 UGFzc3dvcmQ6\r\n')
          continue
        }
        if (authStep === 2) {
          authStep = 0
          commands.push(`<pass>${Buffer.from(line, 'base64').toString('utf8')}`)
          socket.write(options.acceptAuth === false ? '535 5.7.8 auth failed\r\n' : '235 2.7.0 ok\r\n')
          continue
        }

        commands.push(line)
        const upper = line.toUpperCase()
        if (upper.startsWith('EHLO')) {
          const parts = ['fake.smtp']
          // A relay that offers STARTTLS normally hides AUTH until TLS is on.
          if (options.startTls && !secured) parts.push('STARTTLS')
          else if (authLine) parts.push(authLine)
          parts.push('SIZE 10485760')
          const reply = parts.map((part, i) => `250${i === parts.length - 1 ? ' ' : '-'}${part}`)
          socket.write(`${reply.join('\r\n')}\r\n`)
        } else if (upper === 'STARTTLS' && options.startTls && !secured && secureContext) {
          socket.write('220 2.0.0 ready for TLS\r\n', () => {
            socket.removeListener('data', onData)
            const wrapped = new tls.TLSSocket(socket, { isServer: true, secureContext })
            attach(wrapped, true, false)
          })
        } else if (upper.startsWith('AUTH PLAIN')) {
          socket.write(options.acceptAuth === false ? '535 5.7.8 auth failed\r\n' : '235 2.7.0 ok\r\n')
        } else if (upper === 'AUTH LOGIN') {
          authStep = 1
          socket.write('334 VXNlcm5hbWU6\r\n')
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 ok\r\n')
        } else if (upper === 'DATA') {
          inData = true
          socket.write('354 end with .\r\n')
        } else if (upper === 'QUIT') {
          socket.write('221 bye\r\n')
          socket.end()
        } else {
          socket.write('500 unknown\r\n')
        }
      }
    }

    socket.on('data', onData)
  }

  const server: net.Server = options.implicitTls
    ? tls.createServer({ key: tlsKey, cert: tlsCert }, socket => attach(socket, true, true))
    : net.createServer(socket => attach(socket, false, true))

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as net.AddressInfo
  return {
    port: address.port,
    messages,
    commands,
    close: () =>
      new Promise<void>(resolve => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}

function smtpSettings(port: number, extra: Partial<{ user: string; pass: string; from: string }> = {}) {
  return {
    host: '127.0.0.1',
    port,
    secure: false,
    user: extra.user ?? '',
    pass: extra.pass ?? '',
    from: extra.from ?? 'Wembly <no-reset@wembly.test>',
  }
}

const resetMail: OutgoingMail = passwordResetMail('player@wembly.test', 'http://localhost:5173', 'tok-123', '2026-01-01T00:30:00.000Z')

function decodeBody(message: string): string {
  const split = message.indexOf('\r\n\r\n')
  const b64 = message.slice(split + 4).replace(/\r\n/g, '')
  return Buffer.from(b64, 'base64').toString('utf8')
}

/** Run a TLS test against the self-signed fixture without cert checks. */
async function withoutCertCheck(body: () => Promise<void>): Promise<void> {
  const previous = process.env.NODE_TLS_REJECT_UNAUTHORIZED
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
  try {
    await body()
  } finally {
    if (previous === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = previous
  }
}

let fake: FakeSmtp | null = null

afterEach(async () => {
  if (fake) await fake.close()
  fake = null
})

describe('server config: listen host', () => {
  it('defaults to 127.0.0.1 and reads HOST from the env', () => {
    expect(loadConfig({}).host).toBe('127.0.0.1')
    expect(loadConfig({ HOST: ' 0.0.0.0 ' }).host).toBe('0.0.0.0')
    expect(loadConfig({ PORT: '9000' }).port).toBe(9000)
  })
})

describe('server config: mail', () => {
  it('defaults to log mode with no SMTP settings', () => {
    const config = loadConfig({})
    expect(config.mailMode).toBe('log')
    expect(config.smtp).toBeNull()
    expect(createMailer(config).constructor.name).toBe('DevMailer')
  })

  it('reads SMTP settings when MAIL_MODE=smtp', () => {
    const config = loadConfig({
      MAIL_MODE: 'smtp',
      MAIL_HOST: 'smtp.example.test',
      MAIL_USER: 'user',
      MAIL_PASS: 'secret',
      MAIL_FROM: 'Wembly <no-reset@example.test>',
    })
    expect(config.mailMode).toBe('smtp')
    expect(config.smtp).toEqual({
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      user: 'user',
      pass: 'secret',
      from: 'Wembly <no-reset@example.test>',
    })
    expect(createMailer(config)).toBeInstanceOf(SmtpMailer)
  })

  it('turns on implicit TLS for port 465 unless MAIL_SECURE says otherwise', () => {
    const base = { MAIL_MODE: 'smtp', MAIL_HOST: 'smtp.example.test', MAIL_FROM: 'a@example.test' }
    expect(loadConfig({ ...base, MAIL_PORT: '465' }).smtp?.secure).toBe(true)
    expect(loadConfig({ ...base, MAIL_PORT: '465', MAIL_SECURE: 'false' }).smtp?.secure).toBe(false)
    expect(loadConfig({ ...base, MAIL_PORT: '587', MAIL_SECURE: 'true' }).smtp?.secure).toBe(true)
  })

  it('fails clearly when smtp mode is missing required values', () => {
    expect(() => loadConfig({ MAIL_MODE: 'smtp', MAIL_FROM: 'a@example.test' })).toThrow(/MAIL_HOST/)
    expect(() => loadConfig({ MAIL_MODE: 'smtp', MAIL_HOST: 'smtp.example.test' })).toThrow(/MAIL_FROM/)
    expect(() =>
      loadConfig({ MAIL_MODE: 'smtp', MAIL_HOST: 'smtp.example.test', MAIL_FROM: 'a@example.test', MAIL_USER: 'user' }),
    ).toThrow(/MAIL_USER and MAIL_PASS/)
  })
})

describe('SMTP transport', () => {
  it('delivers a reset mail with AUTH PLAIN and the right headers', async () => {
    fake = await startFakeSmtp()
    const mailer = new SmtpMailer(smtpSettings(fake.port, { user: 'relay-user', pass: 'relay-pass' }))
    await mailer.send(resetMail)

    expect(fake.messages).toHaveLength(1)
    const raw = fake.messages[0]
    expect(raw).toContain('From: Wembly <no-reset@wembly.test>')
    expect(raw).toContain('To: player@wembly.test')
    expect(raw).toContain('Subject: Reset your Wembly password')
    expect(raw).toContain('Content-Transfer-Encoding: base64')
    expect(decodeBody(raw)).toBe(resetMail.text)
    expect(decodeBody(raw)).toContain('http://localhost:5173/?reset=tok-123')

    const authPlain = fake.commands.find(c => c.startsWith('AUTH PLAIN '))
    expect(authPlain).toBeDefined()
    const token = Buffer.from(authPlain!.slice('AUTH PLAIN '.length), 'base64').toString('utf8')
    expect(token).toBe('\0relay-user\0relay-pass')
    expect(fake.commands).toContain('MAIL FROM:<no-reset@wembly.test>')
    expect(fake.commands).toContain('RCPT TO:<player@wembly.test>')
    expect(fake.commands.some(c => c.toUpperCase() === 'STARTTLS')).toBe(false)
    expect(fake.commands.at(-1)).toBe('QUIT')
  })

  it('uses AUTH LOGIN when the relay only offers LOGIN', async () => {
    fake = await startFakeSmtp({ auth: 'AUTH LOGIN' })
    const mailer = new SmtpMailer(smtpSettings(fake.port, { user: 'relay-user', pass: 'relay-pass' }))
    await mailer.send(resetMail)

    expect(fake.messages).toHaveLength(1)
    expect(fake.commands).toContain('AUTH LOGIN')
    expect(fake.commands).toContain('<user>relay-user')
    expect(fake.commands).toContain('<pass>relay-pass')
  })

  it('skips auth when no login is configured', async () => {
    fake = await startFakeSmtp()
    const mailer = new SmtpMailer(smtpSettings(fake.port))
    await mailer.send(resetMail)

    expect(fake.messages).toHaveLength(1)
    expect(fake.commands.some(c => c.toUpperCase().startsWith('AUTH'))).toBe(false)
  })

  it('upgrades a plain connection with STARTTLS before auth and delivery', async () => {
    await withoutCertCheck(async () => {
      fake = await startFakeSmtp({ startTls: true })
      const mailer = new SmtpMailer(smtpSettings(fake.port, { user: 'relay-user', pass: 'relay-pass' }))
      await mailer.send(resetMail)

      expect(fake.messages).toHaveLength(1)
      expect(decodeBody(fake.messages[0])).toBe(resetMail.text)

      const upper = fake.commands.map(c => c.toUpperCase())
      const startTlsAt = upper.indexOf('STARTTLS')
      const authAt = upper.findIndex(c => c.startsWith('AUTH '))
      expect(startTlsAt).toBeGreaterThan(-1)
      expect(authAt).toBeGreaterThan(startTlsAt)
      expect(upper.slice(0, startTlsAt).some(c => c.startsWith('AUTH'))).toBe(false)
      expect(upper.filter(c => c.startsWith('EHLO'))).toHaveLength(2)
      expect(fake.commands).toContain('MAIL FROM:<no-reset@wembly.test>')
      expect(fake.commands.at(-1)).toBe('QUIT')
    })
  })

  it('delivers over implicit TLS without sending STARTTLS', async () => {
    await withoutCertCheck(async () => {
      fake = await startFakeSmtp({ implicitTls: true })
      const mailer = new SmtpMailer({
        ...smtpSettings(fake.port, { user: 'relay-user', pass: 'relay-pass' }),
        secure: true,
      })
      await mailer.send(resetMail)

      expect(fake.messages).toHaveLength(1)
      expect(decodeBody(fake.messages[0])).toBe(resetMail.text)

      const upper = fake.commands.map(c => c.toUpperCase())
      expect(upper).not.toContain('STARTTLS')
      expect(upper.filter(c => c.startsWith('EHLO'))).toHaveLength(1)
      const authPlain = fake.commands.find(c => c.startsWith('AUTH PLAIN '))
      expect(authPlain).toBeDefined()
      expect(Buffer.from(authPlain!.slice('AUTH PLAIN '.length), 'base64').toString('utf8')).toBe(
        '\0relay-user\0relay-pass',
      )
    })
  })

  it('turns a refused login into a clear send error', async () => {
    fake = await startFakeSmtp({ acceptAuth: false })
    const mailer = new SmtpMailer(smtpSettings(fake.port, { user: 'relay-user', pass: 'wrong' }))
    await expect(mailer.send(resetMail)).rejects.toThrow(/smtp_send_failed:.*535/)
    expect(fake.messages).toHaveLength(0)
  })

  it('reports an unreachable relay as a send error', async () => {
    const probe = net.createServer()
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve))
    const port = (probe.address() as net.AddressInfo).port
    await new Promise<void>(resolve => probe.close(() => resolve()))

    const mailer = new SmtpMailer(smtpSettings(port))
    await expect(mailer.send(resetMail)).rejects.toThrow(/smtp_send_failed:/)
  })

  it('encodes a non-ASCII subject and keeps a body that starts with a dot', async () => {
    fake = await startFakeSmtp()
    const mailer = new SmtpMailer(smtpSettings(fake.port))
    await mailer.send({ to: 'player@wembly.test', subject: 'Hyvää yötä', text: '.starts with a dot\nsecond line' })

    const raw = fake.messages[0]
    expect(raw).toMatch(/Subject: =\?UTF-8\?B\?/)
    expect(decodeBody(raw)).toBe('.starts with a dot\nsecond line')
  })
})
