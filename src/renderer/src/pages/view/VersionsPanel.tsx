import { useEffect, useMemo, useState } from 'react'
import type { DocumentFormat, ProtocolVersion, ProtocolVersionDetail } from '@shared/types'
import { VERSION_REASON_LABEL } from '@shared/types'
import { formatStamp } from '@shared/dates'
import { withCount } from '@shared/plural'
import { DocumentSheet } from '../../components/DocumentSheet'
import { Button, ErrorNote, Loading } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { api } from '../../api'

/**
 * Редакции протокола: слева список снимков, справа лист выбранного снимка
 * только для чтения. Снимок делается при подписании и при возврате в
 * черновик, и после круга правок по нему видно, что было в первой редакции.
 */

export function VersionsPanel({
  protocolId,
  format,
  reloadToken
}: {
  protocolId: string
  format: DocumentFormat
  /**
   * Меняется вместе с протоколом. Подписание и возврат в черновик добавляют
   * редакцию, а вкладка при этом уже открыта: без этого список остался бы
   * прежним до перехода на другой экран.
   */
  reloadToken: string
}): JSX.Element {
  const versions = useAsync<ProtocolVersion[]>(
    () => api.versions.list(protocolId),
    [protocolId, reloadToken]
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const list = useMemo(() => versions.data ?? [], [versions.data])

  // Открываем последнюю редакцию сразу: чаще всего смотрят именно её.
  useEffect(() => {
    if (!selectedId && list[0]) setSelectedId(list[0].id)
  }, [list, selectedId])

  if (versions.loading) return <Loading what="Загружаем редакции" />
  if (versions.error) {
    return (
      <div className="w-sheet">
        <ErrorNote error={versions.error.message} hint={versions.error.hint} />
      </div>
    )
  }

  if (list.length === 0) {
    return (
      <div className="flex w-sheet flex-col gap-2">
        <h2 className="text-[15px] font-semibold">Редакций пока нет</h2>
        <p className="text-[13px] leading-5 text-ink-2">
          Редакция сохраняется при подписании протокола и при возврате его в черновик. Пока протокол
          ни разу не подписан, сохранять нечего.
        </p>
      </div>
    )
  }

  return (
    <div className="flex w-full min-w-0 flex-col items-center gap-3">
      <div className="flex w-sheet flex-col gap-[6px]">
        <h2 className="text-[13px] font-semibold">
          {withCount(list.length, 'редакция', 'редакции', 'редакций')}
        </h2>
        <div className="flex flex-wrap gap-2">
          {list.map((version) => (
            <Button
              key={version.id}
              variant={version.id === selectedId ? 'primary' : 'secondary'}
              onClick={() => setSelectedId(version.id)}
            >
              № {version.version} · {formatStamp(version.createdAt)} ·{' '}
              {VERSION_REASON_LABEL[version.reason]}
            </Button>
          ))}
        </div>
      </div>

      {selectedId && <VersionSheet versionId={selectedId} format={format} />}
    </div>
  )
}

function VersionSheet({
  versionId,
  format
}: {
  versionId: string
  format: DocumentFormat
}): JSX.Element {
  const detail = useAsync<ProtocolVersionDetail>(() => api.versions.get(versionId), [versionId])

  if (detail.loading) return <Loading what="Загружаем редакцию" />
  if (detail.error) {
    return (
      <div className="w-sheet">
        <ErrorNote error={detail.error.message} hint={detail.error.hint} />
      </div>
    )
  }
  if (!detail.data) return <div />

  const { version, snapshot, differences } = detail.data

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div className="flex w-sheet flex-col gap-[6px] border border-line-strong bg-surface p-3">
        <p className="text-[13px] leading-[18px]">
          Это редакция от {formatStamp(version.createdAt)}, протокол{' '}
          {VERSION_REASON_LABEL[version.reason]}.{' '}
          {differences.length === 0
            ? 'Текущая версия ей соответствует.'
            : 'Текущая версия отличается.'}
        </p>
        {differences.length > 0 && (
          <ul className="flex flex-col gap-[2px]">
            {differences.map((line) => (
              <li key={line} className="text-[12px] leading-[17px] text-ink-2">
                – {line}
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-ink-3">
          Лист ниже показывает редакцию, а не текущий протокол. Править его нельзя.
        </p>
      </div>

      <DocumentSheet
        protocol={snapshot}
        participants={snapshot.participants}
        agenda={snapshot.agenda}
        tasks={snapshot.tasks}
        format={format}
      />
    </div>
  )
}
