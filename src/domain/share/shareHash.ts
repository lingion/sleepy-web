/**
 * 轻量 URL hash 解析器 — 保持与 fflate/parser 物理隔离, 避免把解压与解析代码拉进 App 首屏 chunk。
 */

/**
 * 从 window.location.hash 提取 #share=<token> (兼容 #/share=<token>)。
 * 是分享地址但 token 已损坏时返回残余内容, 由解码环节报错, 不静默落回首页。
 */
export function shareTokenFromHash(hash: string): string | null {
  const trimmed = hash.trim()
  const prefix = /^#\/?share=/i.exec(trimmed)
  if (!prefix) return null
  const match = /^([A-Za-z0-9_-]+={0,2})(?:&.*)?$/.exec(trimmed.slice(prefix[0].length))
  // 空 token 退回整段 hash, 保证结果非空且必然解码失败
  return match ? match[1] : trimmed.slice(prefix[0].length) || trimmed
}
