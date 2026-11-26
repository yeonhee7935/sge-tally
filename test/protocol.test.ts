import { describe, expect, it } from 'vitest'
import { NAME_MAX, cleanName, parseReceiverMessage } from '../src/shared/protocol'

describe('cleanName', () => {
  it('앞뒤 공백을 없애고 연속 공백·줄바꿈은 한 칸으로 줄인다', () => {
    expect(cleanName('  김  철수\n ')).toBe('김 철수')
  })

  it('제어 문자를 지운다', () => {
    expect(cleanName('김\u0000철\u0007수')).toBe('김철수')
  })

  it(`${NAME_MAX}자로 자른다`, () => {
    expect(cleanName('가'.repeat(30))).toHaveLength(NAME_MAX)
  })

  it('문자열이 아니면 빈 문자열', () => {
    expect(cleanName(123)).toBe('')
    expect(cleanName(null)).toBe('')
  })
})

describe('parseReceiverMessage', () => {
  it('모르는 메시지나 형식이 아니면 null', () => {
    expect(parseReceiverMessage(null)).toBeNull()
    expect(parseReceiverMessage('hello')).toBeNull()
    expect(parseReceiverMessage({ type: 'nope' })).toBeNull()
  })

  it('hello는 id가 있어야 하고 너무 길면 거절한다', () => {
    expect(parseReceiverMessage({ type: 'hello', id: 'abc', camera: 2 })).toEqual({
      type: 'hello',
      id: 'abc',
      camera: 2,
    })
    expect(parseReceiverMessage({ type: 'hello', id: '' })).toBeNull()
    expect(parseReceiverMessage({ type: 'hello', id: 'x'.repeat(65) })).toBeNull()
  })

  it('카메라 번호가 정수가 아니면 null로 바꾼다', () => {
    expect(parseReceiverMessage({ type: 'camera', camera: '2' })).toEqual({ type: 'camera', camera: null })
    expect(parseReceiverMessage({ type: 'camera', camera: 1.5 })).toEqual({ type: 'camera', camera: null })
  })

  it('join은 이름을 정리하고, 정리 후 비어 있으면 null', () => {
    expect(parseReceiverMessage({ type: 'join', name: ' 이영희 ' })).toEqual({
      type: 'join',
      name: '이영희',
      camera: null,
    })
    expect(parseReceiverMessage({ type: 'join', name: '   ' })).toBeNull()
  })

  it('ping의 rtt는 숫자일 때만 받는다', () => {
    expect(parseReceiverMessage({ type: 'ping', t: 5, rtt: 'fast' })).toEqual({ type: 'ping', t: 5, rtt: null })
    expect(parseReceiverMessage({ type: 'ping', t: 5, rtt: 42 })).toEqual({ type: 'ping', t: 5, rtt: 42 })
  })
})
