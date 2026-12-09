/**
 * Alta de operador de un token de agente (issue #32 de codemode, ADR 0013): crea un `mck_` directo en la base con la
 * puerta explícita, sin pasar por GraphQL. Existe porque `createApiToken` ata el token a la puerta de la sesión y no
 * hay forma de emitir uno `public` desde una sesión de la tailnet; este script corre en el host que tiene la base, así
 * que no necesita sesión: el acceso al host ya es la credencial.
 *
 *   MYCHECKLIST_DB=~/data/mychecklist/mychecklist.db bun scripts/create-agent-token.ts \
 *     --user <login|id> --name "Hermes (gateway)" [--mode read|write] [--days 90|0] \
 *     [--ingress public|tailnet] [--org <id>] [--env-out <path> [--env-var <NOMBRE>]]
 *
 * Defaults: `--ingress public` (la puerta por la que el gateway llega al producto), `--mode write`, `--days 90`
 * (`0` = sin vencimiento) y la org personal del usuario. El secreto se imprime una sola vez por stdout y nada más va a
 * stdout, así que se puede encadenar directo al alta del gateway:
 *
 *   bun scripts/create-agent-token.ts --user … --name … \
 *     | bun <codemode>/apps/gateway/src/cli.ts token provision --label … --scopes checklist:write --ingress public
 *
 * Con `--env-out` también (o en su lugar) deja el secreto en ese archivo con modo 600: solo el secreto, listo para
 * `token provision --token-file <path>`; con `--env-var NOMBRE` escribe `NOMBRE=<secreto>` en vez del secreto pelado.
 * Los datos de la fila (id, nombre, puerta, hint) van por stderr.
 */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Database } from 'bun:sqlite'
import {
  findUserId,
  listOrgsFor,
  personalOrgIdFor,
} from '../server/db/accounts'
import { openDb } from '../server/db/connection'
import { migrate } from '../server/db/migrate'
import {
  insertApiToken,
  type ApiTokenRow,
  type TokenMode,
} from '../server/db/tokens'
import type { Ingress } from '../server/ingress'
import { MAX_TOKEN_NAME } from '../server/services/tokens'
import { cleanText } from '../server/services/validate'

const DAY_MS = 24 * 60 * 60 * 1000

export const USAGE =
  'uso: bun scripts/create-agent-token.ts --user <login|id> --name <nombre> ' +
  '[--mode read|write] [--days <n>|0] [--ingress public|tailnet] [--org <id>] ' +
  '[--env-out <path> [--env-var <NOMBRE>]]'

export type CreateAgentTokenOptions = {
  user: string
  org?: string
  ingress: Ingress
  mode: TokenMode
  name: string
  /** Días() hasta vencer; `0` = sin vencimiento. */
  expiresInDays: number
  envOut?: string
  envVar?: string
}

/** Flags de un valor conocidas; todo lo demás es error, que el operador lo vea antes de crear nada. */
const VALUE_FLAGS = new Set([
  'user',
  'login',
  'org',
  'ingress',
  'mode',
  'name',
  'label',
  'days',
  'expires-in-days',
  'env-out',
  'env-var',
])

