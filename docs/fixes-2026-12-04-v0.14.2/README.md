# Fixes 2026-12-04 · v0.14.2

## El rechazo de la identidad del gateway queda mudo en el log

Reporte de Faku mientras conectaba el gateway (`mcp.wefaber.net`) como MCP: el catálogo carga (`search` devuelve las
operaciones `checklist.*`) y todo `execute` falla con `HOST_ERROR: checklist rejected the gateway`. El producto devolvía
`null` en las tres ramas de la autenticación sin una línea en journald, así que desde afuera no se distingue "falta la
clave" de "la clave no coincide" ni de "el token no está registrado acá".

- [x] Rutas: las dos ramas de identidad del gateway en `server/mcp/routes.ts` dejan una línea en `console.error`
      (journald) que nombra la causa — `WCM_GATEWAY_SECRET` sin configurar, o firma que no verifica (otra clave, más de
      60 s de desfase o headers `x-wcm-*` incompletos) — sin filtrar la clave ni el token.
- [x] Tests: `server/mcp/gateway.test.ts` cubre las dos líneas.

## Diagnóstico (sin cambios de código): el 401 era el token, no la firma

En el host, con las dos variables a la vista: `WCM_GATEWAY_SECRET` está cargada en `~/deploy/env/codemode-gateway.env`
y en `~/deploy/env/mychecklist.env`, y los dos valores son iguales (44 caracteres). El `identity.ts` que tiene
instalado el producto es idéntico al del repo de codemode (los dos 0.4.0), así que tampoco había desfasaje de firma.

La causa real: los tokens del gateway y los del producto eran conjuntos disjuntos. El gateway tenía un token vigente
`Capy (MCP mychecklist)` (`e4fd46ff`) que el producto no conocía en `api_tokens`, y el producto tenía tokens (`Claude
ONE`, `Astra Dev`) que el gateway no tenía importados. Con `x-wcm-via: gateway` el producto resuelve
`api_tokens.token_sha256` por el hash que firma el gateway (ADR 0013), no encuentra la fila y responde `401`: el mismo
`HOST_ERROR` que una firma mala.

- [x] Ops en el VPS (`hermes`, 2026-12-04): token `Capy (gateway)` creado con el servicio del propio producto
      (`createApiToken`, `write`, `public`, sin vencimiento, id `01M8ZKJ2HX6DZSTRTZKMWQ9FV1`); importado en el gateway
      con `token import --label "Capy (MCP mychecklist)" --scopes checklist:read,checklist:write` (hash `9928628f`).
- [x] Verificado de punta a punta: `POST https://mcp.wefaber.net/codemode/execute` con ese token ejecuta
      `codemode.checklist.lists.list({})` y devuelve las dos listas; `codemode_runs` guarda la corrida ligada al token
      nuevo y a la etiqueta del gateway.
- [x] Revocados en el gateway los dos tokens huérfanos que ningún producto podía resolver (`5cdd6b10` admin y
      `e4fd46ff`, el que estaba pegado en Capy).
- [ ] Faku: pegar en la credencial de WeFaber MCP en Capy el token nuevo — está en
      `~/deploy/state/mychecklist/capy-gateway-token.txt` (600) en el VPS — y borrar ese archivo después.
