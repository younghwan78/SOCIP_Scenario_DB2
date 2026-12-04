// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { ErrorState } from './StatusViews'
import { explainError } from '../lib/errorText'
import { useAsync } from '../lib/route'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('explains an ApiError by status (D-7 · D-8 UI only) and keeps the server text', () => {
  expect(explainError('403 Forbidden — /predictions/p1/notes · role writer required')).toMatchObject({ title: '권한 없음', retryable: false, parts: { status: 403 } })
  expect(explainError('503 Service Unavailable — /arch/explore').retryable).toBe(true)
  expect(explainError('Failed to fetch').title).toBe('API에 연결할 수 없습니다')
  expect(explainError('something odd')).toMatchObject({ title: '불러오지 못했습니다', retryable: true })
})

it('retry runs the read again with the same deps', async () => {
  let calls = 0
  function Demo() {
    const q = useAsync(async () => { calls++; if (calls === 1) throw new Error('500 Internal Server Error — /x'); return 'ok' }, ['same'])
    return <>{q.error && <ErrorState error={q.error} retry={q.retry} />}{q.data && <output>{q.data}</output>}</>
  }
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => { root.render(<Demo />) })
  expect(host.querySelector('[role=alert] b')?.textContent).toBe('서버 오류')
  expect(host.querySelector('details')?.textContent).toContain('/x')
  await act(async () => { host.querySelector<HTMLButtonElement>('.err-actions button')!.click() })
  expect(calls).toBe(2)
  expect(host.querySelector('output')?.textContent).toBe('ok')
  act(() => root.unmount()); host.remove()
})
