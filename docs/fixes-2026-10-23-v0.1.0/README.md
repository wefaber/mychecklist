# Fixes 2026-10-23 · v0.1.0 (M0)

Hallazgos de la construcción del esqueleto.

## Servidor

- [x] `/ready` devuelve 503 hasta aplicar las migraciones (test en `server/api.test.ts`).
- [~] El sandbox de QuickJS no corta strings enormes a tiempo: se resuelve con un Worker en M5 (ADR 0002).
- [x] Puertos 4151–4154: estaban tomados por El Colectivo; MyChecklist usa 4161–4164 (ver deploy/README.md).

## Cliente

- [x] `queryFn` de `/ready` devolvía `undefined` y TanStack Query lo rechazaba; ahora devuelve `true`.

## Pendiente de Faku

- [x] Repo creado como `wefaber/mychecklist` (privado), PR #1 abierto.
- [ ] Confirmar GitHub App en lugar de OAuth App (ADR 0003).
- [ ] DNS de `checklist.wefaber.net` y vhost de Nginx.
