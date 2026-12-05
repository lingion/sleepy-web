/**
 * 轻量 URL hash 解析器 — 保持与 fflate/parser 物理隔离, 避免把解压与解析代码拉进 App 首屏 chunk。
 */

/** 从 window.location.hash 提取 #share=<token> (兼容 #/share=<token>) */
export function shareTokenFromHash(hash: string): string | null {
  if (!hash) return null
  const match = /^#\/?share=([A-Za-z0-9_-]+={0,2})(?:&.*)?$/i.exec(hash.trim())
  return match ? match[1] : null
}
