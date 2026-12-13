import type { Database } from 'bun:sqlite'
import { createQuickJsSandbox } from '@wefaber/codemode-sandbox-quickjs'
import {
  createWcmHandler,
  verifyIdentity,
  type Principal,
} from '@wefaber/codemode-mcp'
import type { Limits } from '@wefaber/codemode'
import { Elysia } from 'elysia'
import type { Config } from '../config'
import {
  findApiToken,
  findApiTokenByHash,
  findApiTokenByHashAnyState,
  touchApiToken,
  type TokenMode,
} from '../db/tokens'
import { findUserId, personalOrgIdFor } from '../db/accounts'
import { insertCodemodeRun } from '../db/runs'
import type { Bus } from '../events'
import type { Ingress } from '../ingress'
import { registry, scopesFor, type OpContext } from '../services/registry'
import type { Limiter } from '@wefaber/codemode-mcp'

type Options = {
  db: Database
  bus: Bus
  ingress: Ingress
  config: Config
  now: () => number
  limiter: Limiter
  /** Solo los tests bajan los límites. */
  limits?: Partial<Limits>
}

const INSTRUCTIONS =
  'MyChecklist por Code Mode: dos herramientas. `search` corre JavaScript sobre `spec` (la API descripta como datos) ' +
  'y devuelve solo lo que el código retorna: usala para encontrar operaciones. `execute` corre JavaScript con ' +
  '`codemode.checklist.<grupo>.<operación>(entrada)` (async, p. ej. `await codemode.checklist.items.create({ listId, text })`); ' +
  'encadená todas las llamadas necesarias en una sola ejecución y devolvé con `return` solo lo que haga falta. Sin red ni ' +
  'archivos; hasta 50 llamadas y 5 segundos por ejecución.'

/**
 * Los scopes que vale una llamada del gateway, `admin` y `write` incluyendo los de abajo. `ceiling` es el modo del
 * token `mck_` cuando acá existe uno: el gateway no amplía lo que ese token ya podía, aunque el hash no importe.
 */
export function gatewayScopes(
  granted: string[],
  ceiling?: TokenMode,
): string[] {
  const write = granted.some(
    (scope) => scope === 'checklist:write' || scope === 'checklist:admin',
  )
  const read = write || granted.includes('checklist:read')
  if (!read) return []
  if (ceiling === 'read') return scopesFor('read')
  return write ? scopesFor('write') : scopesFor('read')
}

type Owner = { userId: string; orgId: string }

/** Una resolución por base: `WCM_GATEWAY_USER` no cambia mientras el proceso vive. */
const ownerCache = new WeakMap<object, Map<string, Owner | null>>()

/**
 * De quién son los datos cuando el token del gateway no es un `mck_` de este nodo (ADR 0013): la cuenta que eligió el
 * operador en `WCM_GATEWAY_USER` (id o login de GitHub) y su org personal, o `WCM_GATEWAY_ORG` si la fijó.
 */
function gatewayOwner(opts: Options): Owner | null {
  const who = opts.config.gatewayUser
  if (!who) return null
  const key = `${who}|${opts.config.gatewayOrg ?? ''}`
  let memo = ownerCache.get(opts.db)
  if (!memo) ownerCache.set(opts.db, (memo = new Map()))
  if (!memo.has(key)) {
    const userId = findUserId(opts.db, who)
    const orgId =
      opts.config.gatewayOrg ??
      (userId ? personalOrgIdFor(opts.db, userId) : null)
    memo.set(key, userId && orgId ? { userId, orgId } : null)
  }
  return memo.get(key)!
}

const refused = (status: number, code: string, message: string) =>
  Response.json({ ok: false, error: { code, message } }, { status })

/**
 * `/codemode/search`, `/codemode/execute` y `/mcp` (ADR 0002, 0007 y 0010): el transporte, el sandbox y el límite
 * vienen de `@wefaber/codemode*`; acá solo se resuelve quién llama. Autentican con `Authorization: Bearer mck_...`: el
 * token da el usuario, la org y la puerta, y nunca una cookie. Un `Origin` de navegador que no sea uno de los dos
 * propios no entra; un agente no manda `Origin`. Detrás del gateway la identidad viene firmada y un token nuevo (que
 * no existe acá) actúa como `WCM_GATEWAY_USER`.
 */
