import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createPersonalOrg,
  findUserId,
  upsertUser,
} from '../server/db/accounts'
import { openDb } from '../server/db/connection'
import { migrate } from '../server/db/migrate'
import { findApiToken } from '../server/db/tokens'
import {
  createAgentToken,
  parseCreateAgentTokenArgs,
  writeTokenFile,
} from './create-agent-token'

const opts = (over: Record<string, string | number> = {}) =>
  parseCreateAgentTokenArgs([
    '--user',
    'alice',
    '--name',
    'gateway agent',
    ...Object.entries(over).flatMap(([k, v]) => [`--${k}`, String(v)]),
  ])

function seededDb() {
  const db = openDb(':memory:')
  migrate(db)
  const { user } = upsertUser(
    db,
    { id: 1, login: 'alice', name: 'Alice', avatarUrl: null },
    Date.now(),
  )
  const org = createPersonalOrg(db, user, Date.now())
  return { db, user, org }
}

describe('parseCreateAgentTokenArgs', () => {
  test('defaults: ingress public, mode write, 90 días, org personal', () => {
    const o = opts()
    expect(o.ingress).toBe('public')
    expect(o.mode).toBe('write')
    expect(o.expiresInDays).toBe(90)
    expect(o.org).toBeUndefined()
  })

  test('--ingress y --mode se pueden pisar, también con --flag=valor', () => {
    const o = parseCreateAgentTokenArgs([
      '--user=alice',
      '--name=agente',
      '--ingress=tailnet',
      '--mode',
      'read',
      '--days',
      '0',
    ])
    expect(o.ingress).toBe('tailnet')
    expect(o.mode).toBe('read')
    expect(o.expiresInDays).toBe(0)
  })

  test('faltan user o name, sobra una flag o un posicional: error sin crear nada', () => {
    expect(() => parseCreateAgentTokenArgs(['--name', 'x'])).toThrow('--user')
    expect(() => parseCreateAgentTokenArgs(['--user', 'alice'])).toThrow(
      '--name',
    )
    expect(() => opts({ ingress: 'otra' })).toThrow('--ingress')
    expect(() => opts({ mode: 'admin' })).toThrow('--mode')
    expect(() => opts({ days: '-1' })).toThrow('--days')
    expect(() => opts({ sorpresa: '1' })).toThrow('desconocida')
    expect(() =>
      parseCreateAgentTokenArgs(['--user', 'alice', '--name', 'x', 'pos']),
    ).toThrow('inesperado')
  })
})

describe('createAgentToken', () => {
  test('emite un token public utilizable solo por el listener público', () => {
    const { db, user, org } = seededDb()
    const now = Date.now()
    const { row, secret } = createAgentToken(db, opts(), now)
    expect(secret).toMatch(/^mck_/)
    expect(row).toMatchObject({
      userId: user.id,
      orgId: org.id,
      ingress: 'public',
      mode: 'write',
      name: 'gateway agent',
    })
    expect(row.expiresAt).toBe(now + 90 * 86_400_000)
    expect(findApiToken(db, secret, 'public', now)?.id).toBe(row.id)
    expect(findApiToken(db, secret, 'tailnet', now)).toBeNull()
  })

  test('resuelve el usuario por id o por login y la org por flag con membresía', () => {
    const { db, user, org } = seededDb()
    const byId = createAgentToken(db, opts({ user: user.id }))
    expect(byId.row.userId).toBe(user.id)
    const byOrg = createAgentToken(
      db,
      opts({ org: org.id, ingress: 'tailnet' }),
    )
    expect(byOrg.row.orgId).toBe(org.id)
    expect(byOrg.row.ingress).toBe('tailnet')
    expect(() => createAgentToken(db, opts({ org: 'no-existe' }))).toThrow(
      'no es miembro',
    )
    expect(() => createAgentToken(db, opts({ user: 'nadie' }))).toThrow(
      'no encontrado',
    )
    expect(findUserId(db, user.login)).toBe(user.id)
  })

  test('--days 0 es sin vencimiento', () => {
    const { db } = seededDb()
    const { row } = createAgentToken(db, opts({ days: 0 }))
    expect(row.expiresAt).toBeNull()
  })

  test('writeTokenFile deja el secreto pelado (o NOMBRE=secreto) en un archivo 600', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mck-agent-token-'))
    const plain = join(dir, 'token.txt')
    writeTokenFile(plain, 'mck_secreto')
    expect(readFileSync(plain, 'utf8')).toBe('mck_secreto\n')
    const env = join(dir, 'agent.env')
    writeTokenFile(env, 'mck_secreto', 'WCM_AGENT_TOKEN')
    expect(readFileSync(env, 'utf8')).toBe('WCM_AGENT_TOKEN=mck_secreto\n')
    if (process.platform !== 'win32')
      expect(statSync(plain).mode & 0o777).toBe(0o600)
  })
})
