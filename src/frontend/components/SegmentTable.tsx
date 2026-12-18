import { useState, useRef } from 'react'
import { ChevronRight, Copy, Trash2, GripVertical, Undo2, Redo2, Scissors, X } from 'lucide-react'
import { useSegmentStore } from '../stores/segmentStore'
import { usePlayerStore } from '../stores/playerStore'
import { useVideoStore } from '../stores/videoStore'
import { useT } from '../i18n'
import type { Segment } from '@shared/types'

function fmtTime(s: number): string {
  const h  = Math.floor(s / 3600)
  const m  = Math.floor((s % 3600) / 60)
  const sc = (s % 60).toFixed(3)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${sc.padStart(6, '0')}`
  return `${m}:${sc.padStart(6, '0')}`
}

function fmtDur(s: number): string {
  if (s < 60) return `${s.toFixed(3)}s`
  const m = Math.floor(s / 60)
  return `${m}m ${(s % 60).toFixed(1)}s`
}

// ─── Row ──────────────────────────────────────────────────────────────────────

interface RowProps {
  segment: Segment
  index: number
  isSelected: boolean
  isDragOver: boolean
  onSelect: () => void
  onGoTo: () => void
  onDuplicate: () => void
  onRemove: () => void
  onDragStart: () => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: () => void
  onDragEnd: () => void
  onNameCommit: (name: string) => void
}

function SegmentRow({
  segment, index, isSelected, isDragOver,
  onSelect, onGoTo, onDuplicate, onRemove,
  onDragStart, onDragOver, onDrop, onDragEnd,
  onNameCommit,
}: RowProps) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  function startEdit() {
    setDraft(segment.name ?? t('segments.defaultName', { n: index + 1 }))
    setEditing(true)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  function commitEdit() {
    setEditing(false)
    const name = draft.trim() || segment.name || t('segments.defaultName', { n: index + 1 })
    onNameCommit(name)
  }

  const color = segment.color ?? '#7c3aed'
  const duration = segment.end - segment.start

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onClick={onSelect}
      className={[
        'group flex flex-col px-3 py-2 cursor-pointer select-none border-b border-border/40 transition-colors',
        isSelected ? 'bg-accent/60' : 'hover:bg-accent/30',
        isDragOver ? 'border-t-2 border-t-brand' : '',
      ].join(' ')}
    >
      <div className="flex items-center gap-1.5">
        {/* Drag handle */}
        <GripVertical
          className="w-3 h-3 text-muted-foreground/40 flex-shrink-0 cursor-grab active:cursor-grabbing"
        />

        {/* Index */}
        <span className="text-[10px] text-muted-foreground/60 w-4 text-right flex-shrink-0 tabular-nums">
          {index + 1}
        </span>

        {/* Color dot */}
        <div
          className="w-2 h-2 rounded-full flex-shrink-0"
          style={{ background: color }}
        />

        {/* Name (editable on double-click) */}
        {editing ? (
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitEdit()
              if (e.key === 'Escape') setEditing(false)
              e.stopPropagation()
            }}
            className="flex-1 min-w-0 text-xs bg-background border border-brand rounded px-1 py-0 outline-none"
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span
            className="flex-1 min-w-0 text-xs text-foreground truncate"
            onDoubleClick={(e) => { e.stopPropagation(); startEdit() }}
          >
            {segment.name || t('segments.defaultName', { n: index + 1 })}
          </span>
        )}

        {/* Action buttons — visible on hover / selected */}
        <div className={[
          'flex items-center gap-0.5 flex-shrink-0 transition-opacity',
          isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
        ].join(' ')}>
          <ActionBtn title={t('segments.goTo')} onClick={(e) => { e.stopPropagation(); onGoTo() }}>
            <ChevronRight className="w-3 h-3" />
          </ActionBtn>
          <ActionBtn title={t('segments.duplicate')} onClick={(e) => { e.stopPropagation(); onDuplicate() }}>
            <Copy className="w-3 h-3" />
          </ActionBtn>
          <ActionBtn title={t('segments.delete')} onClick={(e) => { e.stopPropagation(); onRemove() }} danger>
            <Trash2 className="w-3 h-3" />
          </ActionBtn>
        </div>
      </div>

      {/* Times */}
      <div className="ml-9 mt-0.5 flex items-baseline gap-1.5">
        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
          {fmtTime(segment.start)}
        </span>
        <span className="text-[10px] text-muted-foreground/40">→</span>
        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
          {fmtTime(segment.end)}
        </span>
        <span className="text-[10px] text-muted-foreground/50 ml-1">
          {fmtDur(duration)}
        </span>
      </div>
    </div>
  )
}

function ActionBtn({
  onClick,
  title,
  danger = false,
  children,
}: Readonly<{
  onClick: (e: React.MouseEvent) => void
  title: string
  danger?: boolean
  children: React.ReactNode
}>) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={[
        'w-5 h-5 rounded flex items-center justify-center transition-colors',
        danger
          ? 'text-muted-foreground/60 hover:text-red-400 hover:bg-red-400/10'
          : 'text-muted-foreground/60 hover:text-foreground hover:bg-accent',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function SegmentTable({ onClose }: Readonly<{ onClose?: () => void }>) {
  const t = useT()
  const segments         = useSegmentStore((s) => s.segments)
  const selectedId       = useSegmentStore((s) => s.selectedId)
  const canUndo          = useSegmentStore((s) => s._past.length > 0)
  const canRedo          = useSegmentStore((s) => s._future.length > 0)
  const selectSegment    = useSegmentStore((s) => s.selectSegment)
  const duplicateSegment = useSegmentStore((s) => s.duplicateSegment)
  const removeSegment    = useSegmentStore((s) => s.removeSegment)
  const reorderSegments  = useSegmentStore((s) => s.reorderSegments)
  const updateSegment    = useSegmentStore((s) => s.updateSegment)
  const splitAtTime      = useSegmentStore((s) => s.splitAtTime)
  const undo             = useSegmentStore((s) => s.undo)
  const redo             = useSegmentStore((s) => s.redo)

  const seekTo      = usePlayerStore((s) => s.seekTo)
  const currentTime = usePlayerStore((s) => s.currentTime)
  const fps         = useVideoStore((s) => s.file?.metadata?.fps ?? 30)

  const dragFromIdx = useRef<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)

  const selectedSeg = segments.find((s) => s.id === selectedId) ?? null
  const canSplit    = selectedSeg != null &&
    currentTime > selectedSeg.start &&
    currentTime < selectedSeg.end

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border flex-shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            {t('segments.title')}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">{segments.length}</span>
        </div>

        <div className="flex items-center gap-1">
          {/* Undo / Redo */}
          <button
            onClick={undo}
            disabled={!canUndo}
            title={t('segments.undo')}
            className="w-6 h-6 rounded flex items-center justify-center text-muted-foreground disabled:opacity-25 hover:bg-accent hover:text-foreground transition-colors"
          >
            <Undo2 className="w-3 h-3" />
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            title={t('segments.redo')}
            className="w-6 h-6 rounded flex items-center justify-center text-muted-foreground disabled:opacity-25 hover:bg-accent hover:text-foreground transition-colors"
          >
            <Redo2 className="w-3 h-3" />
          </button>

          {/* Split selected at playhead */}
          {canSplit && (
            <button
              onClick={() => splitAtTime(selectedId!, currentTime, fps)}
              title={t('segments.split')}
              className="w-6 h-6 rounded flex items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
            >
              <Scissors className="w-3 h-3" />
            </button>
          )}

          {/* Close panel */}
          {onClose && (
            <button
              onClick={onClose}
              title={t('header.hideSegments')}
              className="w-6 h-6 rounded flex items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground transition-colors ml-1"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Segment list */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {segments.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 px-4 py-6">
            <p className="text-xs text-muted-foreground text-center leading-relaxed">
              Press{' '}
              <kbd className="px-1 py-0.5 bg-accent rounded text-foreground font-mono text-[10px]">I</kbd>
              {' '}then{' '}
              <kbd className="px-1 py-0.5 bg-accent rounded text-foreground font-mono text-[10px]">O</kbd>
              {' '}to create a segment.
            </p>
          </div>
        ) : (
          <>
            {segments.map((seg, i) => (
              <SegmentRow
                key={seg.id}
                segment={seg}
                index={i}
                isSelected={seg.id === selectedId}
                isDragOver={dragOverIdx === i}
                onSelect={() => selectSegment(seg.id)}
                onGoTo={() => seekTo(seg.start)}
                onDuplicate={() => duplicateSegment(seg.id)}
                onRemove={() => removeSegment(seg.id)}
                onDragStart={() => { dragFromIdx.current = i }}
                onDragOver={(e) => { e.preventDefault(); setDragOverIdx(i) }}
                onDrop={() => {
                  if (dragFromIdx.current != null) {
                    reorderSegments(dragFromIdx.current, i)
                  }
                  dragFromIdx.current = null
                  setDragOverIdx(null)
                }}
                onDragEnd={() => { dragFromIdx.current = null; setDragOverIdx(null) }}
                onNameCommit={(name) => updateSegment(seg.id, { name })}
              />
            ))}

          </>
        )}
      </div>
    </div>
  )
}