export function codemodeRoutes(opts: Options) {
  const handler = createWcmHandler<OpContext>({
    registry,
    sandbox: createQuickJsSandbox(),
    limiter: opts.limiter,
    limits: opts.limits,
    // `checklist.*` sigue funcionando una minor más: los agentes ya escritos usan el nombre corto (ADR 0010).
    aliases: { checklist: 'codemode.checklist' },
    instructions: INSTRUCTIONS,
    now: opts.now,
    audit: (row) => insertCodemodeRun(opts.db, row),
    onError: (err, where) => console.error(`codemode ${where}:`, err),
    auth: async (request): Promise<Principal<OpContext> | Response | null> => {
      const origin = request.headers.get('origin')
      if (
        origin !== null &&
        origin !== opts.config.origins.public &&
        origin !== opts.config.origins.tailnet
      )
        return Response.json(
          {
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Origen no permitido' },
          },
          { status: 403 },
        )
      // Detrás del gateway (ADR 0013): identidad firmada con la clave compartida; el token del agente nunca llega.
      if (request.headers.get('x-wcm-via') === 'gateway') {
        if (!opts.config.gatewaySecret) {
          console.error(
            'codemode identity: WCM_GATEWAY_SECRET is not configured, so every call with x-wcm-via: gateway is refused',
          )
          return null
        }
        const id = await verifyIdentity(
          opts.config.gatewaySecret,
          request.headers,
        )
        if (!id) {
          console.error(
            'codemode identity: the gateway signature did not verify (another WCM_GATEWAY_SECRET, a timestamp more than 60 s off, or missing x-wcm-* headers)',
          )
          return null
        }
        // Un `mck_` importado sigue mandando: dice de quién son los datos y hasta dónde llega.
        const token = findApiTokenByHash(
          opts.db,
          id.tokenHash,
          opts.ingress,
          opts.now(),
        )
        // Revocado, vencido o de otra puerta: el hash es de acá, así que no cae en la cuenta del nodo. El log nombra
        // la causa con solo el prefijo del hash: un 401 mudo no distingue un token apagado de uno de la otra puerta.
        if (!token) {
          const known = findApiTokenByHashAnyState(opts.db, id.tokenHash)
          if (known) {
            const cause =
              known.revokedAt !== null
                ? 'revoked'
                : known.expiresAt !== null && known.expiresAt <= opts.now()
                  ? 'expired'
                  : `ingress mismatch (stored=${known.ingress} arrival=${opts.ingress})`
            console.error(
              `codemode identity: known token hash prefix ${id.tokenHash.slice(0, 8)} refused: ${cause}`,
            )
            return null
          }
        }
        const scopes = gatewayScopes(id.scopes, token?.mode)
        if (scopes.length === 0)
          return refused(
            403,
            'FORBIDDEN',
            'El token no tiene acceso a checklist',
          )
        // Sin token importado, la cuenta del nodo.
        const owner = token
          ? { userId: token.userId, orgId: token.orgId }
          : gatewayOwner(opts)
        if (!owner)
          return refused(
            503,
            'HOST_ERROR',
            'Este nodo no sabe de quién son los datos: falta WCM_GATEWAY_USER',
          )
        if (token) touchApiToken(opts.db, token, opts.now())
        return {
          tokenId: token?.id ?? id.tokenHash,
          scopes,
          label: id.label ?? token?.name ?? 'gateway',
          ctx: {
            deps: { db: opts.db, bus: opts.bus },
            caller: {
              userId: owner.userId,
              ingress: token?.ingress ?? opts.ingress,
              via: 'mcp' as const,
            },
            orgId: owner.orgId,
          },
        }
      }
      const header = request.headers.get('authorization') ?? ''
      const secret = /^Bearer\s+(\S+)$/i.exec(header)?.[1]
      const token = secret
        ? findApiToken(opts.db, secret, opts.ingress, opts.now())
        : null
      if (!token) return null
      touchApiToken(opts.db, token, opts.now())
      return {
        tokenId: token.id,
        scopes: scopesFor(token.mode),
        label: token.name,
        ctx: {
          deps: { db: opts.db, bus: opts.bus },
          caller: {
            userId: token.userId,
            ingress: token.ingress,
            via: 'mcp' as const,
          },
          orgId: token.orgId,
        },
      }
    },
  })

  const run = ({ request }: { request: Request }) => handler(request)
  return new Elysia()
    .post('/codemode/search', run, { parse: 'none' })
    .post('/codemode/execute', run, { parse: 'none' })
    .all('/mcp', run, { parse: 'none' })
}
