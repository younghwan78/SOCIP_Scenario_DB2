// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { CpuRunError, useProfileFps } from './CpuRunError'

const { variant } = vi.hoisted(() => ({ variant: vi.fn() }))
vi.mock('../lib/api', () => ({ api: { variant } }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => { variant.mockReset() })

function render(node: React.ReactElement) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  return { host, done: () => { act(() => root.unmount()); host.remove() } }
}

const FPS = '422 Unprocessable Entity — /cpu/rebalance · timing coupling: timing coupling: CPU fps does not match the scenario variant'

it('turns the fps refusal into a fix: both values, two ways out, the server text under 자세히', () => {
  const match = vi.fn(), off = vi.fn()
  const { host, done } = render(<CpuRunError error={FPS} fps={30} variantFps={60} onMatchFps={match} onNoTiming={off} />)
  const box = host.querySelector('[role=alert]')!
  expect(box.querySelector('b')!.textContent).toBe('fps가 CPU profile의 variant와 다릅니다')
  expect(box.querySelector('p')!.textContent).toMatch(/fps 입력은 30인데, 선택한 profile의 variant는 60 fps로/)
  const [fix, plain] = [...box.querySelectorAll('button')]
  expect([fix.textContent, plain.textContent]).toEqual(['fps를 variant 값(60)으로 맞추기', 'Timing 연동 없이 계산 (CPU 주기만)'])
  act(() => fix.click())
  act(() => plain.click())
  expect([match.mock.calls.length, off.mock.calls.length]).toEqual([1, 1])
  expect(box.querySelector('details')!.open).toBe(false)
  expect(box.querySelector('details .mono')!.textContent).toBe('서버 응답 422 · /cpu/rebalance · timing coupling: CPU fps does not match the scenario variant')
  done()
})

it('offers only the timing-free run when the variant fps is unknown, and shows any other error as before', () => {
  const a = render(<CpuRunError error={FPS} fps={30} variantFps={null} onMatchFps={() => {}} onNoTiming={() => {}} />)
  expect([...a.host.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Timing 연동 없이 계산 (CPU 주기만)'])
  expect(a.host.querySelector('p')!.textContent).toContain('다른 fps')
  a.done()
  const b = render(<CpuRunError error="500 Internal Server Error — /cpu/sweep" fps={30} variantFps={30} onMatchFps={() => {}} onNoTiming={() => {}} />)
  expect(b.host.innerHTML).toBe('<div class="err">500 Internal Server Error — /cpu/sweep</div>')
  b.done()
})

type Profile = Parameters<typeof useProfileFps>[0]
function Probe({ profile, apply }: { profile: Profile; apply: (fps: number) => void }) {
  const s = useProfileFps(profile, apply)
  return <i data-ready={s.ready} data-fps={String(s.fps)} />
}
const state = (host: HTMLElement) => { const i = host.querySelector('i')!; return [i.getAttribute('data-ready'), i.getAttribute('data-fps')] }
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

it('starts the CPU page at the profile variant fps, the value the timing coupling compares with', async () => {
  variant.mockResolvedValue({ design_conditions: { fps: 60 } })
  const apply = vi.fn()
  const { host, done } = render(<Probe profile={{ id: 'p-uhd60', scenario_ref: 'uc-cam', variant_ref: 'uhd60' }} apply={apply} />)
  expect(state(host)).toEqual(['', 'null']) // not settled yet: the first run waits
  await settle()
  expect(variant).toHaveBeenCalledWith('uc-cam', 'uhd60')
  expect(apply).toHaveBeenCalledWith(60)
  expect(state(host)).toEqual(['p-uhd60', '60'])
  done()
})

it('falls back to the engine default 30, and leaves the input alone without a variant or after a failed lookup', async () => {
  const apply = vi.fn()
  variant.mockResolvedValueOnce({ design_conditions: {} })
  let r = render(<Probe profile={{ id: 'a', scenario_ref: 's', variant_ref: 'v' }} apply={apply} />)
  await settle()
  expect([state(r.host), apply.mock.calls]).toEqual([['a', '30'], [[30]]])
  r.done()
  apply.mockClear()
  variant.mockRejectedValueOnce(new Error('404'))
  r = render(<Probe profile={{ id: 'b', scenario_ref: 's', variant_ref: 'gone' }} apply={apply} />)
  await settle()
  expect(state(r.host)).toEqual(['b', 'null'])
  r.done()
  r = render(<Probe profile={{ id: 'c', scenario_ref: null, variant_ref: null }} apply={apply} />)
  await settle()
  expect(state(r.host)).toEqual(['c', 'null'])
  r.done()
  expect([apply.mock.calls.length, variant.mock.calls.length]).toEqual([0, 2])
})
