import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { FormEvent, KeyboardEvent, PointerEvent } from 'react'
import { api } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { PencilIcon, TrashIcon } from '../../components/Icons'
import { Pick } from '../../components/Pick'
import { getLocale, useI18n } from '../../i18n'
import type { WarehouseEvent } from '../../types'
import { fromLocalInput, toLocalInput, useAction, useAsync } from '../../util'

const STATUSES = ['todo', 'doing', 'done', 'cancelled'] as const
type Status = (typeof STATUSES)[number]
type Plan = { id: string; name: string; target_date: string | null; event_id: string | null; total: number; done: number; next_step: string }
type Update = { id: string; note: string; status: Status | ''; created_at: string }
type Step = { id: string; title: string; details: string; starts_at: string | null; ends_at: string | null; status: Status; updates: Update[] }

// The "Garage sale" template.
const TEMPLATE = ['tasks.tpl.date', 'tasks.tpl.items', 'tasks.tpl.flyer', 'tasks.tpl.handout', 'tasks.tpl.groups', 'tasks.tpl.run', 'tasks.tpl.sum'] as const

const day = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(getLocale(), { day: 'numeric', month: 'numeric', year: '2-digit' })
const moment = (iso: string) => new Date(iso).toLocaleString(getLocale(), { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
// A step's from and to: "3.1 09:00 – 18:00" within one day, both dates when it runs longer.
const span = (step: { starts_at: string | null; ends_at: string | null }) => {
  const { starts_at: a, ends_at: b } = step
  if (!a || !b) return a ? moment(a) : b ? `– ${moment(b)}` : ''
  const sameDay = new Date(a).toDateString() === new Date(b).toDateString()
  return `${moment(a)} – ${sameDay ? new Date(b).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' }) : moment(b)}`
}
const overdue = (step: Step) => !!step.ends_at && Date.parse(step.ends_at) < Date.now() && (step.status === 'todo' || step.status === 'doing')

function Progress({ done, total }: { done: number; total: number }) {
  const { t } = useI18n()
  return (
    <span className="task-progress">
      <progress value={done} max={total || 1} />
      <small className="muted">{t('tasks.progress', { done, total })}</small>
    </span>
  )
}

// The timed steps laid out from now (or the first one) to the target. Each is a bar from its start
// to its end, running with the reading direction; its number is its place in the list below.
function Timeline({ target, steps }: { target: string | null; steps: Step[] }) {
  const { t } = useI18n()
  const [shown, setShown] = useState('')
  const timed = steps.flatMap((s, i) => {
    const from = s.starts_at ?? s.ends_at
    if (!from || s.status === 'cancelled') return []
    return [{ ...s, number: i + 1, from: Date.parse(from), to: Date.parse(s.ends_at ?? from) }]
  }).sort((a, b) => a.from - b.from)
  if (!timed.length && !target) return null
  const now = Date.now()
  const goal = target ? Date.parse(`${target}T23:59`) : null
  const start = Math.min(now, ...timed.map(s => s.from), ...(goal ? [goal] : []))
  const end = Math.max(now, ...timed.map(s => s.to), ...(goal ? [goal] : []))
  const at = (ms: number) => (start === end ? 50 : ((ms - start) / (end - start)) * 100)
  // Steps that would overlap go one under another.
  const taken: number[] = []
  const bars = timed.map(s => {
    const x = at(s.from)
    const width = at(s.to) - x
    let row = 0
    while (taken[row] !== undefined && x < taken[row]) row++
    taken[row] = x + Math.max(width, 8)
    return { ...s, x, width, row }
  })
  const picked = bars.find(b => b.id === shown)
  const date = (ms: number) => new Date(ms).toLocaleDateString(getLocale(), { day: 'numeric', month: 'numeric', year: '2-digit' })

  return (
    <div className="timeline">
      <div className="timeline-track" style={{ height: 34 + Math.max(0, taken.length - 1) * 26 }}>
        <span className="timeline-line" />
        <span className="timeline-past" style={{ width: `${at(now)}%` }} />
        <span className="timeline-today" style={{ insetInlineStart: `${at(now)}%` }} />
        {goal && <span className="timeline-target" style={{ insetInlineStart: `${at(goal)}%` }} />}
        {bars.map(b => (
          <button key={b.id} type="button" className={`timeline-bar is-${b.status}${overdue(b) ? ' is-late' : ''}`}
            style={{ insetInlineStart: `${b.x}%`, width: `calc(${b.width}% + 24px)`, top: 6 + b.row * 26 }} aria-label={`${b.title}, ${span(b)}`} onClick={() => setShown(shown === b.id ? '' : b.id)}>
            {b.number}
          </button>
        ))}
      </div>
      <div className="timeline-ends">
        <small>{start === now ? t('tasks.today') : date(start)}</small>
        {end !== start && <small>{goal === end ? `${t('tasks.targetDate')} ${date(end)}` : date(end)}</small>}
      </div>
      {picked && <p className="timeline-pick"><strong><bdi>{picked.title}</bdi></strong> · <bdi>{span(picked)}</bdi> · {t(`tasks.status.${picked.status}`)}</p>}
    </div>
  )
}

function PlanForm({ wid, plan, onDone, onCancel }: { wid: string; plan?: Plan; onDone: (id?: string) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(plan?.name ?? '')
  const [date, setDate] = useState(plan?.target_date ?? '')
  const [sale, setSale] = useState(plan?.event_id ?? '')
  const [template, setTemplate] = useState(true)
  const sales = useAsync(() => api.get<WarehouseEvent[]>(`/admin/warehouses/${wid}/events`), [wid])
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail(t('tasks.nameRequired'))
    return act.run(async () => {
      const body = { name, target_date: date, event_id: sale }
      if (plan) {
        await api.put(`/admin/warehouses/${wid}/tasks/${plan.id}`, body)
        onDone()
      } else {
        const made = await api.post<{ id: string }>(`/admin/warehouses/${wid}/tasks`, { ...body, steps: template ? TEMPLATE.map(k => t(k)) : [] })
        onDone(made.id)
      }
    })
  }

  return (
    <form className="form panel" onSubmit={submit} noValidate>
      <Field label={t('tasks.planName')}><input value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder={t('tasks.tpl.name')} /></Field>
      <Field label={t('tasks.targetDate')}><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
      {!!sales.data?.length && (
        <div className="field">
          <span className="field-label">{t('tasks.sale')}</span>
          <Pick label={t('tasks.sale')} value={sale} onChange={setSale}
            options={[{ value: '', label: t('tasks.noSale') }, ...sales.data.map(s => ({ value: s.id, label: s.title }))]} />
        </div>
      )}
      {!plan && (
        <label className="check">
          <input type="checkbox" checked={template} onChange={e => setTemplate(e.target.checked)} />
          <span>{t('tasks.useTemplate')}</span>
        </label>
      )}
      <Msg error={act.error} />
      <div className="row">
        <button type="submit" className="btn btn-sm" disabled={act.busy}>{t('tasks.save')}</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}

type Drag = { dragging: boolean; onPointerDown: (e: PointerEvent) => void; onKeyDown: (e: KeyboardEvent) => void }

function StepRow({ base, step, onChanged, drag }: { base: string; step: Step; onChanged: () => void; drag: Drag }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(step.title)
  const [details, setDetails] = useState(step.details)
  const [from, setFrom] = useState(toLocalInput(step.starts_at))
  const [to, setTo] = useState(toLocalInput(step.ends_at))
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState('')
  const [asking, setAsking] = useState(false)
  const act = useAction()
  const url = `${base}/steps/${step.id}`
  const late = overdue(step)

  const run = (work: () => Promise<unknown>) => act.run(async () => {
    await work()
    onChanged()
  })
  // Changing the status keeps the saved text, not what is half typed below.
  const setStatus = (status: Status) => run(() => api.put(url, { title: step.title, details: step.details, starts_at: step.starts_at, ends_at: step.ends_at, status }))
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return act.fail(t('tasks.nameRequired'))
    if (from && to && new Date(to) < new Date(from)) return act.fail(t('tasks.endBeforeStart'))
    return run(() => api.put(url, { title, details, starts_at: from ? fromLocalInput(from) : null, ends_at: to ? fromLocalInput(to) : null, status: step.status }))
  }
  const addNote = (e: FormEvent) => {
    e.preventDefault()
    if (!note.trim()) return
    return run(async () => {
      if (editing) await api.put(`${url}/notes/${editing}`, { note })
      else await api.post(`${url}/notes`, { note })
      setNote('')
      setEditing('')
    })
  }

  return (
    <li className={`task-step is-${step.status}${drag.dragging ? ' is-dragging' : ''}`} data-step={step.id}>
      <div className="task-line" onPointerDown={drag.onPointerDown}>
        <button type="button" className="task-grip" aria-label={t('tasks.move')} title={t('tasks.move')} onKeyDown={drag.onKeyDown}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
        </button>
        <button type="button" className="task-title" aria-expanded={open} onClick={() => setOpen(!open)}>
          <strong><bdi>{step.title}</bdi></strong>
          {span(step) && <small className={late ? 'task-late' : 'muted'}><bdi>{span(step)}</bdi>{late && ` · ${t('tasks.late')}`}</small>}
        </button>
        <Pick label={t('tasks.status')} value={step.status} disabled={act.busy} onChange={v => setStatus(v as Status)}
          options={STATUSES.map(s => ({ value: s, label: t(`tasks.status.${s}`), tone: `tone-${s}` }))} />
        <button type="button" className="icon-btn" aria-label={t('tasks.deleteStep')} title={t('tasks.deleteStep')} aria-expanded={asking} onClick={() => setAsking(!asking)}><TrashIcon /></button>
      </div>
      {asking && (
        <div className="row task-confirm">
          <button type="button" className="btn btn-sm btn-danger" disabled={act.busy} onClick={() => run(() => api.del(url))}>{t('tasks.confirmDelete')}</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAsking(false)}>{t('common.cancel')}</button>
        </div>
      )}
      <Msg error={act.error} />
      {open && (
        <div className="task-more">
          <form className="form" onSubmit={save} noValidate>
            <Field label={t('tasks.stepName')}><input value={title} maxLength={120} onChange={e => setTitle(e.target.value)} /></Field>
            <Field label={t('tasks.details')}><textarea rows={3} value={details} maxLength={4000} onChange={e => setDetails(e.target.value)} /></Field>
            <Field label={t('tasks.from')}><input type="datetime-local" value={from} onChange={e => { setFrom(e.target.value); if (!to) setTo(e.target.value) }} /></Field>
            <Field label={t('tasks.to')}><input type="datetime-local" value={to} onChange={e => setTo(e.target.value)} /></Field>
            <button type="submit" className="btn btn-sm" disabled={act.busy}>{t('tasks.save')}</button>
          </form>
          <form className="form" onSubmit={addNote} noValidate>
            <Field label={t('tasks.history')}><textarea rows={2} value={note} maxLength={4000} placeholder={t('tasks.notePlaceholder')} onChange={e => setNote(e.target.value)} /></Field>
            <button type="submit" className="btn btn-sm" disabled={act.busy || !note.trim()}>{editing ? t('tasks.save') : t('tasks.addNote')}</button>
          </form>
          <ul className="task-history">
            {step.updates.map(u => (
              <li key={u.id}>
                <small className="muted">{moment(u.created_at)}</small>
                {u.status
                  ? <span>{t('tasks.statusChanged')} <strong>{t(`tasks.status.${u.status}`)}</strong></span>
                  : <span className="task-note"><bdi>{u.note}</bdi></span>}
                {!u.status && (
                  <button type="button" className="icon-btn" aria-label={t('tasks.editNote')} onClick={() => { setEditing(u.id); setNote(u.note) }}><PencilIcon /></button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  )
}

function PlanView({ wid, id, onBack }: { wid: string; id: string; onBack: () => void }) {
  const { t } = useI18n()
  const base = `/admin/warehouses/${wid}/tasks/${id}`
  const { data, error, loading, reload, mutate } = useAsync(() => api.get<{ plan: Plan; steps: Step[] }>(base), [base])
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [title, setTitle] = useState('')
  const act = useAction()
  // The order on screen while a step is moved, until the saved one comes back.
  const [order, setOrder] = useState<string[] | null>(null)
  const [dragged, setDragged] = useState('')
  const list = useRef<HTMLUListElement>(null)

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />
  const { plan } = data
  const rank = (s: Step) => (order ? order.indexOf(s.id) : 0)
  const steps = [...data.steps].sort((a, b) => rank(a) - rank(b))
  const ids = steps.map(s => s.id)

  const save = (next: string[]) => act.run(async () => {
    try {
      await api.put(`${base}/order`, { ids: next })
      mutate(d => ({ ...d, steps: [...d.steps].sort((a, b) => next.indexOf(a.id) - next.indexOf(b.id)) }))
    } finally {
      setOrder(null)
    }
  })
  const moved = (from: string[], id: string, to: number) => {
    const next = from.filter(x => x !== id)
    next.splice(to, 0, id)
    return next
  }
  // Pointer events, because the browser's own drag and drop does not work with a finger.
  // A mouse drags a step from anywhere on its row; a finger only by the dots, so the page still scrolls.
  // The held row follows the pointer and the others slide aside; the list is reordered on letting go.
  const startDrag = (id: string) => (e: PointerEvent) => {
    const on = e.target as Element
    const grip = !!on.closest('.task-grip')
    if (!grip && (e.pointerType !== 'mouse' || e.button !== 0 || on.closest('.pick, .icon-btn'))) return
    const ul = list.current
    if (!ul) return
    e.preventDefault()
    const rows = Array.from(ul.children) as HTMLElement[]
    const from = ids.indexOf(id)
    const row = rows[from]
    // Positions on the page, so scrolling while dragging does not shift them.
    const boxes = rows.map(r => ({ top: r.offsetTop, height: r.offsetHeight }))
    const last = boxes[boxes.length - 1]
    const startY = e.clientY + window.scrollY
    let to = from
    let moving = false
    const move = (ev: globalThis.PointerEvent) => {
      const delta = ev.clientY + window.scrollY - startY
      // A few pixels of play, so a click on the name still opens the step.
      if (!moving && Math.abs(delta) < 5) return
      if (!moving) {
        moving = true
        ul.classList.add('is-sorting')
        setDragged(id)
      }
      const y = Math.max(boxes[0].top - boxes[from].top, Math.min(delta, last.top + last.height - boxes[from].top - boxes[from].height))
      row.style.transform = `translateY(${y}px)`
      // A neighbour gives way once the held row's leading edge passes its middle.
      const top = boxes[from].top + y
      const bottom = top + boxes[from].height
      to = from
      boxes.forEach((b, i) => {
        const mid = b.top + b.height / 2
        if (i > from && bottom > mid) to = i
        if (i < from && top < mid) to = Math.min(to, i)
      })
      rows.forEach((r, i) => {
        if (i === from) return
        const shift = i > from && i <= to ? -boxes[from].height : i < from && i >= to ? boxes[from].height : 0
        r.style.transform = shift ? `translateY(${shift}px)` : ''
      })
      if (ev.clientY < 90) window.scrollBy(0, -10)
      else if (ev.clientY > window.innerHeight - 90) window.scrollBy(0, 10)
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (!moving) return
      // Letting go after a drag must not also count as a click on the name.
      const swallow = (ev: Event) => ev.stopPropagation()
      window.addEventListener('click', swallow, true)
      setTimeout(() => window.removeEventListener('click', swallow, true))
      const next = moved(ids, id, to)
      // Reorder and drop the offsets together, with sliding off, so nothing jumps.
      ul.classList.remove('is-sorting')
      flushSync(() => {
        setDragged('')
        if (to !== from) setOrder(next)
      })
      rows.forEach(r => { r.style.transform = '' })
      if (to !== from) save(next)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const keyMove = (id: string) => (e: KeyboardEvent) => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    const to = ids.indexOf(id) + step
    if (!step || to < 0 || to >= ids.length) return
    e.preventDefault()
    const next = moved(ids, id, to)
    setOrder(next)
    save(next)
  }

  const addStep = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    return act.run(async () => {
      await api.post(`${base}/steps`, { title })
      setTitle('')
      reload()
    })
  }

  return (
    <>
      <button type="button" className="task-back" onClick={onBack}>‹ {t('tasks.back')}</button>
      {editing ? (
        <PlanForm wid={wid} plan={plan} onDone={() => { setEditing(false); reload() }} onCancel={() => setEditing(false)} />
      ) : (
        <header className="task-head">
          <div>
            <h2><bdi>{plan.name}</bdi></h2>
            {plan.target_date && <small className="muted">{day(plan.target_date)}</small>}
          </div>
          <button type="button" className="icon-btn" aria-label={t('tasks.editPlan')} onClick={() => setEditing(true)}><PencilIcon /></button>
          <button type="button" className="icon-btn" aria-label={t('tasks.deletePlan')} onClick={() => setAsking(true)}><TrashIcon /></button>
        </header>
      )}
      {asking && (
        <div className="row">
          <button type="button" className="btn btn-sm btn-danger" disabled={act.busy} onClick={() => act.run(async () => { await api.del(base); onBack() })}>{t('tasks.confirmDelete')}</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAsking(false)}>{t('common.cancel')}</button>
        </div>
      )}
      <Progress done={plan.done} total={plan.total} />
      <Timeline target={plan.target_date} steps={steps} />
      <ul className="task-list" ref={list}>
        {steps.map(s => <StepRow key={s.id} base={base} step={s} onChanged={reload} drag={{ dragging: dragged === s.id, onPointerDown: startDrag(s.id), onKeyDown: keyMove(s.id) }} />)}
      </ul>
      <form className="task-add" onSubmit={addStep}>
        <input value={title} maxLength={120} aria-label={t('tasks.newStep')} placeholder={t('tasks.newStep')} onChange={e => setTitle(e.target.value)} />
        <button type="submit" className="btn btn-sm" disabled={act.busy || !title.trim()}>{t('tasks.add')}</button>
      </form>
      <Msg error={act.error} />
    </>
  )
}

export default function TasksTab({ wid }: { wid: string }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Plan[]>(`/admin/warehouses/${wid}/tasks`), [wid])
  const [open, setOpen] = useState('')
  const [adding, setAdding] = useState(false)

  return (
    <div className="tasks">
      {open ? (
        <PlanView wid={wid} id={open} onBack={() => { setOpen(''); reload() }} />
      ) : (
        <>
          {adding
            ? <PlanForm wid={wid} onDone={id => { setAdding(false); reload(); if (id) setOpen(id) }} onCancel={() => setAdding(false)} />
            : <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}>{t('tasks.newPlan')}</button>}
          {loading && !data && <Loading />}
          {error && <ErrorBox message={error} onRetry={reload} />}
          {data && data.length === 0 && !adding && <Empty>{t('tasks.none')}</Empty>}
          <ul className="task-list">
            {data?.map(p => (
              <li key={p.id}>
                <button type="button" className="task-plan" onClick={() => setOpen(p.id)}>
                  <strong><bdi>{p.name}</bdi></strong>
                  {p.target_date && <small className="muted">{day(p.target_date)}</small>}
                  <Progress done={p.done} total={p.total} />
                  {p.next_step && <small>{t('tasks.next')} <bdi>{p.next_step}</bdi></small>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
