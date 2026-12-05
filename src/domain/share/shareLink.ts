import { deflateSync, inflateSync } from 'fflate'
import type { Course, Table } from '../../data/types'
import { parseSchedule, type ParseResult } from '../import/scheduleParser'
import { shareTokenFromHash } from './shareHash'
export { shareTokenFromHash } from './shareHash'

/**
 * Sleepy 临时网页分享链接编解码器 (Android SleepyShareLinkCodec.kt 1:1 对称实现)。
 *
 * 线缆协议 (v1):
 *   1. 明文: 原始 sleepy-v1 正文 (UTF-8, 无 marker, 无 chk, 不含私有教务来源元数据)
 *   2. 压缩: raw DEFLATE (RFC 1951, level 9)
 *   3. 加密: AES-128-GCM (12 字节随机 IV, 16 字节认证标签, AAD = "sleepy-share-v1")
 *      密钥 = SHA-256("sleepy-web-share-v1-key")[0..15]
 *   4. 封装: [version=0x01] || [12-byte IV] || [ciphertext || 16-byte GCM tag]
 *   5. 文本编码: Base64URL (无 padding)
 *   6. 链接形态: https://sleepy.is-my.app/preview/#share=<token>
 *      (使用 URL fragment 避免载荷发往任何服务器/代理日志并规避 HTTP 414 长度限制)
 */

export const SHARE_LINK_BASE_URL = 'https://sleepy.is-my.app/preview/'
export const SHARE_HASH_PREFIX = '#share='
export const SHARE_FORMAT_VERSION = 0x01

const IV_LENGTH = 12
const GCM_TAG_LENGTH = 16
const MIN_ENVELOPE_BYTES = 1 + IV_LENGTH + GCM_TAG_LENGTH
const MAX_COMPRESSED_BYTES = 65_536
const MAX_DECOMPRESSED_BYTES = 524_288

/** SHA-256("sleepy-web-share-v1-key")[0..15] */
const SHARE_KEY_BYTES = new Uint8Array([
  0x63, 0xb5, 0xd1, 0x60, 0x6a, 0x83, 0xe3, 0x01,
  0x0a, 0xff, 0x2c, 0x99, 0xcf, 0x70, 0x9b, 0xc4,
])

const SHARE_AAD_BYTES = new TextEncoder().encode('sleepy-share-v1')

let cachedCryptoKey: Promise<CryptoKey> | null = null

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error('当前页面非安全上下文（HTTPS），无法加解密分享链接。')
  }
  return subtle
}

function getShareKey(): Promise<CryptoKey> {
  if (!cachedCryptoKey) {
    cachedCryptoKey = getSubtleCrypto().importKey(
      'raw',
      SHARE_KEY_BYTES,
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt'],
    )
  }
  return cachedCryptoKey
}

/** Uint8Array -> Base64URL (无 padding) */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Base64URL (兼容有/无 padding) -> Uint8Array */
export function base64UrlToBytes(token: string): Uint8Array {
  const cleaned = token.trim()
  if (!cleaned || !/^[A-Za-z0-9_-]+={0,2}$/.test(cleaned)) {
    throw new Error('分享链接格式无效。')
  }
  const base64 = cleaned.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (base64.length % 4)) % 4
  const binary = atob(base64 + '='.repeat(padLen))
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

/** 从完整链接或纯 token 提取 share token */
export function extractShareToken(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const hashIdx = trimmed.indexOf('#')
  if (hashIdx >= 0) {
    return shareTokenFromHash(trimmed.slice(hashIdx))
  }
  return null
}

/** 将 sleepy-v1 原始正文压缩加密为 Base64URL token */
export async function encodeShareToken(
  sleepyV1Body: string,
  options?: { iv?: Uint8Array },
): Promise<string> {
  const trimmed = sleepyV1Body.trim()
  if (!trimmed.startsWith('#sleepy-v1')) {
    throw new Error('仅支持编码 sleepy-v1 格式课表。')
  }
  const utf8 = new TextEncoder().encode(trimmed)
  const compressed = deflateSync(utf8, { level: 9 })
  if (compressed.byteLength > MAX_COMPRESSED_BYTES) {
    throw new Error('课表数据过大，超出分享链接长度限制。')
  }
  const iv = options?.iv ? new Uint8Array(options.iv) : globalThis.crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  if (iv.byteLength !== IV_LENGTH) {
    throw new Error(`IV 长度必须为 ${IV_LENGTH} 字节。`)
  }
  const key = await getShareKey()
  const encryptedBuffer = await getSubtleCrypto().encrypt(
    { name: 'AES-GCM', iv, additionalData: SHARE_AAD_BYTES, tagLength: GCM_TAG_LENGTH * 8 },
    key,
    compressed,
  )
  const encrypted = new Uint8Array(encryptedBuffer)
  const envelope = new Uint8Array(1 + IV_LENGTH + encrypted.byteLength)
  envelope[0] = SHARE_FORMAT_VERSION
  envelope.set(iv, 1)
  envelope.set(encrypted, 1 + IV_LENGTH)
  return bytesToBase64Url(envelope)
}

