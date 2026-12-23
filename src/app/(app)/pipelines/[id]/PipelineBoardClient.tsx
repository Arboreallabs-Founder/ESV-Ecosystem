'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { alertError } from '@/lib/client-errors'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { addStage, updateStage, deleteStage, moveEntry, deleteEntry, addAssignee, removeAssignee, rejectEntry, getEntryAnswers, saveStageQuestions, moveEntryWithStageAnswers, saveEntryStageAnswers, getEntryStageAnswers, saveStageTasks, getEntryTasks } from '@/app/actions/pipelines'
import { linkFormToPipeline } from '@/app/actions/forms'
import { getCategories, acceptDeal } from '@/app/actions/active-deals'
import { linkPipelineEntryToCompany } from '@/app/actions/companies'
import type { Pipeline, PipelineStage, PipelineEntry, DealCategory, PipelineStageQuestion, PipelineStageTask, StageAnswerView, StageQuestionFieldType } from '@/lib/types'
import Avatar from '@/app/_components/Avatar'
import PhaseBar from '@/app/_components/PhaseBar'
import type { ProjectStage } from '@/lib/project-model'
import { linkify } from '@/lib/linkify'
import AssignDialog from './AssignDialog'
import RejectDialog from './RejectDialog'
import RejectionTemplateDialog from './RejectionTemplateDialog'
import styles from './board.module.css'

const STAGE_COLORS = ['#745FFD', '#16a34a', '#d97706', '#dc2626', '#0ea5e9', '#8b5cf6', '#ec4899', '#14b8a6']

const QUESTION_TYPE_LABELS: Record<StageQuestionFieldType, string> = {
  text: 'Text', numeric: 'Numeric', percentage: 'Percentage (%)', url: 'URL', boolean: 'Yes/No',
}

type QuestionDraft = { key: string; id?: string; label: string; field_type: StageQuestionFieldType; required: boolean }
type TaskDraft = { key: string; id?: string; title: string; assign_to: PipelineStageTask['assign_to']; user_id: string | null; due_days: number; priority: PipelineStageTask['priority'] }
type EntryTask = { id: string; title: string; status: string; due_date: string | null; assignee: { name: string | null; photo_url: string | null } | null }

const ASSIGN_LABELS: Record<PipelineStageTask['assign_to'], string> = {
  assignees: 'Entry’s assignees', mover: 'Whoever moves it here', user: 'A specific person',
  investor_relations: 'Investor relations', recruitment: 'Recruitment (HR)',
}

function inputTypeFor(t: StageQuestionFieldType) {
  return t === 'numeric' || t === 'percentage' ? 'number' : t === 'url' ? 'url' : 'text'
}

function formatStageValue(value: string, fieldType: string) {
  if (fieldType === 'boolean') return value === 'true' ? 'Yes' : 'No'
  if (fieldType === 'url') {
    try {
      const url = new URL(value)
      return <a href={url.href} target="_blank" rel="noopener noreferrer" className={styles.answerLink}>{url.hostname.replace('www.', '')}</a>
    } catch { return value }
  }
  if (fieldType === 'percentage') return `${value}%`
  return value
}

const STAGE_TYPE_LABELS: Record<string, string> = {
  lead: 'Lead', accepted: 'Accepted', rejected: 'Rejected',
}

type AnswerItem = {
  id: string
  node_id: string
  answer_text: string | null
  node: { question_text: string | null; answer_type: string | null } | null
}

type FormItem = { id: string; title: string; published: boolean; pipeline_id: string | null }

