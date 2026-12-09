# Fixes 2026-12-09 · v0.15.0

## Gateway: el 401 nombra su causa, hay alta de operador y la puerta se ve en la UI (#32)

Del lado del gateway, un token con la puerta equivocada (creado desde una sesión de la tailnet, consumido por la URL
pública) moría en un 401 mudo, igual que uno revocado. Y no había forma de emitir un token `public` sin bajar el
servidor: `createApiToken` ata el token a la puerta de la sesión. Esto no relaja ni el ADR 0001 (puerta por socket) ni
el ADR 0013 (identidad firmada del gateway): el chequeo de puerta sigue igual, ahora se puede diagnosticar y operar.

- [x] Log discriminado: `findApiTokenByHashAnyState` (`server/db/tokens.ts`) trae la fila en cualquier estado y, en la
      rama de token conocido pero inutilizable de `server/mcp/routes.ts`, el `console.error` nombra la causa —
      `revoked`, `expired` o `ingress mismatch (stored=… arrival=…)` — con solo el prefijo del hash (8 caracteres).
      La respuesta sigue siendo 401 y un hash desconocido sigue cayendo en la cuenta de `WCM_GATEWAY_USER`.
- [x] Alta de operador: `scripts/create-agent-token.ts` llama a `insertApiToken` con la puerta explícita
      (`--ingress public|tailnet`, `public` por defecto), el usuario por id o login, la org personal o `--org` con
      membresía, `--mode` y `--days` (`0` = sin vencimiento). Imprime el secreto una sola vez por stdout (nada más va a
      stdout) para encadenarlo a `token provision --ingress public` del gateway; con `--env-out` lo deja además en un
      archivo 600. Sin cambios en GraphQL: la mutación sigue atando el token a la puerta de la sesión.
- [x] `ingress` expuesto: `TokenView`, el tipo GraphQL `ApiToken` y la UI de tokens (`web/features/tokens/`) muestran
      la puerta de emisión (`public`/`tailnet`) de cada token. Solo lectura.
- [x] Tests: `server/mcp/gateway.test.ts` cubre el 401 con log de `ingress mismatch` (token de tailnet por el listener
      público, sin filtrar hash ni secreto), el de revocado/vencido, y un token del script (200 por el gateway y por el
      listener público, 401 por el de la tailnet); `scripts/create-agent-token.test.ts` cubre el parseo de flags, la
      emisión y el archivo 600.
