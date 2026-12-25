import { afterEach, describe, expect, test } from 'bun:test'

// The module reads `window`, which Bun does not define; each test sets the shape it needs.
const g = globalThis as unknown as { window?: Record<string, unknown> }
afterEach(() => {
  delete g.window
})

async function load() {
  return await import(`./server.ts?${Math.random()}`)
}

describe('apiUrl', () => {
  test('en la web usa el mismo origen', async () => {
    g.window = {}
    const { apiUrl } = await load()
    expect(apiUrl('/graphql')).toBe('/graphql')
  })

  test('en el desktop usa el servidor por defecto', async () => {
    g.window = { __TAURI_INTERNALS__: {} }
    const { apiUrl, defaultDesktopServer } = await load()
    // Bun 1.5 marca DEV en `bun test`; el default del desktop sigue a defaultDesktopServer().
    expect(apiUrl('/graphql')).toBe(`${defaultDesktopServer()}/graphql`)
  })
})

describe('defaultDesktopServer', () => {
  test('en desarrollo usa el mismo origen', async () => {
    const { defaultDesktopServer } = await load()
    expect(defaultDesktopServer(true)).toBe('')
  })

  test('en produccion usa el servidor publico', async () => {
    const { defaultDesktopServer, DEFAULT_SERVER } = await load()
    expect(defaultDesktopServer(false)).toBe(DEFAULT_SERVER)
  })
})
