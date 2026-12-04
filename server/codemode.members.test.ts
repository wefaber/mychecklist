import { describe, expect, test } from 'bun:test'
import { createTeamOrg, removeMember } from './db/testing'
import { world } from './mcp/testing'
import { inviteMember } from './services/members'

describe('Code Mode: miembros e invitaciones de la org', () => {
  test('members.list devuelve quién está, con su rol, su fuente y desde cuándo', async () => {
    const w = await world()
    const { secret } = w.token(w.a.userId, w.orgA, 'read')
    const out = await w.exec(secret, 'return await checklist.members.list()')
    expect(out.status).toBe(200)
    expect(out.body.result).toEqual([
      {
        userId: w.a.userId,
        login: 'alice',
        name: 'Alice',
        avatarUrl: null,
        role: 'owner',
        source: 'manual',
        joinedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      },
    ])
  })

  test('members.list revisa la membresía en cada llamada: al salir, el token deja de ver', async () => {
    const w = await world()
    const team = createTeamOrg(w.db, 'equipo', [
      { userId: w.a.userId, role: 'owner' },
      { userId: w.b.userId, role: 'admin' },
    ])
    const { secret } = w.token(w.b.userId, team, 'read', 'tailnet')
    const before = await w.exec(
      secret,
      'return await checklist.members.list()',
      'execute',
      'tailnet',
    )
    expect(before.status).toBe(200)
    expect(before.body.result.map((m: any) => m.login)).toEqual([
      'alice',
      'bob',
    ])
    removeMember(w.db, team, w.b.userId)
    const after = await w.exec(
      secret,
      'return await checklist.members.list()',
      'execute',
      'tailnet',
    )
    expect(after.body.ok).toBe(false)
    expect(after.body.error.message).toContain('FORBIDDEN')
  })

  test('invitations.list devuelve las vigentes de la org del token', async () => {
    const w = await world()
    const team = createTeamOrg(w.db, 'equipo', [
      { userId: w.a.userId, role: 'owner' },
    ])
    const invitation = inviteMember(
      { db: w.db, bus: w.bus },
      { userId: w.a.userId, ingress: 'tailnet' },
      { orgId: team, login: 'carol', role: 'member' },
    )
    const { secret } = w.token(w.a.userId, team, 'read', 'tailnet')
    const out = await w.exec(
      secret,
      'return await checklist.invitations.list()',
      'execute',
      'tailnet',
    )
    expect(out.status).toBe(200)
    expect(out.body.result).toEqual([
      {
        id: invitation.id,
        login: 'carol',
        role: 'member',
        invitedBy: 'alice',
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      },
    ])
  })

  test('invitations.list no cruza de org: cada token ve solo la suya', async () => {
    const w = await world()
    const team = createTeamOrg(w.db, 'equipo', [
      { userId: w.a.userId, role: 'owner' },
    ])
    inviteMember(
      { db: w.db, bus: w.bus },
      { userId: w.a.userId, ingress: 'tailnet' },
      { orgId: team, login: 'carol', role: 'member' },
    )
    const { secret } = w.token(w.a.userId, w.orgA, 'read')
    const out = await w.exec(
      secret,
      'return await checklist.invitations.list()',
    )
    expect(out.status).toBe(200)
    expect(out.body.result).toEqual([])
  })
})
