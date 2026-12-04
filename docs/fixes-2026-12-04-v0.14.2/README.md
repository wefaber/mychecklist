# Fixes 2026-12-04 · v0.14.2

## El rechazo de la identidad del gateway queda mudo en el log

Reporte de Faku mientras conectaba el gateway (`mcp.wefaber.net`) como MCP: las dos herramientas del gateway cargan
(`search` devuelve el spec con las operaciones `checklist.*`), pero todo `execute` falla con
`HOST_ERROR: checklist rejected the gateway`. El producto no dejaba rastro: `auth` devolvía `null` en las dos ramas y
el `401 UNAUTHENTICATED` salía sin una línea en journald, así que desde afuera no se distingue "falta la clave" de
"la clave no coincide" ni de "el reloj está corrido".

Diagnóstico (ADR 0013, `deploy/README.md`): el gateway no arranca sin `WCM_GATEWAY_SECRET` (`loadConfig` tira si tiene
menos de 32 caracteres) y firma con esa clave, así que la que rechaza es el producto — porque no tiene la variable o
tiene otra. Encaja con el pendiente de `docs/fixes-2026-11-09-v0.13.0`: la variable todavía no se cargó en
`~/deploy/env/mychecklist.env`. `@wefaber/codemode-mcp` es 0.4.0 en los dos lados, así que no hay desfasaje de firma.

- [x] Rutas: las dos ramas del gateway en `server/mcp/routes.ts` dejan una línea en `console.error` (journald) que
      nombra la causa — `WCM_GATEWAY_SECRET` sin configurar, o firma que no verifica (otra clave, más de 60 s de
      diferencia, o headers `x-wcm-*` incompletos) — sin filtrar la clave ni el token.
- [x] Tests: `server/mcp/gateway.test.ts` cubre las dos líneas (sin clave configurada; firma con otra clave).
- [ ] Ops (Faku o Ether en el VPS, no se hace desde el PR): cargar en `~/deploy/env/mychecklist.env` la misma
      `WCM_GATEWAY_SECRET` que usa el gateway (`openssl rand -hex 32` o la que ya está en
      `~/deploy/env/codemode-gateway.env`), reiniciar los slots y verificar un `execute` por el gateway contra
      `https://checklist.wefaber.net`.