/** 将 sleepy-v1 原始正文编码为完整网页预览分享链接 */
export async function encodeShareLink(
  sleepyV1Body: string,
  options?: { baseUrl?: string; iv?: Uint8Array },
): Promise<string> {
  const token = await encodeShareToken(sleepyV1Body, { iv: options?.iv })
  const base = options?.baseUrl ?? SHARE_LINK_BASE_URL
  return `${base}${SHARE_HASH_PREFIX}${token}`
}

/** 解密并解压 Base64URL token 为原始 sleepy-v1 正文 */
export async function decodeShareToken(token: string): Promise<string> {
  const envelope = base64UrlToBytes(token)
  if (envelope.byteLength < MIN_ENVELOPE_BYTES) {
    throw new Error('分享链接不完整或已截断。')
  }
  const version = envelope[0]
  if (version !== SHARE_FORMAT_VERSION) {
    throw new Error(`不支持的分享链接版本 (v${version})，请更新 Sleepy。`)
  }
  const iv = new Uint8Array(envelope.subarray(1, 1 + IV_LENGTH))
  const ciphertext = new Uint8Array(envelope.subarray(1 + IV_LENGTH))
  if (ciphertext.byteLength - GCM_TAG_LENGTH > MAX_COMPRESSED_BYTES) {
    throw new Error('分享链接数据超出允许大小。')
  }
  const key = await getShareKey()
  let compressedBuffer: ArrayBuffer
  try {
    compressedBuffer = await getSubtleCrypto().decrypt(
      { name: 'AES-GCM', iv, additionalData: SHARE_AAD_BYTES, tagLength: GCM_TAG_LENGTH * 8 },
      key,
      ciphertext,
    )
  } catch {
    throw new Error('分享链接已损坏或校验失败。')
  }
  let decompressed: Uint8Array
  try {
    decompressed = inflateSync(new Uint8Array(compressedBuffer))
  } catch {
    throw new Error('分享链接解压失败。')
  }
  if (decompressed.byteLength > MAX_DECOMPRESSED_BYTES) {
    throw new Error('分享课表内容超出安全大小限制。')
  }
  const body = new TextDecoder('utf-8', { fatal: true }).decode(decompressed)
  if (!body.trimStart().startsWith('#sleepy-v1')) {
    throw new Error('分享内容不是有效的 Sleepy 课表。')
  }
  return body
}

export interface SharedSchedulePreview {
  token: string
  table: Table
  courses: Course[]
  parseResult: ParseResult
}

/** Sentinel ID (< 0) 防止临时预览与本地 IndexedDB 表 ID 或调休缓存碰撞 */
export const SHARED_PREVIEW_TABLE_ID = -1

/** 解码分享 token 并构建纯内存的临时预览课表对象 (零数据库写入) */
export async function decodeSharedSchedule(token: string): Promise<SharedSchedulePreview> {
  const body = await decodeShareToken(token)
  const parsed = parseSchedule(body, SHARED_PREVIEW_TABLE_ID)
  if (!parsed.ok) {
    throw parsed.error
  }
  const result = parsed.value
  const table: Table = {
    id: SHARED_PREVIEW_TABLE_ID,
    name: result.tableName || '临时分享课表',
    timeJson: result.timeJson,
    smartConfigJson: '',
    isDefault: 1,
    startDate: result.startDate,
    nodeCount: result.nodesPerDay,
    maxWeek: result.maxWeek,
    createdAt: Date.now(),
    periodTableId: null,
  }
  const courses: Course[] = result.courses.map((course, index) => ({
    id: index + 1,
    groupId: course.groupId,
    tableId: SHARED_PREVIEW_TABLE_ID,
    fixedDate: course.fixedDate ?? null,
    courseName: course.courseName,
    teacher: course.teacher,
    room: course.room,
    note: course.note,
    alias: course.alias,
    day: course.day,
    startNode: course.startNode,
    step: course.step,
    startWeek: course.startWeek,
    endWeek: course.endWeek,
    type: course.type as Course['type'],
    selectedWeeks: course.selectedWeeks ?? '',
    color: course.color,
    colorMode: 0,
    ownTime: course.ownTime,
    isIrregularNode: false,
    isIrregularTime: course.ownTime,
    startTime: course.startTime,
    endTime: course.endTime,
    credit: 0,
    level: 0,
  }))
  return { token, table, courses, parseResult: result }
}
