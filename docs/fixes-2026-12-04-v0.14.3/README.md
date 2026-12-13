# Fixes 2026-12-04 · v0.14.3

## Code Mode ve la org: miembros e invitaciones (#37)

Conectando el gateway (`mcp.wefaber.net`) el hueco quedó a la vista: el registry exponía 20 operaciones de listas, items,
actividad y `org.get`, y ninguna de las que M7 agregó a la org. Un agente veía ids de usuario en `mentions` sin forma de
traducirlos a un login, y no podía saber quién administra la org para pedirle algo.

- [x] `checklist.members.list` (`checklist:read`): `userId`, `login`, `name`, `avatarUrl`, `role`, `source`, `joinedAt`.
      Llama a `listMembers`, que pasa por `openScope`: la membresía se revisa en cada llamada, así que un token de alguien
      que salió de la org deja de verla sin tocarlo.
- [x] `checklist.invitations.list` (`checklist:read`): `id`, `login`, `role`, `invitedBy`, `createdAt`, `expiresAt`.
      Llama a `listInvitations`, que ya responde `FORBIDDEN` a quien no es owner ni admin.
- [x] Esquemas con nombre `Member` e `Invitation` en `NAMED`; `bun run gen` regeneró `spec.json` y `client.d.ts`.
- [x] Tests: `server/codemode.members.test.ts` (miembros con rol y fuente; la membresía se revisa por llamada; las
      invitaciones vigentes de la org; cada token ve solo la suya) y la lista de operaciones de `escape.test.ts` y
      `protocol.test.ts`, que ahora las ejercita.
- [ ] Fuera de alcance, a propósito: las mutaciones (`inviteMember`, `setMemberRole`, `removeMember`, `leaveOrg`). El
      producto solo tiene scopes `checklist:read` y `checklist:write`, así que cualquier token de escritura podría echar
      al owner o invitar gente. Exponerlas pide primero un scope de administración (ADR 0007) y su propia decisión.
