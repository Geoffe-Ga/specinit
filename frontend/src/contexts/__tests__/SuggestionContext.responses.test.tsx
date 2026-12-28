import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import type { Mock } from 'vitest'

import { SuggestionProvider, useSuggestionContext } from '../SuggestionContext'

global.fetch = vi.fn() as Mock

const FIELD_NAME = 'test_field'
const MAX_CACHED_FIELDS = 20

function renderEnabledContext() {
  const { result } = renderHook(() => useSuggestionContext(), {
    wrapper: SuggestionProvider,
  })

  act(() => {
    result.current.setSuggestionsEnabled(true)
  })

  const getSuggestions = async (field: string): Promise<string[]> => {
    let suggestions: string[] = []
    await act(async () => {
      suggestions = await result.current.getSuggestions(field)
    })
    return suggestions
  }

  return { result, getSuggestions }
}

describe('SuggestionContext - Error Responses', () => {
  let consoleSpy: Mock

  beforeEach(() => {
    (global.fetch as Mock).mockReset()
    consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {}) as Mock
  })

  afterEach(() => {
    consoleSpy.mockRestore()
  })

  it.each([
    { body: { detail: 'Server error' }, expected: 'Server error' },
    { body: {}, expected: 'Failed to fetch suggestions' },
  ])('should report "$expected" when the API answers with an error', async ({ body, expected }) => {
    (global.fetch as Mock).mockResolvedValueOnce({ ok: false, json: async () => body })
    const { result, getSuggestions } = renderEnabledContext()

    expect(await getSuggestions(FIELD_NAME)).toEqual([])

    expect(consoleSpy).toHaveBeenCalledWith(
      'Error fetching suggestions:',
      expect.objectContaining({ message: expected })
    )
    expect(result.current.isLoading).toBe(false)
  })
})

describe('SuggestionContext - Partial Responses', () => {
  it('should treat missing suggestions and cost as empty and free', async () => {
    (global.fetch as Mock).mockReset().mockResolvedValueOnce({ ok: true, json: async () => ({}) })
    const { result, getSuggestions } = renderEnabledContext()

    expect(await getSuggestions(FIELD_NAME)).toEqual([])

    expect(result.current.totalCost).toBe(0)
  })
})

describe('SuggestionContext - Cache Size Limit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    ;(global.fetch as Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ suggestions: ['Cached'], cost: 0.01 }),
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('should drop the oldest entry once the cache is full', async () => {
    const { getSuggestions } = renderEnabledContext()
    const requestCount = MAX_CACHED_FIELDS + 1

    for (let i = 0; i < requestCount; i++) {
      await getSuggestions(`field_${i}`)
      vi.advanceTimersByTime(1)
    }
    expect(global.fetch).toHaveBeenCalledTimes(requestCount)

    await getSuggestions(`field_${MAX_CACHED_FIELDS}`)
    await getSuggestions('field_1')
    expect(global.fetch).toHaveBeenCalledTimes(requestCount)

    await getSuggestions('field_0')
    expect(global.fetch).toHaveBeenCalledTimes(requestCount + 1)
  })
})
