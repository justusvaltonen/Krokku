import { describe, expect, it } from 'vitest'
import {
  SW_CACHE_PREFIX,
  SW_FILE,
  precacheEntries,
  serviceWorkerSource,
  swCacheName,
} from '../src/pwa/swPlan'

describe('offline service worker plan', () => {
  it('lists built files as sorted relative cache entries without the worker or maps', () => {
    const entries = precacheEntries([
      'assets\\main-abc.js',
      './index.html',
      'manifest.webmanifest',
      'sw.js',
      'assets/main-abc.js.map',
      'assets/main-abc.js',
      '/icons/icon-192.png',
      '',
    ])
    expect(entries).toEqual([
      './assets/main-abc.js',
      './icons/icon-192.png',
      './index.html',
      './manifest.webmanifest',
    ])
  })

  it('uses a versioned cache name under one prefix', () => {
    expect(SW_CACHE_PREFIX).toBe('wembly-shell-')
    expect(swCacheName('abc123')).toBe('wembly-shell-abc123')
    expect(swCacheName('def456')).not.toBe(swCacheName('abc123'))
  })

  it('embeds the cache name, the precache list and the install, activate and fetch handlers', () => {
    const source = serviceWorkerSource(['./index.html', './manifest.webmanifest'], 'v1')
    expect(source).toContain('const CACHE_NAME = "wembly-shell-v1"')
    expect(source).toContain('"./index.html"')
    expect(source).toContain('"./manifest.webmanifest"')
    expect(source).toContain("addEventListener('install'")
    expect(source).toContain('cache.addAll(PRECACHE)')
    expect(source).toContain('self.skipWaiting()')
    expect(source).toContain("addEventListener('activate'")
    expect(source).toContain('self.clients.claim()')
    expect(source).toContain("addEventListener('fetch'")
    // Only GET requests are handled; the old version's cache is removed.
    expect(source).toContain("request.method !== 'GET'")
    expect(source).toContain('key !== CACHE_NAME')
    expect(SW_FILE).toBe('sw.js')
    // The generated source must be valid JavaScript.
    expect(() => new Function(source)).not.toThrow()
  })

  it('keeps the worker script out of its own cache list even with a build version', () => {
    expect(precacheEntries(['sw.js', 'index.html'])).toEqual(['./index.html'])
    expect(serviceWorkerSource(['./index.html'], 'v2')).not.toContain('addAll(["sw.js"')
  })
})