export function parseCreateAgentTokenArgs(
  argv: string[],
): CreateAgentTokenOptions {
  const flags = new Map<string, string>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (!arg.startsWith('--')) throw new Error(`argumento inesperado: ${arg}`)
    const eq = arg.indexOf('=')
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq)
    if (!VALUE_FLAGS.has(key)) throw new Error(`flag desconocida: --${key}`)
    const value = eq === -1 ? argv[++i] : arg.slice(eq + 1)
    if (value === undefined || value === '')
      throw new Error(`--${key} necesita un valor`)
    flags.set(key, value)
  }
  const user = flags.get('user') ?? flags.get('login')
  const name = flags.get('name') ?? flags.get('label')
  if (!user) throw new Error('falta --user <login|id>')
  if (!name) throw new Error('falta --name <nombre>')
  const ingress = flags.get('ingress') ?? 'public'
  if (ingress !== 'public' && ingress !== 'tailnet')
    throw new Error(`--ingress debe ser public o tailnet, no "${ingress}"`)
  const mode = flags.get('mode') ?? 'write'
  if (mode !== 'read' && mode !== 'write')
    throw new Error(`--mode debe ser read o write, no "${mode}"`)
  const daysRaw = flags.get('days') ?? flags.get('expires-in-days') ?? '90'
  const expiresInDays = Number(daysRaw)
  if (!Number.isInteger(expiresInDays) || expiresInDays < 0)
    throw new Error(`--days debe ser un entero >= 0 (0 = sin vencimiento)`)
  const envVar = flags.get('env-var')
  if (envVar !== undefined && !/^[A-Z_][A-Z0-9_]*$/.test(envVar))
    throw new Error(
      `--env-var "${envVar}" debe ser un nombre de entorno (A-Z, 0-9, _)`,
    )
  if (envVar !== undefined && !flags.has('env-out'))
    throw new Error('--env-var solo tiene sentido con --env-out')
  return {
    user,
    org: flags.get('org'),
    ingress,
    mode,
    name,
    expiresInDays,
    envOut: flags.get('env-out'),
    envVar,
  }
}

/**
 * Crea el token en la base con la puerta pedida. El usuario se resuelve por id o login (lo mismo que
 * `WCM_GATEWAY_USER`); la org es la personal salvo `--org`, que exige membresía.
 */
export function createAgentToken(
  db: Database,
  opts: CreateAgentTokenOptions,
  now = Date.now(),
): { row: ApiTokenRow; secret: string } {
  const name = cleanText(opts.name, {
    max: MAX_TOKEN_NAME,
    label: 'El nombre',
  })
  const userId = findUserId(db, opts.user)
  if (!userId) throw new Error(`usuario no encontrado: ${opts.user}`)
  let orgId: string | null
  if (opts.org) {
    orgId = listOrgsFor(db, userId, 'tailnet').some((o) => o.id === opts.org)
      ? opts.org
      : null
    if (!orgId)
      throw new Error(`el usuario no es miembro de la org ${opts.org}`)
  } else {
    orgId = personalOrgIdFor(db, userId)
    if (!orgId) throw new Error(`el usuario ${opts.user} no tiene org personal`)
  }
  return insertApiToken(
    db,
    {
      userId,
      orgId,
      ingress: opts.ingress,
      mode: opts.mode,
      name,
      expiresAt:
        opts.expiresInDays === 0 ? null : now + opts.expiresInDays * DAY_MS,
    },
    now,
  )
}

/** El archivo del secreto (600): pelado para `token provision --token-file`, o `NOMBRE=secreto` con `--env-var`. */
export function writeTokenFile(
  path: string,
  secret: string,
  envVar?: string,
): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, envVar ? `${envVar}=${secret}\n` : `${secret}\n`, {
    mode: 0o600,
  })
  chmodSync(path, 0o600)
}

if (import.meta.main) {
  try {
    const opts = parseCreateAgentTokenArgs(process.argv.slice(2))
    const path = process.env.MYCHECKLIST_DB ?? './data/mychecklist.db'
    mkdirSync(dirname(path), { recursive: true })
    const db = openDb(path)
    migrate(db)
    const { row, secret } = createAgentToken(db, opts)
    if (opts.envOut) writeTokenFile(opts.envOut, secret, opts.envVar)
    console.error(
      `token ${row.id} "${row.name}" user=${row.userId} org=${row.orgId} ` +
        `ingress=${row.ingress} mode=${row.mode} hint=…${row.hint} ` +
        `expires=${row.expiresAt ? new Date(row.expiresAt).toISOString() : 'nunca'}` +
        (opts.envOut ? ` env-out=${opts.envOut} (mode 600)` : ''),
    )
    console.log(secret)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    console.error(USAGE)
    process.exit(1)
  }
}
