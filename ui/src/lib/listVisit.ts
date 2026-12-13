import { useLayoutEffect, useRef, useState } from 'react'
import { actorIdentity } from './auth'

// Keep the last few list visits in this tab only. History contains just a token,
// never a search term, a selection, a credential or a server response.
export type ListVisit = Map<string, unknown>
const tab = Math.random().toString(36).slice(2)
let serial = 0
const visits = new Map<string, ListVisit>()

export function useListVisit(scope: string) {
  const key = JSON.stringify([actorIdentity(), scope])
  const [visit] = useState<ListVisit>(() => visits.get(key + (history.state?.listToken ?? '')) ?? new Map())
  useLayoutEffect(() => {
    const token = history.state?.listToken ?? tab + ':' + ++serial
    if (!history.state?.listToken) history.replaceState({ ...history.state, listToken: token }, '')
    visits.set(key + token, visit)
    if (visits.size > 24) visits.delete(visits.keys().next().value!)
  }, [key, visit])
  return visit
}

export function useVisitState<T>(visit: ListVisit | undefined, key: string, initial: T | (() => T)) {
  const [value, set] = useState<T>(() => visit?.has(key) ? visit.get(key) as T
    : typeof initial === 'function' ? (initial as () => T)() : initial)
  useLayoutEffect(() => { visit?.set(key, value) }, [key, visit, value])
  return [value, set] as const
}

export function useListScroll(visit: ListVisit, ready: boolean, key = 'scroll') {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !ready) return
    const saved = visit.get(key) as [number, number] | undefined
    if (saved) [el.scrollLeft, el.scrollTop] = saved
    const save = () => visit.set(key, [el.scrollLeft, el.scrollTop])
    el.addEventListener('scroll', save)
    return () => el.removeEventListener('scroll', save)
  }, [visit, ready, key])
  return ref
}
