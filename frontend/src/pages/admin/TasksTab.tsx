import { useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, PointerEvent } from 'react'
import { api } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { PencilIcon, TrashIcon } from '../../components/Icons'
import { Pick } from '../../components/Pick'
import { getLocale, useI18n } from '../../i18n'
import type { WarehouseEvent } from '../../types'
import { useAction, useAsync } from '../../util'

const STATUSES = ['todo', 'doing', 'done', 'cancelled'] as const
type Status = (typeof STATUSES)[number]
type Plan = { id: string; name: string; target_date: string | null; event_id: string | null; total: number; done: number; next_step: string }
type Update = { id: string; note: string; status: Status | ''; created_at: string }
type Step = { id: string; title: string; details: string; due_date: string | null; status: Status; updates: Update[] }

// The "Garage sale" template.
const TEMPLATE = ['tasks.tpl.date', 'tasks.tpl.items', 'tasks.tpl.flyer', 'tasks.tpl.handout', 'tasks.tpl.groups', 'tasks.tpl.run', 'tasks.tpl.sum'] as const

const day = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(getLocale(), { day: 'numeric', month: 'numeric', year: '2-digit' })
const moment = (iso: string) => new Date(iso).toLocaleString(getLocale(), { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function Progress({ done, total }: { done: number; total: number }) {
  const { t } = useI18n()
  return (
    <span className="task-progress">
      <progress value={done} max={total || 1} />
      <small className="muted">{t('tasks.progress', { done, total })}</small>
    </span>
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
  const [due, setDue] = useState(step.due_date ?? '')
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState('')
  const [asking, setAsking] = useState(false)
  const act = useAction()
  const url = `${base}/steps/${step.id}`
  const late = !!step.due_date && step.due_date < today() && (step.status === 'todo' || step.status === 'doing')

  const run = (work: () => Promise<unknown>) => act.run(async () => {
    await work()
    onChanged()
  })
  // Changing the status keeps the saved text, not what is half typed below.
  const setStatus = (status: Status) => run(() => api.put(url, { title: step.title, details: step.details, due_date: step.due_date ?? '', status }))
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return act.fail(t('tasks.nameRequired'))
    return run(() => api.put(url, { title, details, due_date: due, status: step.status }))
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
      <div className="task-line">
        <button type="button" className="task-grip" aria-label={t('tasks.move')} title={t('tasks.move')} onPointerDown={drag.onPointerDown} onKeyDown={drag.onKeyDown}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
        </button>
        <button type="button" className="task-title" aria-expanded={open} onClick={() => setOpen(!open)}>
          <strong><bdi>{step.title}</bdi></strong>
          {step.due_date && <small className={late ? 'task-late' : 'muted'}>{day(step.due_date)}{late && ` · ${t('tasks.late')}`}</small>}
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
            <Field label={t('tasks.due')}><input type="date" value={due} onChange={e => setDue(e.target.value)} /></Field>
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
  const startDrag = (id: string) => (e: PointerEvent) => {
    e.preventDefault()
    let now = ids
    setDragged(id)
    const move = (ev: globalThis.PointerEvent) => {
      // The new place is after every other step whose middle is above the finger.
      const rows = Array.from(list.current?.children ?? []) as HTMLElement[]
      const to = rows.filter(r => r.dataset.step !== id && r.getBoundingClientRect().top + r.offsetHeight / 2 < ev.clientY).length
      const next = moved(now, id, to)
      if (next.join() !== now.join()) {
        now = next
        setOrder(next)
      }
      if (ev.clientY < 90) window.scrollBy(0, -12)
      else if (ev.clientY > window.innerHeight - 90) window.scrollBy(0, 12)
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDragged('')
      if (now !== ids) save(now)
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
      <button type="button" className="btn btn-sm btn-ghost" onClick={onBack}>{t('tasks.back')}</button>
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
