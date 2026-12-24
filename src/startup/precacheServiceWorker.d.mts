import type { Plugin } from 'vite'

export function precacheList(bundle: Record<string, { type: string; fileName: string; modules?: Record<string, unknown> }>): string[]
export function injectServiceWorker(source: string, buildId: string, files: string[]): string
export function precacheServiceWorker(): Plugin