export default function PipelineBoardClient({
  pipeline: initial,
  entries: initialEntries,
  canManage,
  teamMembers,
  forms: initialForms,
  currentUserId,
  companyOptions = [],
  currentUserName = '',
  currentUserEmail = null,
  organisation = '',
  canWork = false,
  canAccept = false,
  openEntryId = null,
}: {
  pipeline: Pipeline
  entries: PipelineEntry[]
  canManage: boolean
  teamMembers: Array<{ id: string; name: string; photo_url: string | null }>
  forms: FormItem[]
  currentUserId?: string
  companyOptions?: Array<{ id: string; name: string }>
  currentUserName?: string
  currentUserEmail?: string | null
  organisation?: string
  /** Everyone internal: assigns people and moves entries. Outside contractors only look. */
  canWork?: boolean
  /** Accepting creates an Active Deal, which general users and HR cannot. */
  canAccept?: boolean
  /** Opened straight away, from a notification's link. */
  openEntryId?: string | null
}) {
  const router = useRouter()
  const [pipeline, setPipeline] = useState(initial)
  const [entries, setEntries] = useState(initialEntries)
  const [forms, setForms] = useState(initialForms)
  const [, startTransition] = useTransition()

  // The board changes at once and the server catches up. Fresh data is taken only when nothing is
  // still on its way, or an answer to the first of two quick moves would undo the second. It is also
  // what puts a card back after a refusal, and keeps the counts in the navigation right.
  const inFlight = useRef(0)
  function run(work: () => Promise<unknown>) {
    inFlight.current++
    startTransition(async () => {
      try { await work() } catch (err) { alertError(err) }
      inFlight.current--
      if (inFlight.current === 0) router.refresh()
    })
  }

  // Stage modal
  const [showStageModal, setShowStageModal] = useState(false)
  const [editStage, setEditStage] = useState<PipelineStage | null>(null)
  const [stageName, setStageName] = useState('')
  const [stageColor, setStageColor] = useState(STAGE_COLORS[0])
  const [stageError, setStageError] = useState('')
  const [stageIsPending, startStageTransition] = useTransition()
  const [stageQuestions, setStageQuestions] = useState<QuestionDraft[]>([])
  const [stageTasks, setStageTasks] = useState<TaskDraft[]>([])

  // Entry detail
  const [selectedEntry, setSelectedEntry] = useState<PipelineEntry | null>(null)
  const [selectedAnswers, setSelectedAnswers] = useState<AnswerItem[]>([])
  const [answersLoading, setAnswersLoading] = useState(false)
  const [selectedStageAnswers, setSelectedStageAnswers] = useState<StageAnswerView[]>([])
  const [selectedTasks, setSelectedTasks] = useState<EntryTask[]>([])

  useEffect(() => {
    if (inFlight.current > 0) return
    setPipeline(initial)
    setEntries(initialEntries)
    setSelectedEntry((prev) => (prev ? initialEntries.find((e) => e.id === prev.id) ?? null : null))
  }, [initial, initialEntries])

  // Stage-question answer modal — capture on move-in, and admin edit later
  const [answerModal, setAnswerModal] = useState<{ mode: 'move' | 'edit'; entryId: string; stageId: string; stageName: string; questions: PipelineStageQuestion[] } | null>(null)
  const [answerValues, setAnswerValues] = useState<Record<string, string>>({})
  const [answerError, setAnswerError] = useState('')
  const [answerPending, startAnswerTransition] = useTransition()

  // Rejection modal
  const [rejectionPending, setRejectionPending] = useState<{ entryId: string; stageId: string } | null>(null)
  const [emailEntryId, setEmailEntryId] = useState<string | null>(null)
  const [showTemplate, setShowTemplate] = useState(false)

  // Who is on an entry; `moveTo` when a move is waiting for someone to be picked
  const [assignFor, setAssignFor] = useState<{ entryId: string; moveTo?: string } | null>(null)

  // Acceptance modal
  const [acceptancePending, setAcceptancePending] = useState<{ entryId: string; stageId: string } | null>(null)
  const [acceptCategories, setAcceptCategories] = useState<DealCategory[]>([])
  const [acceptCategoriesLoaded, setAcceptCategoriesLoaded] = useState(false)
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([])
  const [acceptFieldValues, setAcceptFieldValues] = useState<Record<string, Record<string, string>>>({})
  const [acceptError, setAcceptError] = useState('')

  // Forms modal
  const [showFormsModal, setShowFormsModal] = useState(false)
  const [formsLinkPending, startFormsTransition] = useTransition()

  // Drag and drop
  const [dragEntryId, setDragEntryId] = useState<string | null>(null)
  const [dragOverStageId, setDragOverStageId] = useState<string | 'unsorted' | null>(null)

  // View / filters / collapse
  const [view, setView] = useState<'board' | 'list'>('board')
  const [search, setSearch] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all') // 'all' | 'new' | 'mine' | userId
  // Terminal stages (Accepted/Rejected) start collapsed — they're archives, not workspaces.
  const [collapsedStages, setCollapsedStages] = useState<Set<string>>(
    () => new Set(initial.stages.filter((s) => s.stage_type === 'accepted' || s.stage_type === 'rejected').map((s) => s.id)),
  )
  function toggleCollapse(id: string) {
    setCollapsedStages((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }
  function focusStage(id: string) {
    setCollapsedStages((prev) => { if (!prev.has(id)) return prev; const n = new Set(prev); n.delete(id); return n })
    requestAnimationFrame(() => document.getElementById(`stage-col-${id}`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }))
  }

  const leadStageIds = new Set(pipeline.stages.filter((s) => s.stage_type === 'lead').map((s) => s.id))
  /** New: at the first stage with nobody assigned. Same rule as new_pipeline_entry_counts(). */
  const isNew = (e: PipelineEntry) => !!e.stage_id && leadStageIds.has(e.stage_id) && (e.assignees?.length ?? 0) === 0
  const newCount = entries.filter(isNew).length

  const linkedForms = forms.filter((f) => f.pipeline_id === pipeline.id)
  const unlinkableForms = forms.filter((f) => f.pipeline_id !== null && f.pipeline_id !== pipeline.id)

  // Sort stages: lead first, then custom by position, then accepted, then rejected
  const sortedStages = [...pipeline.stages].sort((a, b) => {
    const order = { lead: -100, custom: 0, accepted: 100, rejected: 101 }
    const aOrder = (order[a.stage_type] ?? 0) + a.position
    const bOrder = (order[b.stage_type] ?? 0) + b.position
    return aOrder - bOrder
  })

  const rejectedStageIds = new Set(pipeline.stages.filter((s) => s.stage_type === 'rejected').map((s) => s.id))
  const acceptedStageIds = new Set(pipeline.stages.filter((s) => s.stage_type === 'accepted').map((s) => s.id))

  function openAddStage() {
    setEditStage(null); setStageName(''); setStageColor(STAGE_COLORS[pipeline.stages.filter(s => s.stage_type === 'custom').length % STAGE_COLORS.length]); setStageError(''); setStageQuestions([]); setStageTasks([]); setShowStageModal(true)
  }
  function openEditStage(s: PipelineStage) {
    setEditStage(s); setStageName(s.name); setStageColor(s.color); setStageError('')
    setStageQuestions((s.questions ?? []).map((q) => ({ key: q.id, id: q.id, label: q.label, field_type: q.field_type, required: q.required })))
    setStageTasks((s.tasks ?? []).map((t) => ({ key: t.id, id: t.id, title: t.title, assign_to: t.assign_to, user_id: t.user_id, due_days: t.due_days, priority: t.priority })))
    setShowStageModal(true)
  }

  function addQuestionDraft() {
    setStageQuestions((qs) => [...qs, { key: crypto.randomUUID(), label: '', field_type: 'text', required: false }])
  }
  function setQuestionDraft(key: string, patch: Partial<QuestionDraft>) {
    setStageQuestions((qs) => qs.map((q) => q.key === key ? { ...q, ...patch } : q))
  }
  function removeQuestionDraft(key: string) {
    setStageQuestions((qs) => qs.filter((q) => q.key !== key))
  }
  function addTaskDraft() {
    setStageTasks((ts) => [...ts, { key: crypto.randomUUID(), title: '', assign_to: 'assignees', user_id: null, due_days: 2, priority: 'Medium' }])
  }
  function setTaskDraft(key: string, patch: Partial<TaskDraft>) {
    setStageTasks((ts) => ts.map((t) => t.key === key ? { ...t, ...patch } : t))
  }
  function removeTaskDraft(key: string) {
    setStageTasks((ts) => ts.filter((t) => t.key !== key))
  }
  // Lead, Accepted and Rejected keep their name and colour; only their automatic tasks are editable.
  const editingSystemStage = !!editStage && editStage.stage_type !== 'custom'

  function handleSaveStage(e: React.FormEvent) {
    e.preventDefault()
    if (!stageName.trim()) return
    setStageError('')
    const items = stageQuestions
      .filter((q) => q.label.trim())
      .map((q, i) => ({ id: q.id, label: q.label.trim(), field_type: q.field_type, required: q.required, position: i }))
    const taskItems = stageTasks
      .filter((t) => t.title.trim())
      .map((t, i) => ({ id: t.id, title: t.title.trim(), assign_to: t.assign_to, user_id: t.user_id, due_days: t.due_days, priority: t.priority, position: i }))
    startStageTransition(async () => {
      try {
        if (editStage) {
          if (!editingSystemStage) {
            await updateStage(editStage.id, stageName, stageColor)
            await saveStageQuestions(editStage.id, items)
          }
          await saveStageTasks(editStage.id, taskItems)
        } else {
          const newId = await addStage(pipeline.id, stageName, stageColor, pipeline.stages.filter(s => s.stage_type === 'custom').length)
          if (items.length > 0) await saveStageQuestions(newId, items)
          if (taskItems.length > 0) await saveStageTasks(newId, taskItems)
        }
        setShowStageModal(false)
        router.refresh()
      } catch (err) { setStageError(String(err)) }
    })
  }

  function handleDeleteStage(s: PipelineStage) {
    const activeCount = entries.filter((e) => e.stage_id === s.id).length
    if (activeCount > 0) {
      alert(`Cannot delete "${s.name}" — it has ${activeCount} active deal${activeCount !== 1 ? 's' : ''} in it. Move them to another stage first.`)
      return
    }
    if (!confirm(`Delete stage "${s.name}"?`)) return
    startStageTransition(async () => {
      await deleteStage(s.id)
      setPipeline((p) => ({ ...p, stages: p.stages.filter((st) => st.id !== s.id) }))
    })
  }

  function commitMoveEntry(entryId: string, newStageId: string | null) {
    setEntries((prev) => prev.map((e) => e.id === entryId ? { ...e, stage_id: newStageId } : e))
    if (selectedEntry?.id === entryId) setSelectedEntry((prev) => prev ? { ...prev, stage_id: newStageId } : null)
    run(() => moveEntry(entryId, newStageId))
  }

  function handleMoveEntry(entryId: string, newStageId: string | null, justAssigned = false) {
    const moving = entries.find((e) => e.id === entryId)
    if (!moving || moving.stage_id === newStageId) return
    if (newStageId && acceptedStageIds.has(newStageId) && !canAccept && !moving.has_active_deal) {
      alert('Accepting creates an Active Deal, so a founder, admin or associate has to do it.')
      return
    }
    // Someone has to own it before it moves: ask who, then carry on.
    if (newStageId && !justAssigned && (moving.assignees?.length ?? 0) === 0) {
      setAssignFor({ entryId, moveTo: newStageId })
      return
    }
    if (newStageId && rejectedStageIds.has(newStageId)) {
      setRejectionPending({ entryId, stageId: newStageId })
      return
    }
    if (newStageId && acceptedStageIds.has(newStageId)) {
      // Re-accepting an entry whose deal still lingers: just move it back, no category prompt.
      const entry = entries.find((e) => e.id === entryId)
      if (entry?.has_active_deal) {
        commitMoveEntry(entryId, newStageId)
        return
      }
      setAcceptancePending({ entryId, stageId: newStageId })
      setSelectedCategoryIds([])
      setAcceptFieldValues({})
      setAcceptError('')
      if (!acceptCategoriesLoaded) {
        getCategories().then((cats) => { setAcceptCategories(cats); setAcceptCategoriesLoaded(true) })
      }
      return
    }
    // Custom stage with questions → prompt for answers before committing the move
    const targetStage = newStageId ? pipeline.stages.find((s) => s.id === newStageId) : null
    if (newStageId && targetStage && (targetStage.questions?.length ?? 0) > 0) {
      setAnswerModal({ mode: 'move', entryId, stageId: newStageId, stageName: targetStage.name, questions: targetStage.questions! })
      setAnswerValues({})
      setAnswerError('')
      return
    }
    commitMoveEntry(entryId, newStageId)
  }

  function handleConfirmAnswers() {
    if (!answerModal) return
    const { mode, entryId, stageId, questions } = answerModal
    // Yes/No questions are always answered (checked or not) — nothing to require.
    for (const q of questions.filter((x) => x.required && x.field_type !== 'boolean')) {
      if (!(answerValues[q.id] ?? '').trim()) { setAnswerError(`"${q.label}" is required.`); return }
    }
    setAnswerError('')
    const answers = questions.map((q) => ({
      questionId: q.id,
      value: q.field_type === 'boolean' ? (answerValues[q.id] ?? 'false') : (answerValues[q.id] ?? ''),
    }))

    if (mode === 'move') {
      setEntries((prev) => prev.map((e) => e.id === entryId ? { ...e, stage_id: stageId } : e))
      if (selectedEntry?.id === entryId) setSelectedEntry((prev) => prev ? { ...prev, stage_id: stageId } : null)
      run(async () => {
        await moveEntryWithStageAnswers(entryId, stageId, answers)
        if (selectedEntry?.id === entryId) getEntryStageAnswers(entryId).then(setSelectedStageAnswers)
      })
    } else {
      startAnswerTransition(async () => {
        try {
          await saveEntryStageAnswers(entryId, answers)
          getEntryStageAnswers(entryId).then(setSelectedStageAnswers)
        } catch (err) { alertError(err) }
      })
    }
    setAnswerModal(null)
  }

  function openEditAnswers(stageId: string, stageName: string) {
    if (!selectedEntry) return
    const stage = pipeline.stages.find((s) => s.id === stageId)
    const questions = stage?.questions ?? []
    const values: Record<string, string> = {}
    for (const a of selectedStageAnswers.filter((x) => x.stage_id === stageId)) {
      values[a.question_id] = a.value ?? ''
    }
    setAnswerValues(values)
    setAnswerError('')
    setAnswerModal({ mode: 'edit', entryId: selectedEntry.id, stageId, stageName, questions })
  }

  function handleConfirmAcceptance() {
    if (!acceptancePending) return
    const { entryId, stageId } = acceptancePending

    // Require at least 1 category if categories exist
    if (acceptCategoriesLoaded && acceptCategories.length > 0 && selectedCategoryIds.length === 0) {
      setAcceptError('Please select at least one category.')
      return
    }

    // Validate required fields
    for (const catId of selectedCategoryIds) {
      const cat = acceptCategories.find((c) => c.id === catId)
      if (!cat) continue
      for (const field of cat.fields.filter((f) => f.required)) {
        const val = acceptFieldValues[catId]?.[field.id] ?? ''
        if (!val.trim()) {
          setAcceptError(`"${field.label}" is required for category "${cat.name}".`)
          return
        }
      }
    }
    setAcceptError('')

    const selections = selectedCategoryIds.map((catId) => ({
      categoryId: catId,
      fieldValues: acceptFieldValues[catId] ?? {},
    }))

    // Optimistic update
    setEntries((prev) => prev.map((e) => e.id === entryId ? { ...e, stage_id: stageId, has_active_deal: true } : e))
    if (selectedEntry?.id === entryId) setSelectedEntry((prev) => prev ? { ...prev, stage_id: stageId, has_active_deal: true } : null)

    run(() => acceptDeal(entryId, stageId, selections))
    setAcceptancePending(null)
  }

  function handleConfirmRejection(reason: string) {
    if (!rejectionPending) return
    const { entryId, stageId } = rejectionPending
    const patch = { stage_id: stageId, rejection_reason: reason.trim() || null }
    setEntries((prev) => prev.map((e) => e.id === entryId ? { ...e, ...patch } : e))
    if (selectedEntry?.id === entryId) setSelectedEntry((prev) => prev ? { ...prev, ...patch } : null)
    run(() => rejectEntry(entryId, stageId, reason))
  }

  function handleDeleteEntry(entryId: string) {
    if (!confirm('Delete this submission?')) return
    setEntries((prev) => prev.filter((e) => e.id !== entryId))
    setSelectedEntry(null)
    run(() => deleteEntry(entryId))
  }

  async function handleOpenEntry(entry: PipelineEntry) {
    setSelectedEntry(entry)
    setSelectedAnswers([])
    setSelectedStageAnswers([])
    setSelectedTasks([])
    setAnswersLoading(true)
    try {
      const [answers, stageAnswers, tasks] = await Promise.all([
        getEntryAnswers(entry.id),
        getEntryStageAnswers(entry.id),
        getEntryTasks(entry.id),
      ])
      setSelectedAnswers(answers)
      setSelectedStageAnswers(stageAnswers)
      setSelectedTasks(tasks)
    } finally {
      setAnswersLoading(false)
    }
  }

  // A notification links straight to an entry.
  const openedLink = useRef(false)
  useEffect(() => {
    if (openedLink.current || !openEntryId) return
    openedLink.current = true
    const entry = initialEntries.find((e) => e.id === openEntryId)
    if (entry) requestAnimationFrame(() => handleOpenEntry(entry))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [])

  function handleAddAssignee(entryId: string, userId: string) {
    const member = teamMembers.find((m) => m.id === userId)
    if (!member) return
    setEntries((prev) => prev.map((e) => e.id === entryId ? { ...e, assignees: [...(e.assignees ?? []), { user_id: userId, name: member.name, photo_url: member.photo_url }] } : e))
    setSelectedEntry((prev) => prev ? { ...prev, assignees: [...(prev.assignees ?? []), { user_id: userId, name: member.name, photo_url: member.photo_url }] } : null)
    run(() => addAssignee(entryId, userId))
  }

  function handleRemoveAssignee(entryId: string, userId: string) {
    setEntries((prev) => prev.map((e) => e.id === entryId ? { ...e, assignees: (e.assignees ?? []).filter((a) => a.user_id !== userId) } : e))
    setSelectedEntry((prev) => prev ? { ...prev, assignees: (prev.assignees ?? []).filter((a) => a.user_id !== userId) } : null)
    run(() => removeAssignee(entryId, userId))
  }

  function handleLinkCompany(entryId: string, companyId: string | null) {
    setEntries((prev) => prev.map((e) => e.id === entryId ? { ...e, company_id: companyId } : e))
    setSelectedEntry((prev) => prev ? { ...prev, company_id: companyId } : null)
    run(() => linkPipelineEntryToCompany(entryId, companyId))
  }

  // Drag and drop
  function handleDragStart(entryId: string) { setDragEntryId(entryId) }
  function handleDragEnd() { setDragEntryId(null); setDragOverStageId(null) }
  function handleDragOver(e: React.DragEvent, stageKey: string) { e.preventDefault(); setDragOverStageId(stageKey) }
  function handleDrop(stageId: string | null) {
    if (dragEntryId) handleMoveEntry(dragEntryId, stageId)
    setDragEntryId(null); setDragOverStageId(null)
  }

  function handleLinkForm(formId: string) {
    setForms((prev) => prev.map((f) => f.id === formId ? { ...f, pipeline_id: pipeline.id } : f))
    startFormsTransition(async () => { await linkFormToPipeline(formId, pipeline.id) })
  }
  function handleUnlinkForm(formId: string) {
    setForms((prev) => prev.map((f) => f.id === formId ? { ...f, pipeline_id: null } : f))
    startFormsTransition(async () => { await linkFormToPipeline(formId, null) })
  }

  // Search + assignee filter — applied to what's shown on the board/list (not to counts used for guards).
  const filteredEntries = entries.filter((e) => {
    if (assigneeFilter === 'new') {
      if (!isNew(e)) return false
    } else if (assigneeFilter === 'mine') {
      if (!currentUserId || !(e.assignees ?? []).some((a) => a.user_id === currentUserId)) return false
    } else if (assigneeFilter !== 'all') {
      if (!(e.assignees ?? []).some((a) => a.user_id === assigneeFilter)) return false
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      const hay = `${e.title ?? ''} ${e.submitter_name ?? ''} ${e.submitter_email ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
  // Accepting stays out of the menus of those who cannot; everyone else can send it anywhere.
  const moveTargets = sortedStages.filter((s) => s.stage_type !== 'accepted' || canAccept)
  const entriesForStage = (stageId: string) => filteredEntries.filter((e) => e.stage_id === stageId)
  const unsorted = filteredEntries.filter((e) => !e.stage_id || !pipeline.stages.find((s) => s.id === e.stage_id))
  const assignEntry = assignFor ? entries.find((e) => e.id === assignFor.entryId) : undefined
  const rejectId = rejectionPending?.entryId ?? emailEntryId
  const rejectEntryRow = rejectId ? entries.find((e) => e.id === rejectId) : undefined
  const filtering = search.trim() !== '' || assigneeFilter !== 'all'

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <div className={styles.topBarLeft}>
          <Link href="/pipelines" className={styles.backLink}>← Pipelines</Link>
          <div className={styles.pipelineTitle}>{pipeline.name}</div>
          {pipeline.description && <div className={styles.pipelineSub}>{pipeline.description}</div>}
        </div>
        <div className={styles.topBarActions}>
          {canManage && (
            <button className={styles.formsBtn} onClick={() => setShowFormsModal(true)}>
              Forms {linkedForms.length > 0 && <span className={styles.formsBadge}>{linkedForms.length}</span>}
            </button>
          )}
          {canManage && rejectedStageIds.size > 0 && (
            <button className={styles.formsBtn} onClick={() => setShowTemplate(true)}>Rejection email</button>
          )}
          {canManage && (
            <button className={styles.addStageBtn} onClick={openAddStage}>+ Add Stage</button>
          )}
        </div>
      </div>

      {/* Controls: search + assignee filter + view toggle */}
      <div className={styles.controls}>
        <input className={styles.search} placeholder="Search deals…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={styles.filterSelect} value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
          <option value="all">All assignees</option>
          <option value="new">New, nobody assigned</option>
          {currentUserId && <option value="mine">My deals</option>}
          {teamMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        {(newCount > 0 || assigneeFilter === 'new') && (
          <button type="button" className={`${styles.newChip} ${assigneeFilter === 'new' ? styles.newChipOn : ''}`} aria-pressed={assigneeFilter === 'new'}
                  onClick={() => setAssigneeFilter(assigneeFilter === 'new' ? 'all' : 'new')}>
            <strong>{newCount} new</strong> {assigneeFilter === 'new' ? '· Show everything' : 'waiting for someone'}
          </button>
        )}
        <div style={{ flex: 1 }} />
        <div className={styles.viewToggle}>
          <button className={`${styles.viewBtn} ${view === 'board' ? styles.viewBtnActive : ''}`} onClick={() => setView('board')}>Board</button>
          <button className={`${styles.viewBtn} ${view === 'list' ? styles.viewBtnActive : ''}`} onClick={() => setView('list')}>List</button>
        </div>
      </div>

      {/* Funnel overview (board view) — click a stage to scroll it into view */}
      {view === 'board' && sortedStages.length > 0 && (() => {
        const counts = sortedStages.map((s) => entriesForStage(s.id).length)
        const max = Math.max(1, ...counts)
        return (
          <div className={styles.funnelBar}>
            {sortedStages.map((stage, i) => (
              <button key={stage.id} className={styles.funnelSeg} onClick={() => focusStage(stage.id)} title={`${stage.name}: ${counts[i]}`}>
                <span className={styles.funnelSegHead}>
                  <span className={styles.funnelDot} style={{ background: stage.color }} />
                  <span className={styles.funnelName}>{stage.name}</span>
                  <span className={styles.funnelCount}>{counts[i]}</span>
                </span>
                <span className={styles.funnelTrack}><span className={styles.funnelFill} style={{ width: `${(counts[i] / max) * 100}%`, background: stage.color }} /></span>
              </button>
            ))}
          </div>
        )
      })()}

      {/* Board view */}
      {view === 'board' && (
        <div className={styles.board}>
          {sortedStages.map((stage) => {
            const stageEntries = entriesForStage(stage.id)
            const isDragOver = dragOverStageId === stage.id
            const isMandatory = stage.stage_type !== 'custom'
            if (collapsedStages.has(stage.id)) {
              return (
                <div
                  key={stage.id}
                  id={`stage-col-${stage.id}`}
                  className={`${styles.columnRail} ${isDragOver ? styles.columnRailDragOver : ''}`}
                  style={{ borderTopColor: stage.color }}
                  onClick={() => toggleCollapse(stage.id)}
                  onDragOver={(e) => handleDragOver(e, stage.id)}
                  onDrop={() => handleDrop(stage.id)}
                  onDragLeave={() => setDragOverStageId(null)}
                  title={`Expand ${stage.name}`}
                >
                  <span className={styles.railCount}>{stageEntries.length}</span>
                  <span className={styles.railName}>{stage.name}</span>
                </div>
              )
            }
            return (
              <div key={stage.id} id={`stage-col-${stage.id}`} className={`${styles.column} ${isMandatory ? styles.columnMandatory : ''}`}>
                <div className={styles.columnHeader} style={{ borderTopColor: stage.color }}>
                  <div className={styles.columnTitleRow}>
                    <button className={styles.collapseBtn} onClick={() => toggleCollapse(stage.id)} title="Collapse stage">‹</button>
                    <div className={styles.columnTitle}>{stage.name}</div>
                    {isMandatory && stage.name !== STAGE_TYPE_LABELS[stage.stage_type] && (
                      <span className={`${styles.mandatoryBadge} ${styles[`mandatoryBadge_${stage.stage_type}`]}`}>
                        {STAGE_TYPE_LABELS[stage.stage_type]}
                      </span>
                    )}
                  </div>
                  <div className={styles.columnTools}>
                    <span className={styles.columnCount}>{stageEntries.length}</span>
                    {(stage.tasks?.length ?? 0) > 0 && (
                      <span className={styles.autoTaskBadge} title={`Raises ${stage.tasks!.length} task${stage.tasks!.length === 1 ? '' : 's'} when an entry arrives: ${stage.tasks!.map((t) => t.title).join(', ')}`}>
                        {stage.tasks!.length} auto
                      </span>
                    )}
                    {canManage && (
                      <button className={styles.stageMenuBtn} onClick={() => openEditStage(stage)} title={isMandatory ? 'Automatic tasks' : 'Edit stage'}>⚙</button>
                    )}
                  </div>
                </div>
                <div
                  className={`${styles.columnBody} ${isDragOver ? styles.columnBodyDragOver : ''}`}
                  onDragOver={(e) => handleDragOver(e, stage.id)}
                  onDrop={() => handleDrop(stage.id)}
                  onDragLeave={() => setDragOverStageId(null)}
                >
                  {stageEntries.length === 0 && !isDragOver ? (
                    <div className={styles.emptyCol}>{filtering ? 'No matches' : 'No entries'}</div>
                  ) : (
                    stageEntries.map((entry) => (
                      <EntryCard
                        key={entry.id}
                        entry={entry}
                        isNew={isNew(entry)}
                        isDragging={dragEntryId === entry.id}
                        canWork={canWork}
                        stages={moveTargets}
                        onAssign={() => setAssignFor({ entryId: entry.id })}
                        onMove={(stageId) => handleMoveEntry(entry.id, stageId)}
                        onDragStart={() => handleDragStart(entry.id)}
                        onDragEnd={handleDragEnd}
                        onClick={() => handleOpenEntry(entry)}
                      />
                    ))
                  )}
                </div>
              </div>
            )
          })}

          {(unsorted.length > 0 || dragOverStageId === 'unsorted') && (
            <div className={styles.column}>
              <div className={styles.columnHeader} style={{ borderTopColor: 'var(--color-muted)' }}>
                <div className={styles.columnTitle} style={{ color: 'var(--color-muted)' }}>Unsorted</div>
                <span className={styles.columnCount}>{unsorted.length}</span>
              </div>
              <div
                className={`${styles.columnBody} ${dragOverStageId === 'unsorted' ? styles.columnBodyDragOver : ''}`}
                onDragOver={(e) => handleDragOver(e, 'unsorted')}
                onDrop={() => handleDrop(null)}
                onDragLeave={() => setDragOverStageId(null)}
              >
                {unsorted.map((entry) => (
                  <EntryCard
                    key={entry.id}
                    entry={entry}
                    isNew={isNew(entry)}
                    isDragging={dragEntryId === entry.id}
                    canWork={canWork}
                    stages={moveTargets}
                    onAssign={() => setAssignFor({ entryId: entry.id })}
                    onMove={(stageId) => handleMoveEntry(entry.id, stageId)}
                    onDragStart={() => handleDragStart(entry.id)}
                    onDragEnd={handleDragEnd}
                    onClick={() => handleOpenEntry(entry)}
                  />
                ))}
              </div>
            </div>
          )}

          {pipeline.stages.filter(s => s.stage_type === 'custom').length === 0 && entries.length === 0 && (
            <div className={styles.emptyBoard}>
              <div>Add stages to this pipeline, then link a form to start collecting submissions.</div>
              {canManage && <button className={styles.addStageBtn} style={{ marginTop: '1rem' }} onClick={openAddStage}>+ Add First Stage</button>}
            </div>
          )}
        </div>
      )}

      {/* List view — grouped by stage, move via dropdown (works on mobile) */}
      {view === 'list' && (
        <div className={styles.listView}>
          {[...sortedStages, null].map((stage) => {
            const rows = stage ? entriesForStage(stage.id) : unsorted
            if (rows.length === 0) return null
            const stageName = stage ? stage.name : 'Unsorted'
            const color = stage ? stage.color : 'var(--color-muted)'
            return (
              <div key={stage?.id ?? 'unsorted'} className={styles.listGroup}>
                <div className={styles.listGroupHead}>
                  <span className={styles.listGroupDot} style={{ background: color }} />
                  <span className={styles.listGroupName}>{stageName}</span>
                  <span className={styles.columnCount}>{rows.length}</span>
                </div>
                <div className={styles.listRows}>
                  {rows.map((entry) => (
                    <div key={entry.id} className={styles.listRow} onClick={() => handleOpenEntry(entry)}>
                      <div className={styles.listRowMain}>
                        <div className={styles.listRowTitle}>{entry.title || 'Untitled submission'}{isNew(entry) && <span className={styles.newTag}>New</span>}</div>
                        <div className={styles.listRowMeta}>
                          {entry.submitter_name && <span>{entry.submitter_name}</span>}
                          {(entry.flags ?? []).map((f) => <span key={f} className={styles.entryFlag}>{f}</span>)}
                          <span>{new Date(entry.submitted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                        </div>
                      </div>
                      <AssignButton entry={entry} canWork={canWork} onAssign={() => setAssignFor({ entryId: entry.id })} />
                      {canWork ? (
                        <select
                          aria-label="Stage"
                          className={styles.listRowStage}
                          value={entry.stage_id ?? ''}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => handleMoveEntry(entry.id, e.target.value || null)}
                        >
                          <option value="">Unsorted</option>
                          {sortedStages.map((s) => <option key={s.id} value={s.id} disabled={s.stage_type === 'accepted' && !canAccept && !entry.has_active_deal}>{s.name}</option>)}
                        </select>
                      ) : (
                        <span className={styles.listRowStageStatic}>{stageName}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
          {filteredEntries.length === 0 && (
            <div className={styles.emptyBoard} style={{ padding: '3rem' }}>{filtering ? 'No deals match your filters.' : 'No submissions yet.'}</div>
          )}
        </div>
      )}

      {/* Stage questions modal (move-in capture + admin edit) */}
      {answerModal && (
        <div className={`${styles.overlay} ${styles.overlayTop}`} onMouseDown={(e) => e.target === e.currentTarget && !answerPending && setAnswerModal(null)}>
          <div className={styles.modal} onMouseDown={(e) => e.stopPropagation()}>
            <div className={styles.modalTitle}>{answerModal.stageName}</div>
            <p style={{ fontSize: '0.875rem', color: 'var(--color-muted)', marginTop: '-1rem', marginBottom: '1.25rem', lineHeight: 1.55 }}>
              {answerModal.mode === 'move'
                ? 'Answer the following to move this entry into the stage.'
                : 'Update the recorded answers for this stage.'}
            </p>
            {answerModal.questions.map((q) => (
              <div key={q.id} className={styles.field} style={{ marginBottom: '0.75rem' }}>
                {q.field_type === 'boolean' ? (
                  <label className={styles.questionReqToggle} style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0, fontSize: '0.875rem', color: 'var(--color-text)' }}>
                    <input
                      type="checkbox"
                      checked={(answerValues[q.id] ?? 'false') === 'true'}
                      onChange={(e) => setAnswerValues((prev) => ({ ...prev, [q.id]: e.target.checked ? 'true' : 'false' }))}
                    />
                    {q.label}
                    {q.required && <span style={{ color: 'var(--color-primary)' }}> *</span>}
                  </label>
                ) : (
                  <>
                    <label className={styles.label}>
                      {q.label}
                      {q.required && <span style={{ color: 'var(--color-primary)' }}> *</span>}
                      <span style={{ fontWeight: 400, marginLeft: '0.375rem', textTransform: 'none', letterSpacing: 0, fontSize: '0.7rem', color: 'var(--color-muted)' }}>
                        {q.field_type === 'percentage' ? '%' : q.field_type === 'numeric' ? 'number' : q.field_type === 'url' ? 'https://…' : ''}
                      </span>
                    </label>
                    <input
                      className={styles.input}
                      type={inputTypeFor(q.field_type)}
                      value={answerValues[q.id] ?? ''}
                      onChange={(e) => setAnswerValues((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder={q.field_type === 'url' ? 'https://' : q.field_type === 'percentage' ? '0–100' : ''}
                      required={q.required}
                    />
                  </>
                )}
              </div>
            ))}
            {answerError && <p className={styles.errorMsg}>{answerError}</p>}
            <div className={styles.modalActions}>
              <button className={styles.cancelBtn} onClick={() => setAnswerModal(null)} disabled={answerPending}>Cancel</button>
              <button className={styles.submitBtn} onClick={handleConfirmAnswers} disabled={answerPending}>
                {answerPending ? 'Saving…' : answerModal.mode === 'move' ? 'Save & Move →' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Acceptance modal */}
      {acceptancePending && (() => {
        const entry = entries.find((e) => e.id === acceptancePending.entryId)
        return (
          <div className={`${styles.overlay} ${styles.overlayTop}`} onMouseDown={(e) => e.target === e.currentTarget && setAcceptancePending(null)}>
            <div className={`${styles.modal} ${styles.acceptModal}`} onMouseDown={(e) => e.stopPropagation()}>
              <div className={styles.modalTitle}>Accept Deal</div>
              <p style={{ fontSize: '0.875rem', color: 'var(--color-muted)', marginTop: '-1rem', marginBottom: '1.25rem', lineHeight: 1.55 }}>
                Moving <strong style={{ color: 'var(--color-text)' }}>{entry?.title ?? 'this deal'}</strong> to Active Deals.
                Select the categories it belongs to and fill in any data fields.
              </p>

              {acceptCategoriesLoaded && acceptCategories.length === 0 && (
                <p style={{ fontSize: '0.8125rem', color: 'var(--color-muted)', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.75rem 1rem', marginBottom: '1.25rem', lineHeight: 1.5 }}>
                  No categories set up yet. You can still accept this deal — an admin can create categories under Admin → Categories.
                </p>
              )}

              {acceptCategories.length > 0 && (
                <div className={styles.field}>
                  <label className={styles.label}>Categories <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(select all that apply)</span></label>
                  <div className={styles.categoryCheckList}>
                    {acceptCategories.map((cat) => (
                      <label key={cat.id} className={styles.categoryCheckRow}>
                        <input
                          type="checkbox"
                          checked={selectedCategoryIds.includes(cat.id)}
                          onChange={(e) => {
                            setSelectedCategoryIds((prev) =>
                              e.target.checked ? [...prev, cat.id] : prev.filter((id) => id !== cat.id)
                            )
                          }}
                        />
                        <span className={styles.catCheckDot} style={{ background: cat.color }} />
                        <span>{cat.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Fields for each selected category */}
              {selectedCategoryIds.map((catId) => {
                const cat = acceptCategories.find((c) => c.id === catId)
                if (!cat || cat.fields.length === 0) return null
                return (
                  <div key={catId} className={styles.acceptFieldGroup}>
                    <div className={styles.acceptFieldGroupLabel} style={{ color: cat.color }}>
                      {cat.name}
                    </div>
                    {cat.fields.map((field) => (
                      <div key={field.id} className={styles.field} style={{ marginBottom: '0.75rem' }}>
                        <label className={styles.label}>
                          {field.label}
                          {field.required && <span style={{ color: 'var(--color-primary)' }}> *</span>}
                          <span style={{ fontWeight: 400, marginLeft: '0.375rem', textTransform: 'none', letterSpacing: 0, fontSize: '0.7rem', color: 'var(--color-muted)' }}>
                            {field.field_type === 'percentage' ? '%' : field.field_type === 'numeric' ? 'number' : field.field_type === 'url' ? 'https://…' : ''}
                          </span>
                        </label>
                        <input
                          className={styles.input}
                          type={field.field_type === 'numeric' || field.field_type === 'percentage' ? 'number' : field.field_type === 'url' ? 'url' : 'text'}
                          value={acceptFieldValues[catId]?.[field.id] ?? ''}
                          onChange={(e) => setAcceptFieldValues((prev) => ({
                            ...prev,
                            [catId]: { ...(prev[catId] ?? {}), [field.id]: e.target.value },
                          }))}
                          placeholder={field.field_type === 'url' ? 'https://' : field.field_type === 'percentage' ? '0–100' : ''}
                          required={field.required}
                        />
                      </div>
                    ))}
                  </div>
                )
              })}

              {acceptError && <p className={styles.errorMsg}>{acceptError}</p>}

              <div className={styles.modalActions}>
                <button className={styles.cancelBtn} onClick={() => setAcceptancePending(null)}>Cancel</button>
                <button className={styles.acceptConfirmBtn} onClick={handleConfirmAcceptance}>
                  Accept Deal →
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Stage modal */}
      {showStageModal && (
        <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && setShowStageModal(false)}>
          <div className={styles.modal} onMouseDown={(e) => e.stopPropagation()}>
            <div className={styles.modalTitle}>{editingSystemStage ? `${editStage!.name}: automatic tasks` : editStage ? 'Edit Stage' : 'Add Stage'}</div>
            <form onSubmit={handleSaveStage}>
              {!editingSystemStage && <>
              <div className={styles.field}>
                <label className={styles.label}>Stage Name *</label>
                <input className={styles.input} value={stageName} onChange={(e) => setStageName(e.target.value)} required autoFocus placeholder="e.g. In Review" />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Colour</label>
                <div className={styles.colorRow}>
                  {STAGE_COLORS.map((c) => (
                    <button type="button" key={c} className={`${styles.colorSwatch} ${stageColor === c ? styles.colorSwatchActive : ''}`} style={{ background: c }} onClick={() => setStageColor(c)} />
                  ))}
                </div>
              </div>
              <div className={styles.field}>
                <label className={styles.label}>
                  Stage Questions <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'var(--color-muted)' }}>(asked when an entry is moved into this stage)</span>
                </label>
                {stageQuestions.length > 0 && (
                  <div className={styles.questionDraftList}>
                    {stageQuestions.map((q) => (
                      <div key={q.key} className={styles.questionDraftRow}>
                        <input
                          className={styles.input}
                          value={q.label}
                          onChange={(e) => setQuestionDraft(q.key, { label: e.target.value })}
                          placeholder="Question label…"
                        />
                        <select
                          className={styles.select}
                          value={q.field_type}
                          onChange={(e) => setQuestionDraft(q.key, { field_type: e.target.value as StageQuestionFieldType })}
                        >
                          {(Object.keys(QUESTION_TYPE_LABELS) as StageQuestionFieldType[]).map((t) => (
                            <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>
                          ))}
                        </select>
                        <label className={styles.questionReqToggle} title="Required">
                          <input type="checkbox" checked={q.required} onChange={(e) => setQuestionDraft(q.key, { required: e.target.checked })} />
                          Req
                        </label>
                        <button type="button" className={styles.questionRemoveBtn} onClick={() => removeQuestionDraft(q.key)} title="Remove">×</button>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" className={styles.addQuestionBtn} onClick={addQuestionDraft}>+ Add question</button>
              </div>
              </>}
              <div className={styles.field}>
                <label className={styles.label}>
                  Automatic Tasks <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'var(--color-muted)' }}>(raised when an entry enters this stage, closed when it leaves)</span>
                </label>
                {stageTasks.length > 0 && (
                  <div className={styles.questionDraftList}>
                    {stageTasks.map((t) => (
                      <div key={t.key} className={styles.taskDraftRow}>
                        <input
                          className={`${styles.input} ${styles.taskDraftTitle}`}
                          value={t.title}
                          onChange={(e) => setTaskDraft(t.key, { title: e.target.value })}
                          placeholder="e.g. Schedule an intro call with {name}"
                        />
                        <div className={styles.taskDraftWho}>
                          <select className={`${styles.select} ${styles.taskDraftSelect}`} value={t.assign_to} onChange={(e) => setTaskDraft(t.key, { assign_to: e.target.value as TaskDraft['assign_to'] })}>
                            {(Object.keys(ASSIGN_LABELS) as TaskDraft['assign_to'][]).map((a) => <option key={a} value={a}>{ASSIGN_LABELS[a]}</option>)}
                          </select>
                          {t.assign_to === 'user' && (
                            <select className={`${styles.select} ${styles.taskDraftSelect}`} value={t.user_id ?? ''} onChange={(e) => setTaskDraft(t.key, { user_id: e.target.value || null })}>
                              <option value="">Pick a person…</option>
                              {teamMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                            </select>
                          )}
                        </div>
                        <div className={styles.taskDraftWhen}>
                          <label className={styles.taskDraftDue}>
                            Due in
                            <input type="number" min={0} max={365} className={styles.input} value={t.due_days}
                                   onChange={(e) => setTaskDraft(t.key, { due_days: Number(e.target.value) || 0 })} />
                            days
                          </label>
                          <select className={`${styles.select} ${styles.taskDraftSelect}`} value={t.priority} onChange={(e) => setTaskDraft(t.key, { priority: e.target.value as TaskDraft['priority'] })}>
                            <option value="High">High</option>
                            <option value="Medium">Medium</option>
                            <option value="Low">Low</option>
                          </select>
                          <button type="button" className={`${styles.questionRemoveBtn} ${styles.taskDraftRemove}`} onClick={() => removeTaskDraft(t.key)} title="Remove">×</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" className={styles.addQuestionBtn} onClick={addTaskDraft}>+ Add automatic task</button>
                <p className={styles.taskDraftHint}>
                  Write <code>{'{name}'}</code> where the entry’s name should go; otherwise the task is titled “Entry name: your task”.
                  Tasks for the entry’s assignees wait unassigned until someone is assigned.
                </p>
              </div>
              {stageError && <p className={styles.errorMsg}>{stageError}</p>}
              <div className={styles.modalActions}>
                {editStage && !editingSystemStage && (
                  <button type="button" className={styles.deleteBtn} onClick={() => { setShowStageModal(false); handleDeleteStage(editStage) }}>Delete Stage</button>
                )}
                <button type="button" className={styles.cancelBtn} onClick={() => setShowStageModal(false)}>Cancel</button>
                <button type="submit" className={styles.submitBtn} disabled={stageIsPending}>{stageIsPending ? 'Saving…' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Entry detail modal */}
      {selectedEntry && (
        <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && setSelectedEntry(null)}>
          <div className={`${styles.modal} ${styles.entryModal}`} onMouseDown={(e) => e.stopPropagation()}>
            <div className={styles.modalTitle}>{selectedEntry.title || 'Submission'}</div>

            {/* Submitter + link info */}
            <div className={styles.entryMeta2}>
              {selectedEntry.submitter_name && <span className={styles.metaChip}>{selectedEntry.submitter_name}</span>}
              {selectedEntry.submitter_email && <span className={styles.metaChip}>{selectedEntry.submitter_email}</span>}
              <span className={styles.metaChip}>{new Date(selectedEntry.submitted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              {!selectedEntry.link_creator?.name && selectedEntry.form_link_label && (
                <span className={styles.metaChipAccent}>via {selectedEntry.form_link_label}</span>
              )}
              {(selectedEntry.flags ?? []).map((f) => <span key={f} className={styles.entryFlag}>{f}</span>)}
              {selectedEntry.link_creator?.name && (
                <span className={styles.metaChipAccent}>
                  via {selectedEntry.link_creator.name}&apos;s link
                  {selectedEntry.form_link_label ? ` · "${selectedEntry.form_link_label}"` : ''}
                </span>
              )}
            </div>

            {/* Where it is in the process: every stage in order, Rejected off to the side. */}
            {(() => {
              const path = sortedStages.filter((s) => s.stage_type !== 'rejected')
              const at = path.findIndex((s) => s.id === selectedEntry.stage_id)
              const isRejected = !!selectedEntry.stage_id && rejectedStageIds.has(selectedEntry.stage_id)
              const next = isRejected ? null : path[at + 1] ?? null
              return (
                <div className={styles.processBlock}>
                  <PhaseBar
                    stage={(selectedEntry.stage_id ?? '') as ProjectStage}
                    variant="detailed"
                    steps={path.map((s) => ({ key: s.id, label: s.name }))}
                  />
                  <div className={styles.processFoot}>
                    <span className={styles.processNow}>
                      {isRejected ? 'Rejected' : at >= 0 ? `Step ${at + 1} of ${path.length}: ${path[at].name}` : 'Not in a stage yet'}
                    </span>
                    {next && canWork && (next.stage_type !== 'accepted' || canAccept) && (
                      <button
                        type="button"
                        className={styles.nextStageBtn}
                        onClick={() => handleMoveEntry(selectedEntry.id, next.id)}
                      >
                        Move to {next.name} →
                      </button>
                    )}
                  </div>
                  {(next?.tasks?.length ?? 0) > 0 && (
                    <div className={styles.processHint}>
                      Moving on raises: {next!.tasks!.map((t) => t.title.replace('{name}', selectedEntry.title ?? 'this entry')).join(' · ')}
                    </div>
                  )}
                </div>
              )
            })()}

            {selectedTasks.length > 0 && (
              <div className={styles.field}>
                <label className={styles.label}>Tasks</label>
                <ul className={styles.entryTaskList}>
                  {selectedTasks.map((t) => (
                    <li key={t.id} className={t.status === 'Done' ? styles.entryTaskDone : undefined}>
                      <span className={styles.entryTaskBox} aria-hidden="true">{t.status === 'Done' ? '✓' : ''}</span>
                      <Link href={`/tasks?open=${t.id}`} className={styles.entryTaskTitle}>{t.title}</Link>
                      {t.assignee
                        ? <Avatar name={t.assignee.name} photoUrl={t.assignee.photo_url} size="xs" />
                        : <span className={styles.entryTaskUnassigned} title="Waiting for someone to be assigned to the entry">Unassigned</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Rejection reason (if rejected) */}
            {selectedEntry.rejection_reason && (
              <div className={styles.rejectionReasonBox}>
                <span className={styles.rejectionReasonLabel}>Rejection reason</span>
                <span className={styles.rejectionReasonText}>{selectedEntry.rejection_reason}</span>
              </div>
            )}
            {canWork && selectedEntry.submitter_email && selectedEntry.stage_id && rejectedStageIds.has(selectedEntry.stage_id) && (
              <button type="button" className={`${styles.formsBtn} ${styles.emailBtn}`} onClick={() => setEmailEntryId(selectedEntry.id)}>Write the rejection email</button>
            )}

            {/* Who is on it */}
            <div className={styles.field}>
              <label className={styles.label}>Assigned To</label>
              <div className={styles.assigneeChips}>
                {(selectedEntry.assignees ?? []).map((a) => (
                  <span key={a.user_id} className={styles.assigneeChip}>
                    <Avatar name={a.name} photoUrl={a.photo_url} size="xs" />
                    {a.name}
                    {canWork && <button className={styles.assigneeChipRemove} onClick={() => handleRemoveAssignee(selectedEntry.id, a.user_id)} aria-label={`Remove ${a.name}`}>×</button>}
                  </span>
                ))}
                {canWork
                  ? <button type="button" className={styles.selfAssignBtn} onClick={() => setAssignFor({ entryId: selectedEntry.id })}>+ Assign</button>
                  : (selectedEntry.assignees ?? []).length === 0 && <span className={styles.entryMeta}>Nobody yet</span>}
              </div>
            </div>

            {/* Stage */}
            <div className={styles.field}>
              <label className={styles.label}>Stage</label>
              {canWork ? (
                <select
                  className={styles.select}
                  value={selectedEntry.stage_id ?? ''}
                  onChange={(e) => handleMoveEntry(selectedEntry.id, e.target.value || null)}
                >
                  <option value="">Unsorted</option>
                  {sortedStages.map((s) => <option key={s.id} value={s.id} disabled={s.stage_type === 'accepted' && !canAccept && !selectedEntry.has_active_deal}>{s.name}</option>)}
                </select>
              ) : (
                <div className={styles.input} style={{ color: 'var(--color-muted)', cursor: 'default', userSelect: 'none' }}>
                  {sortedStages.find((s) => s.id === selectedEntry.stage_id)?.name ?? 'Unsorted'}
                </div>
              )}
            </div>

            {/* Company profile link */}
            <div className={styles.field}>
              <label className={styles.label}>Company profile</label>
              <select
                className={styles.select}
                value={selectedEntry.company_id ?? ''}
                onChange={(e) => handleLinkCompany(selectedEntry.id, e.target.value || null)}
                disabled={!canAccept}
              >
                <option value="">Not linked</option>
                {companyOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {selectedEntry.company_id && (
                <a href={`/companies/${selectedEntry.company_id}`} style={{ fontSize: '0.75rem', color: 'var(--color-primary)', display: 'inline-block', marginTop: '0.35rem' }}>View profile ↗</a>
              )}
            </div>

            {/* Stage inputs */}
            {selectedStageAnswers.length > 0 && (() => {
              const groups: Array<{ stage_id: string; stage_name: string; items: StageAnswerView[] }> = []
              for (const a of selectedStageAnswers) {
                let g = groups.find((x) => x.stage_id === a.stage_id)
                if (!g) { g = { stage_id: a.stage_id, stage_name: a.stage_name, items: [] }; groups.push(g) }
                g.items.push(a)
              }
              return (
                <div className={styles.answersSection}>
                  <div className={styles.label}>Stage Inputs</div>
                  <div className={styles.answersList}>
                    {groups.map((g) => (
                      <div key={g.stage_id} className={styles.stageAnswerGroup}>
                        <div className={styles.stageAnswerGroupHead}>
                          <span className={styles.stageAnswerGroupName}>{g.stage_name}</span>
                          {canManage && (
                            <button type="button" className={styles.stageAnswerEditBtn} onClick={() => openEditAnswers(g.stage_id, g.stage_name)}>Edit</button>
                          )}
                        </div>
                        {g.items.map((a) => (
                          <div key={a.question_id} className={styles.answerItem}>
                            <div className={styles.answerQ}>{a.label}</div>
                            <div className={styles.answerA}>{a.value ? formatStageValue(a.value, a.field_type) : <em style={{ opacity: 0.5 }}>No answer</em>}</div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}

            {/* Q&A */}
            <div className={styles.answersSection}>
              <div className={styles.label}>Responses</div>
              {answersLoading ? (
                <div className={styles.answersLoading}>Loading…</div>
              ) : selectedAnswers.length === 0 ? (
                <div className={styles.answersEmpty}>No answers recorded.</div>
              ) : (
                <div className={styles.answersList}>
                  {selectedAnswers.map((a, i) => (
                    <div key={a.id} className={styles.answerItem}>
                      <div className={styles.answerQ}>{i + 1}. {a.node?.question_text ?? 'Question'}</div>
                      <div className={styles.answerA}>
                        {a.answer_text
                          ? linkify(a.answer_text).map((p, j) => p.href
                            ? <a key={j} href={p.href} target="_blank" rel="noopener noreferrer" className={styles.answerLink}>{p.text}</a>
                            : p.text)
                          : <em style={{ opacity: 0.5 }}>No answer</em>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.modalActions}>
              {canManage && <button type="button" className={styles.deleteBtn} onClick={() => handleDeleteEntry(selectedEntry.id)}>Delete</button>}
              <button type="button" className={styles.submitBtn} onClick={() => setSelectedEntry(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Forms modal */}
      {showFormsModal && (
        <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && setShowFormsModal(false)}>
          <div className={styles.modal} onMouseDown={(e) => e.stopPropagation()}>
            <div className={styles.modalTitle}>Linked Forms</div>
            <div className={styles.label} style={{ marginBottom: '0.5rem' }}>Sending submissions here</div>
            {linkedForms.length === 0 ? (
              <p className={styles.formsEmpty}>No forms linked yet.</p>
            ) : (
              <div className={styles.formsList}>
                {linkedForms.map((f) => (
                  <div key={f.id} className={styles.formsRow}>
                    <div className={styles.formsRowInfo}>
                      <span className={styles.formsRowTitle}>{f.title}</span>
                      <span className={`${styles.formsBadgeInline} ${f.published ? styles.formsBadgePublished : styles.formsBadgeDraft}`}>{f.published ? 'Published' : 'Draft'}</span>
                    </div>
                    <button className={styles.formsUnlinkBtn} onClick={() => handleUnlinkForm(f.id)} disabled={formsLinkPending}>Unlink</button>
                  </div>
                ))}
              </div>
            )}
            {forms.filter((f) => f.pipeline_id === null).length > 0 && (
              <>
                <div className={styles.label} style={{ marginTop: '1.25rem', marginBottom: '0.5rem' }}>Link a form</div>
                <div className={styles.formsList}>
                  {forms.filter((f) => f.pipeline_id === null).map((f) => (
                    <div key={f.id} className={styles.formsRow}>
                      <div className={styles.formsRowInfo}>
                        <span className={styles.formsRowTitle}>{f.title}</span>
                        <span className={`${styles.formsBadgeInline} ${f.published ? styles.formsBadgePublished : styles.formsBadgeDraft}`}>{f.published ? 'Published' : 'Draft'}</span>
                      </div>
                      <button className={styles.formsLinkBtn} onClick={() => handleLinkForm(f.id)} disabled={formsLinkPending}>Link</button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {unlinkableForms.length > 0 && (
              <>
                <div className={styles.label} style={{ marginTop: '1.25rem', marginBottom: '0.5rem', opacity: 0.6 }}>Linked to another pipeline</div>
                <div className={styles.formsList}>
                  {unlinkableForms.map((f) => (
                    <div key={f.id} className={styles.formsRow} style={{ opacity: 0.5 }}>
                      <span className={styles.formsRowTitle}>{f.title}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className={styles.modalActions}>
              <button className={styles.submitBtn} onClick={() => setShowFormsModal(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
      {assignFor && assignEntry && (
        <AssignDialog
          title={assignEntry.title || 'this entry'}
          assigned={(assignEntry.assignees ?? []).map((a) => a.user_id)}
          people={teamMembers}
          meId={currentUserId}
          movingTo={assignFor.moveTo ? pipeline.stages.find((s) => s.id === assignFor.moveTo)?.name : null}
          onAdd={(userId) => {
            handleAddAssignee(assignFor.entryId, userId)
            if (assignFor.moveTo) {
              setAssignFor(null)
              handleMoveEntry(assignFor.entryId, assignFor.moveTo, true)
            }
          }}
          onRemove={(userId) => handleRemoveAssignee(assignFor.entryId, userId)}
          onClose={() => setAssignFor(null)}
        />
      )}
      {rejectEntryRow && (
        <RejectDialog
          key={rejectEntryRow.id}
          entry={rejectEntryRow}
          pipeline={pipeline}
          sender={currentUserName}
          senderEmail={currentUserEmail}
          organisation={organisation}
          emailOnly={!rejectionPending}
          onReject={handleConfirmRejection}
          onClose={() => { setRejectionPending(null); setEmailEntryId(null) }}
        />
      )}
      {showTemplate && (
        <RejectionTemplateDialog
          pipeline={pipeline}
          onSaved={(subject, body) => setPipeline((p) => ({ ...p, rejection_email_subject: subject, rejection_email_body: body }))}
          onClose={() => setShowTemplate(false)}
        />
      )}
    </div>
  )
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

/** Who is on it, and the way to change that. */
function AssignButton({ entry, canWork, onAssign }: { entry: PipelineEntry; canWork: boolean; onAssign: () => void }) {
  const people = entry.assignees ?? []
  const names = people.map((a) => a.name).join(', ')
  const faces = (
    <>
      {people.slice(0, 3).map((a) => <Avatar key={a.user_id} name={a.name} photoUrl={a.photo_url} size="xs" />)}
      <span className={styles.assignName}>{people.length === 1 ? people[0].name.split(' ')[0] : `${people.length} people`}</span>
    </>
  )
  if (!canWork) return people.length > 0 ? <span className={styles.assignStatic} title={names}>{faces}</span> : null
  return (
    <button type="button" className={people.length > 0 ? styles.assignBtn : `${styles.assignBtn} ${styles.assignBtnEmpty}`}
            title={people.length > 0 ? `${names}. Click to change` : undefined}
            onClick={(e) => { e.stopPropagation(); onAssign() }}>
      {people.length > 0 ? faces : '+ Assign'}
    </button>
  )
}

function EntryCard({ entry, isNew, isDragging, canWork, stages, onAssign, onMove, onDragStart, onDragEnd, onClick }: {
  entry: PipelineEntry
  isNew: boolean
  isDragging: boolean
  canWork: boolean
  stages: PipelineStage[]
  onAssign: () => void
  onMove: (stageId: string) => void
  onDragStart: () => void
  onDragEnd: () => void
  onClick: () => void
}) {
  return (
    <div
      className={`${styles.entryCard} ${canWork ? '' : styles.entryCardStill} ${isDragging ? styles.entryCardDragging : ''}`}
      draggable={canWork}
      onDragStart={canWork ? onDragStart : undefined}
      onDragEnd={canWork ? onDragEnd : undefined}
      onClick={onClick}
    >
      <div className={styles.entryTitle}>{entry.title || 'Untitled submission'}{isNew && <span className={styles.newTag}>New</span>}</div>
      <div className={styles.entryMeta}>{[entry.submitter_name, shortDate(entry.submitted_at)].filter(Boolean).join(' · ')}</div>
      {entry.form_link_label && <div className={styles.entryLinkLabel}>{entry.form_link_label}</div>}
      {(entry.flags ?? []).map((f) => <div key={f} className={styles.entryFlag}>{f}</div>)}
      {(canWork || (entry.assignees ?? []).length > 0) && (
        <div className={styles.cardFoot}>
          <AssignButton entry={entry} canWork={canWork} onAssign={onAssign} />
          {canWork && (
            <select className={styles.moveSelect} value="" aria-label={`Move ${entry.title || 'this entry'} to another stage`}
                    onClick={(e) => e.stopPropagation()} onChange={(e) => { if (e.target.value) onMove(e.target.value) }}>
              <option value="">Move to</option>
              {stages.filter((s) => s.id !== entry.stage_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
      )}
    </div>
  )
}
