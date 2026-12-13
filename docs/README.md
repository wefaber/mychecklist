# Docs

| Documento                                                                                      | Para qué                                                |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [vision.md](vision.md)                                                                         | Qué es MyChecklist y para quién                         |
| [roadmap.md](roadmap.md)                                                                       | Etapas M0–M9, qué se verifica en cada una               |
| [adr/0001-ingress-por-socket.md](adr/0001-ingress-por-socket.md)                               | Público vs. tailnet sin confiar en headers              |
| [adr/0002-code-mode.md](adr/0002-code-mode.md)                                                 | Interfaz de agentes: `search` + `execute` sobre QuickJS |
| [adr/0003-github-app.md](adr/0003-github-app.md)                                               | Login y tokens de GitHub                                |
| [adr/0004-orden-fraccional-y-borrado-logico.md](adr/0004-orden-fraccional-y-borrado-logico.md) | Orden de listas e items y deshacer                      |
| [adr/0005-markdown-referencias-y-adjuntos.md](adr/0005-markdown-referencias-y-adjuntos.md)     | Markdown, `[[id]]`, backlinks y adjuntos por contenido  |
| [adr/0006-links-a-github.md](adr/0006-links-a-github.md)                                       | Links a GitHub: caché y tokens                          |
| [adr/0007-api-tokens-y-limites-de-code-mode.md](adr/0007-api-tokens-y-limites-de-code-mode.md) | Tokens de API, alcance por org y límites de Code Mode   |
| [adr/0008-exportar-e-importar.md](adr/0008-exportar-e-importar.md)                             | Formato del export, ids al importar y adjuntos          |
| [adr/0009-organizaciones-de-equipo.md](adr/0009-organizaciones-de-equipo.md)                   | Orgs de equipo: invitaciones por login y roles          |
| [adr/0011-orgs-vinculadas-a-github.md](adr/0011-orgs-vinculadas-a-github.md)                   | Orgs de equipo vinculadas a una org de GitHub           |
| [adr/0013-detras-del-gateway-de-code-mode.md](adr/0013-detras-del-gateway-de-code-mode.md)     | Code Mode detrás del gateway: identidad firmada, scopes |
| [adr/0012-identificador-corto-de-items.md](adr/0012-identificador-corto-de-items.md)           | Identificador corto `<ORG>-<LISTA>-<NUM>` de un item    |
| [fixes-2026-10-23-v0.1.0/](fixes-2026-10-23-v0.1.0/README.md)                                  | Hallazgos de M0                                         |
| [fixes-2026-10-23-v0.2.0/](fixes-2026-10-23-v0.2.0/README.md)                                  | Hallazgos y pendientes de M1                            |
| [fixes-2026-10-23-v0.3.0/](fixes-2026-10-23-v0.3.0/README.md)                                  | Hallazgos y pendientes de M2                            |
| [fixes-2026-10-23-v0.4.0/](fixes-2026-10-23-v0.4.0/README.md)                                  | Hallazgos y pendientes de M3                            |
| [fixes-2026-10-23-v0.5.0/](fixes-2026-10-23-v0.5.0/README.md)                                  | Hallazgos y pendientes de M6                            |
| [fixes-2026-10-23-v0.6.0/](fixes-2026-10-23-v0.6.0/README.md)                                  | Hallazgos y pendientes de M5                            |
| [fixes-2026-10-23-v0.7.0/](fixes-2026-10-23-v0.7.0/README.md)                                  | Hallazgos y pendientes de M4                            |
| [fixes-2026-10-24-v0.8.0/](fixes-2026-10-24-v0.8.0/README.md)                                  | Hallazgos y pendientes de M7                            |
| [fixes-2026-11-09-v0.9.6/](fixes-2026-11-09-v0.9.6/README.md)                                  | Header en un menú y sin scroll horizontal en mobile     |
| [fixes-2026-11-09-v0.9.7/](fixes-2026-11-09-v0.9.7/README.md)                                  | Blancos táctiles de 44 px en modales y detalle          |
| [fixes-2026-11-09-v0.10.0/](fixes-2026-11-09-v0.10.0/README.md)                                | Resolución al completar un item                         |
| [fixes-2026-11-09-v0.13.0/](fixes-2026-11-09-v0.13.0/README.md)                                | MyChecklist detrás del gateway de Code Mode             |
| [fixes-2026-11-09-v0.12.0/](fixes-2026-11-09-v0.12.0/README.md)                                | Identificador corto y link de un item                   |
| [fixes-2026-11-09-v0.14.0/](fixes-2026-11-09-v0.14.0/README.md)                                | Completar exige las casillas marcadas                   |
| [fixes-2026-12-09-v0.15.0/](fixes-2026-12-09-v0.15.0/README.md)                                | Gateway: 401 discriminado, alta de operador             |
| `fixes-<fecha>-v<versión>/`                                                                    | Correcciones y mejoras en lote, con checkbox por ítem   |

Los ADR aceptados no se editan: se reemplazan con uno nuevo que los marca como superados.
