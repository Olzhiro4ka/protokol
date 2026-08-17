import { useEffect, useState } from 'react'
import type { DuplicateOptions } from '@shared/types'
import { withCount } from '@shared/plural'
import { Button, ErrorNote, Loading } from './ui'
import { useAsync } from '../hooks/useAsync'
import { api } from '../api'

/**
 * Создание протокола по образцу. Перед созданием видно, что именно возьмётся
 * и сколько этого: копия делается один раз, а разбирать лишнее потом – руками.
 *
 * Тексты СЛУШАЛИ и РЕШИЛИ по умолчанию не копируются: новое совещание
 * начинается с чистого листа, повторяется только его устройство.
 */

const DEFAULTS: DuplicateOptions = {
  participants: true,
  agendaTitles: true,
  agendaTexts: false,
  openTasks: false
}

export function DuplicateDialog({
  protocolId,
  title,
  onCreated,
  onClose
}: {
  protocolId: string
  /** Как назвать образец: «№ 5/ГД от 12.03.2026». */
  title: string
  onCreated: (createdId: string) => void
  onClose: () => void
}): JSX.Element {
  const counts = useAsync(() => api.protocols.duplicateCounts(protocolId), [protocolId])
  const [options, setOptions] = useState<DuplicateOptions>(DEFAULTS)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; hint: string } | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const create = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      onCreated(await api.protocols.duplicate(protocolId, options))
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : String(error),
        hint: 'Образец остался без изменений.'
      })
    } finally {
      setBusy(false)
    }
  }

  const data = counts.data
  const rows: { key: keyof DuplicateOptions; label: string; hint: string }[] = [
    {
      key: 'participants',
      label: `Состав: ${withCount(data?.participants ?? 0, 'участник', 'участника', 'участников')}`,
      hint: 'Должности берутся из справочника, сегодняшние.'
    },
    {
      key: 'agendaTitles',
      label: `Заголовки вопросов: ${withCount(data?.agenda ?? 0, 'вопрос', 'вопроса', 'вопросов')}`,
      hint: 'Сама повестка, без текстов.'
    },
    {
      key: 'agendaTexts',
      label: 'Тексты СЛУШАЛИ и РЕШИЛИ',
      hint: 'Обычно их набирают заново, поэтому по умолчанию они пустые.'
    },
    {
      key: 'openTasks',
      label: `Повестка из невыполненных поручений: ${withCount(
        data?.openTasks ?? 0,
        'поручение',
        'поручения',
        'поручений'
      )}`,
      hint: 'Добавит вопросы «О ходе исполнения поручения ...» со ссылкой на образец.'
    }
  ]

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'var(--overlay)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="duplicate-dialog-title"
        className="flex max-h-full w-[560px] flex-col border border-line-strong bg-surface shadow-pop"
      >
        <header className="border-b border-line px-4 py-3">
          <h2 id="duplicate-dialog-title" className="text-[15px] font-semibold">
            Создать по образцу
          </h2>
          <p className="mt-1 text-[12px] leading-[17px] text-ink-2">
            Образец – протокол {title}. Он останется без изменений, включая должности участников.
          </p>
        </header>

        <div className="scroll-y flex flex-col gap-2 p-4">
          {counts.loading && <Loading what="Считаем, что можно взять" />}
          {counts.error && <ErrorNote error={counts.error.message} hint={counts.error.hint} />}
          {failure && <ErrorNote error={failure.message} hint={failure.hint} />}

          {data &&
            rows.map((row) => (
              <label
                key={row.key}
                className="flex items-start gap-[10px] border border-line bg-paper px-[10px] py-2"
              >
                <input
                  type="checkbox"
                  className="mt-[3px]"
                  checked={options[row.key]}
                  onChange={(event) => setOptions({ ...options, [row.key]: event.target.checked })}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <span className="text-[13px] leading-[18px]">{row.label}</span>
                  <span className="text-[11px] leading-[15px] text-ink-3">{row.hint}</span>
                </span>
              </label>
            ))}
        </div>

        <footer className="mt-auto flex gap-2 border-t border-line px-4 py-3">
          <Button variant="primary" disabled={busy || !data} onClick={() => void create()}>
            Создать по образцу
          </Button>
          <Button onClick={onClose} disabled={busy}>
            Отмена
          </Button>
        </footer>
      </div>
    </div>
  )
}
