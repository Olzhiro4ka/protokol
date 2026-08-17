import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import type {
  DocumentFormat,
  Organization,
  Participant,
  Person,
  PrintKind,
  ProtocolFull,
  TaskRow
} from '@shared/types'
import { DocumentSheet } from '../../components/DocumentSheet'
import { ExtractSheet } from '../../components/ExtractSheet'
import { TaskSummarySheet } from '../../components/TaskSummarySheet'
import { DEFAULT_DOCUMENT_FORMAT } from '../../stores/app'
import { api } from '../../api'

/**
 * Лист документа без интерфейса: этот маршрут открывается в скрытом окне,
 * из которого main делает PDF и системную печать. На экране приложения он не
 * показывается никогда.
 *
 * Окно само сообщает main, что документ разложен по страницам: до этого
 * печатать нельзя, в файл попадёт первый, ещё не разбитый кадр.
 */

type Content =
  | { kind: 'protocol'; protocol: ProtocolFull }
  | { kind: 'extract'; protocol: ProtocolFull; participant: Participant }
  | {
      kind: 'tasks'
      tasks: TaskRow[]
      organization: Organization
      person: Person | null
      periodFrom: string | null
      periodTo: string | null
    }

export function PrintPage(): JSX.Element {
  const { id } = useParams<{ id: string }>()
  const [params] = useSearchParams()
  const kind = (params.get('kind') as PrintKind | null) ?? 'protocol'
  const token = params.get('token') ?? ''
  const personId = params.get('personId') ?? ''
  const periodFrom = params.get('from') ?? ''
  const periodTo = params.get('to') ?? ''

  const [format, setFormat] = useState<DocumentFormat>(DEFAULT_DOCUMENT_FORMAT)
  const [content, setContent] = useState<Content | null>(null)
  const [failure, setFailure] = useState<string>('')
  const told = useRef(false)

  // Лист печатается только на белой бумаге: тёмная тема к принтеру отношения
  // не имеет. Разметка окна тоже другая – документ идёт обычным потоком.
  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-print', '1')
    document.documentElement.setAttribute('data-theme', 'light')
  }, [])

  /** Главному процессу: лист готов, можно печатать. Ровно один раз. */
  const tellReady = useCallback(() => {
    if (told.current || !token) return
    told.current = true
    // Шрифты меняют высоту строки, поэтому сначала они, потом печать.
    void document.fonts.ready.then(() => api.print.ready(token)).catch(() => undefined)
  }, [token])

  useEffect(() => {
    let cancelled = false

    const load = async (): Promise<void> => {
      const settings = await api.settings.get()
      if (cancelled) return
      setFormat(settings.document)

      if (kind === 'tasks') {
        const [tasks, person] = await Promise.all([
          api.tasks.list({
            assigneeId: personId || null,
            dueFrom: periodFrom || null,
            dueTo: periodTo || null
          }),
          personId ? api.people.get(personId) : Promise.resolve(null)
        ])
        if (cancelled) return
        setContent({
          kind: 'tasks',
          tasks,
          organization: settings.organization,
          person,
          periodFrom: periodFrom || null,
          periodTo: periodTo || null
        })
        return
      }

      const protocol = id ? await api.protocols.get(id) : null
      if (cancelled) return
      if (!protocol) throw new Error('Протокол не найден, возможно он удалён')

      if (kind === 'extract') {
        const participant = protocol.participants.find(
          (person) => person.personId === personId || person.id === personId
        )
        if (!participant) {
          throw new Error('Этот человек не значится участником протокола')
        }
        setContent({ kind: 'extract', protocol, participant })
        return
      }

      setContent({ kind: 'protocol', protocol })
    }

    void load().catch((error: unknown) => {
      if (cancelled) return
      setFailure(error instanceof Error ? error.message : String(error))
      // Даже с ошибкой окно обязано ответить: иначе печать молча ждёт таймаута.
      tellReady()
    })

    return () => {
      cancelled = true
    }
  }, [id, kind, personId, periodFrom, periodTo, tellReady])

  if (failure) {
    return (
      <div className="p-page-pad font-doc text-[14px] leading-doc text-ink">
        Документ не удалось подготовить к печати. {failure}
      </div>
    )
  }

  if (!content) return <div aria-hidden />

  if (content.kind === 'protocol') {
    return (
      <DocumentSheet
        protocol={content.protocol}
        participants={content.protocol.participants}
        agenda={content.protocol.agenda}
        tasks={content.protocol.tasks}
        format={format}
        variant="print"
        onReady={tellReady}
      />
    )
  }

  if (content.kind === 'extract') {
    return (
      <ExtractSheet
        protocol={content.protocol}
        participant={content.participant}
        format={format}
        variant="print"
        onReady={tellReady}
      />
    )
  }

  return (
    <TaskSummarySheet
      tasks={content.tasks}
      organization={content.organization}
      person={content.person}
      periodFrom={content.periodFrom}
      periodTo={content.periodTo}
      format={format}
      variant="print"
      onReady={tellReady}
    />
  )
}
