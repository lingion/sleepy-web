import { describe, expect, it } from 'vitest'
import {
  SHARE_LINK_BASE_URL,
  decodeShareToken,
  decodeSharedSchedule,
  encodeShareLink,
  encodeShareToken,
  extractShareToken,
  shareTokenFromHash,
} from './shareLink'
import { exportSleepyV1RawBody } from '../import/sleepyNativeExporter'
import { inWeek } from '../../data/types'

const GOLDEN_BODY = [
  '#sleepy-v1',
  'T2026春季课表|2026-02-23|18|12|n=2',
  'Nd',
  'C高等数学|1|1-2|1-16|0|张教授|主楼201|#FF6750A4',
  'C计算机网络|3|3-4|1-16:2|0|李老师|实验楼B305|#FF00897B',
].join('\n')

const GOLDEN_IV = new Uint8Array([
  0x00, 0x01, 0x02, 0x03, 0x04, 0x05,
  0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b,
])

describe('损坏的分享地址', () => {
  it.each(['#share=abc%E3%80%82', '#/share=abc。', '#share=', '#share=ab cd'])('%s 仍识别为分享地址并解码报错', async hash => {
    const token = shareTokenFromHash(hash)
    expect(token).toBeTruthy()
    await expect(decodeShareToken(token!)).rejects.toThrow('分享链接格式无效')
  })
})

describe('shareLink codec (sleepy-share-v1)', () => {
  it('round-trips a Sleepy v1 schedule through compress + AES-128-GCM + Base64URL', async () => {
    const link = await encodeShareLink(GOLDEN_BODY)
    expect(link.startsWith(`${SHARE_LINK_BASE_URL}#share=`)).toBe(true)

    const token = extractShareToken(link)
    expect(token).toBeTruthy()
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/)
    // Encrypted payload must not leak plaintext course names or rooms
    expect(token).not.toContain('高等数学')
    expect(token).not.toContain('sleepy-v1')

    const decoded = await decodeShareToken(token!)
    expect(decoded).toBe(GOLDEN_BODY)
  })

  it('produces fresh ciphertext for identical input due to random 12-byte IV', async () => {
    const t1 = await encodeShareToken(GOLDEN_BODY)
    const t2 = await encodeShareToken(GOLDEN_BODY)
    expect(t1).not.toBe(t2)
    expect(await decodeShareToken(t1)).toBe(GOLDEN_BODY)
    expect(await decodeShareToken(t2)).toBe(GOLDEN_BODY)
  })

  it('decodes into an in-memory SharedSchedulePreview with negative sentinel table ID', async () => {
    const body = exportSleepyV1RawBody(
      '计算机科学2026春',
      '2026-02-23',
      18,
      12,
      '',
      [
        {
          groupId: 'g1',
          courseName: '操作系统',
          alias: 'OS',
          teacher: '王老师',
          room: '计科楼101',
          note: '带实验报告',
          day: 2,
          startNode: 1,
          step: 2,
          startWeek: 1,
          endWeek: 16,
          type: 0,
          color: '#FF6750A4',
          ownTime: false,
          startTime: '',
          endTime: '',
        },
      ],
    )
    const token = await encodeShareToken(body)
    const preview = await decodeSharedSchedule(token)
    expect(preview.table.id).toBe(-1)
    expect(preview.table.name).toBe('计算机科学2026春')
    expect(preview.table.startDate).toBe('2026-02-23')
    expect(preview.courses).toHaveLength(1)
    expect(preview.courses[0].courseName).toBe('操作系统')
    expect(preview.courses[0].room).toBe('计科楼101')
    expect(preview.courses[0].tableId).toBe(-1)
  })

  it('extracts tokens from both #share= and #/share= hashes', () => {
    expect(shareTokenFromHash('#share=abc_123-XYZ')).toBe('abc_123-XYZ')
    expect(shareTokenFromHash('#/share=abc_123-XYZ')).toBe('abc_123-XYZ')
    expect(shareTokenFromHash('#/课表')).toBeNull()
    expect(shareTokenFromHash('')).toBeNull()
    expect(extractShareToken('https://sleepy.is-my.app/preview/#share=abc_123')).toBe('abc_123')
    expect(extractShareToken('https://sleepy.is-my.app/preview#share=abc_123')).toBe('abc_123')
  })

  it('rejects tampered, truncated, or wrong-version tokens cleanly', async () => {
    const token = await encodeShareToken(GOLDEN_BODY, { iv: GOLDEN_IV })
    // Tamper last char
    const last = token[token.length - 1]
    const tampered = token.slice(0, -1) + (last === 'A' ? 'B' : 'A')
    await expect(decodeShareToken(tampered)).rejects.toThrow()
    await expect(decodeShareToken('short')).rejects.toThrow()
    await expect(decodeShareToken('!!!invalid!!!')).rejects.toThrow()
  })

  it('produces deterministic token for golden IV (cross-platform parity with Android)', async () => {
    const androidGoldenToken =
      'AQABAgMEBQYHCAkKCyRY5DKQZuC1ZKNArdNtQZdNutgZIRM_vr5wy-UuxXk0bjGHbdYpAW9FoH6vwq9iucBGjSJFpIGckbMxaDiaEJZF35tuEMna0M08bwqyVEmyEEviRcpGrKq_33XmfXjz-5zdArGyZEGEZF5ATw03WWIZ21t3w5hMmV0mirEW5KSbU9la5K8FS0UVYJoo2FMsxISIiL7AnzI1qcxXfxbt_pFqj1R98n5NJ4ZQkZttSQjXrKv5uq_W_6PzIa9kQSE'
    const token = await encodeShareToken(GOLDEN_BODY, { iv: GOLDEN_IV })
    expect(token).toBe(androidGoldenToken)
    const decoded = await decodeShareToken(androidGoldenToken)
    expect(decoded).toBe(GOLDEN_BODY)
    // Length check: raw DEFLATE + 1-byte ver + 12-byte IV + 16-byte GCM tag should be compact
    expect(token.length).toBeLessThan(300)
  })

  it('preserves explicit selectedWeeks (e.g. 1-16 excluding weeks 2 and 7) across share link roundtrip', async () => {
    const body = exportSleepyV1RawBody(
      '计算机科学2026春',
      '2026-02-23',
      16,
      12,
      '[{"node":1,"startTime":"08:00","endTime":"08:45"}]',
      [
        {
          groupId: 'g1',
          courseName: '操作系统',
          alias: '',
          teacher: '王老师',
          room: '计科楼101',
          note: '',
          day: 1,
          startNode: 1,
          step: 2,
          startWeek: 1,
          endWeek: 16,
          type: 3,
          selectedWeeks: '1,3,4,5,6,8,9,10,11,12,13,14,15,16',
          color: '#FF6750A4',
          ownTime: false,
          startTime: '',
          endTime: '',
        },
      ],
    )
    expect(body).toContain('|1,3-6,8-16定|')
    const token = await encodeShareToken(body)
    const preview = await decodeSharedSchedule(token)
    expect(preview.courses).toHaveLength(1)
    const c = preview.courses[0]
    expect(c.type).toBe(3)
    expect(c.selectedWeeks).toBe('1,3,4,5,6,8,9,10,11,12,13,14,15,16')
    expect(inWeek(c, 1)).toBe(true)
    expect(inWeek(c, 2)).toBe(false)
    expect(inWeek(c, 3)).toBe(true)
    expect(inWeek(c, 7)).toBe(false)
    expect(inWeek(c, 8)).toBe(true)
    expect(inWeek(c, 16)).toBe(true)
  })
})
