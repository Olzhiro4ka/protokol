import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { LabelColor, Tag, TagRule, TagRuleCondition } from '@shared/types'
import { TAG_RULE_LABEL } from '@shared/types'
import { TopBar } from '../../components/TopBar'
import {
  Button,
  EmptyState,
  ErrorNote,
  Field,
  Loading,
  TextInput,
  labelColorVar
} from '../../components/ui'
import { useAction, useAsync } from '../../hooks/useAsync'
import { useAppStore } from '../../stores/app'
import { offerUndo } from '../../stores/toasts'
import { api } from '../../api'

/**
 * Метки и правила автопокраски. Ручная метка ставится в протоколе,
 * автоматическая – правилом отсюда; снять её вручную нельзя, иначе она
 * вернулась бы при следующем пересчёте.
 */

const COLORS: LabelColor[] = [1, 2, 3, 4, 5, 6, 7, 8]

const CONDITIONS: TagRuleCondition[] = [
  'has_overdue_task',
  'all_tasks_done',
  'no_tasks',
  'meeting_type_is',
  'text_contains'
]

interface RuleDraft {
  id: string | null
  tagId: string
  condition: TagRuleCondition
  value: string
  enabled: boolean
}

export function LabelsPage(): JSX.Element {
  const navigate = useNavigate()
  const meetingTypes = useAppStore((state) => state.meetingTypes)
  const refreshShell = useAppStore((state) => state.refresh)

  // dataVersion в зависимостях: возврат отменённого удаления меняет базу
  // мимо этого экрана, и списки надо перечитать.
  const dataVersion = useAppStore((state) => state.dataVersion)
  const tags = useAsync(() => api.tags.list(), [dataVersion])
  const rules = useAsync(() => api.tags.rules(), [dataVersion])
  const action = useAction()

  const [editing, setEditing] = useState<Tag | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftColor, setDraftColor] = useState<LabelColor>(1)
  const [draftDescription, setDraftDescription] = useState('')
  const [creatingTag, setCreatingTag] = useState(false)
  const [rule, setRule] = useState<RuleDraft | null>(null)

  const list = tags.data ?? []

  const after = (): void => {
    tags.reload()
    rules.reload()
    void refreshShell()
  }

  const startTag = (tag: Tag | null): void => {
    setCreatingTag(tag === null)
    setEditing(tag)
    setDraftName(tag?.name ?? '')
    setDraftColor(tag?.color ?? 1)
    setDraftDescription(tag?.description ?? '')
  }

  const closeTagForm = (): void => {
    setCreatingTag(false)
    setEditing(null)
  }

  const saveTag = (): void => {
    const name = draftName.trim()
    if (!name) return
    action.run(
      () =>
        editing
          ? api.tags.update(editing.id, name, draftColor, draftDescription)
          : api.tags.create(name, draftColor, draftDescription),
      () => {
        closeTagForm()
        after()
      }
    )
  }

  const saveRule = (): void => {
    if (!rule || !rule.tagId) return
    action.run(
      () =>
        rule.id
          ? api.tags.updateRule(rule.id, rule.tagId, rule.condition, rule.value, rule.enabled)
          : api.tags.createRule(rule.tagId, rule.condition, rule.value, rule.enabled),
      () => {
        setRule(null)
        after()
      }
    )
  }

  const needsValue = (condition: TagRuleCondition): boolean =>
    condition === 'meeting_type_is' || condition === 'text_contains'

  return (
    <>
      <TopBar
        title="Метки"
        subtitle={tags.data ? `${list.length} меток` : ''}
        actions={
          <>
            <Button onClick={() => action.run(() => api.tags.recompute(), after)}>
              Пересчитать автометки
            </Button>
            <Button variant="primary" onClick={() => startTag(null)}>
              Новая метка
            </Button>
          </>
        }
      />

      {action.error && (
        <div className="p-page-pad pb-0">
          <ErrorNote error={action.error.message} hint={action.error.hint} />
        </div>
      )}

      {tags.loading ? (
        <Loading what="Загружаем метки" />
      ) : tags.error ? (
        <div className="p-page-pad">
          <ErrorNote error={tags.error.message} hint={tags.error.hint} />
        </div>
      ) : (
        <div className="scroll-y min-h-0 flex-1">
          <div className="flex flex-col gap-6 p-page-pad">
            {(creatingTag || editing) && (
              <section className="flex w-[560px] flex-col gap-3 border border-line-strong bg-surface p-4">
                <h2 className="text-[13px] font-semibold">
                  {editing ? 'Правка метки' : 'Новая метка'}
                </h2>
                <Field label="Название">
                  <TextInput
                    autoFocus
                    value={draftName}
                    onChange={(event) => setDraftName(event.target.value)}
                  />
                </Field>
                <Field label="Цвет">
                  <div className="flex gap-[6px]">
                    {COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Цвет метки ${color}`}
                        aria-pressed={draftColor === color}
                        className="h-7 w-7 border border-line-strong"
                        style={{
                          background: labelColorVar(color),
                          outline: draftColor === color ? '2px solid var(--accent)' : 'none',
                          outlineOffset: '2px'
                        }}
                        onClick={() => setDraftColor(color)}
                      />
                    ))}
                  </div>
                </Field>
                <Field label="Пояснение" hint="Зачем метка нужна – чтобы через год было понятно.">
                  <TextInput
                    value={draftDescription}
                    onChange={(event) => setDraftDescription(event.target.value)}
                  />
                </Field>
                <div className="flex gap-2">
                  <Button variant="primary" onClick={saveTag} disabled={!draftName.trim()}>
                    Сохранить
                  </Button>
                  <Button onClick={closeTagForm}>Отмена</Button>
                </div>
              </section>
            )}

            <section className="flex flex-col gap-2">
              <h2 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">Метки</h2>
              {list.length === 0 ? (
                <EmptyState
                  title="Меток пока нет"
                  description="Метка – способ собрать разные протоколы в одну стопку: «на контроле у ГД», «требует юридической проверки»."
                  actions={
                    <Button variant="primary" onClick={() => startTag(null)}>
                      Новая метка
                    </Button>
                  }
                />
              ) : (
                <div className="border border-line bg-surface">
                  {list.map((tag) => (
                    <div
                      key={tag.id}
                      className="flex items-center gap-3 border-b border-line px-[14px] py-[10px] last:border-b-0"
                      style={{ borderLeft: `3px solid ${labelColorVar(tag.color)}` }}
                    >
                      <span className="w-[220px] flex-none truncate text-[13px] font-semibold">
                        {tag.name}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12px] text-ink-3">
                        {tag.description || 'пояснение не задано'}
                      </span>
                      <button
                        type="button"
                        className="w-[150px] flex-none text-right font-mono text-[12px] text-accent hover:underline"
                        onClick={() => navigate(`/protocols?tag=${tag.id}`)}
                      >
                        {tag.protocolCount} протоколов
                      </button>
                      <span className="w-[130px] flex-none text-right font-mono text-[12px] text-ink-3">
                        {tag.taskCount} поручений
                      </span>
                      <Button variant="quiet" onClick={() => startTag(tag)}>
                        Править
                      </Button>
                      <Button
                        variant="quiet"
                        onClick={() =>
                          action.run(
                            async () => {
                              const removed = await api.tags.remove(tag.id)
                              await offerUndo(after)
                              return removed
                            },
                            () => {
                              closeTagForm()
                              after()
                            }
                          )
                        }
                      >
                        Удалить
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {list.length > 0 && (
                <p className="text-[12px] text-ink-3">
                  Удаление метки снимает её со всех протоколов и поручений. Сами протоколы остаются
                  на месте.
                </p>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <h2 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
                  Правила автопокраски
                </h2>
                <Button
                  variant="quiet"
                  disabled={list.length === 0}
                  onClick={() =>
                    setRule({
                      id: null,
                      tagId: list[0]?.id ?? '',
                      condition: 'has_overdue_task',
                      value: '',
                      enabled: true
                    })
                  }
                >
                  Новое правило
                </Button>
              </div>

              {list.length === 0 && (
                <p className="text-[13px] text-ink-3">
                  Правило ставит существующую метку, поэтому сначала заведите хотя бы одну.
                </p>
              )}

              {rule && (
                <div className="flex w-[720px] flex-col gap-3 border border-line-strong bg-surface p-4">
                  <h3 className="text-[13px] font-semibold">
                    {rule.id ? 'Правка правила' : 'Новое правило'}
                  </h3>
                  <div className="flex flex-wrap items-end gap-3">
                    <Field label="Ставить метку" className="w-[220px]">
                      <select
                        className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                        value={rule.tagId}
                        onChange={(event) => setRule({ ...rule, tagId: event.target.value })}
                      >
                        {list.map((tag) => (
                          <option key={tag.id} value={tag.id}>
                            {tag.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Если у протокола" className="w-[280px]">
                      <select
                        className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                        value={rule.condition}
                        onChange={(event) =>
                          setRule({
                            ...rule,
                            condition: event.target.value as TagRuleCondition,
                            value: ''
                          })
                        }
                      >
                        {CONDITIONS.map((condition) => (
                          <option key={condition} value={condition}>
                            {TAG_RULE_LABEL[condition]}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {rule.condition === 'meeting_type_is' && (
                      <Field label="Вид совещания" className="w-[240px]">
                        <select
                          className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                          value={rule.value}
                          onChange={(event) => setRule({ ...rule, value: event.target.value })}
                        >
                          <option value="">выберите вид</option>
                          {meetingTypes.map((type) => (
                            <option key={type.id} value={type.id}>
                              {type.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                    {rule.condition === 'text_contains' && (
                      <Field label="Слово" className="w-[240px]">
                        <TextInput
                          value={rule.value}
                          placeholder="например, земельн"
                          onChange={(event) => setRule({ ...rule, value: event.target.value })}
                        />
                      </Field>
                    )}
                    <label className="flex h-control items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(event) => setRule({ ...rule, enabled: event.target.checked })}
                      />
                      правило включено
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="primary"
                      onClick={saveRule}
                      disabled={!rule.tagId || (needsValue(rule.condition) && !rule.value.trim())}
                    >
                      Сохранить правило
                    </Button>
                    <Button onClick={() => setRule(null)}>Отмена</Button>
                    {needsValue(rule.condition) && !rule.value.trim() && (
                      <span className="self-center text-[12px] text-ink-3">
                        Для этого условия нужно значение.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {rules.loading ? (
                <Loading what="Загружаем правила" />
              ) : rules.error ? (
                <ErrorNote error={rules.error.message} hint={rules.error.hint} />
              ) : (rules.data ?? []).length === 0 ? (
                <p className="text-[13px] leading-5 text-ink-2">
                  Правил нет. Правило само ставит метку тем протоколам, которые подходят под
                  условие: например, метку «просрочка» всем, где есть просроченное поручение.
                </p>
              ) : (
                <div className="border border-line bg-surface">
                  {(rules.data ?? []).map((item: TagRule) => {
                    const tag = list.find((value) => value.id === item.tagId)
                    return (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 border-b border-line px-[14px] py-[10px] last:border-b-0"
                        style={{
                          borderLeft: `3px solid ${tag ? labelColorVar(tag.color) : 'var(--line)'}`
                        }}
                      >
                        <span className="w-[220px] flex-none truncate text-[13px]">
                          {tag?.name ?? 'метка удалена'}
                        </span>
                        <span className="min-w-0 flex-1 text-[13px] text-ink-2">
                          {TAG_RULE_LABEL[item.condition]}
                          {item.condition === 'meeting_type_is' &&
                            ` ${meetingTypes.find((type) => type.id === item.value)?.name ?? item.value}`}
                          {item.condition === 'text_contains' && ` «${item.value}»`}
                        </span>
                        <span className="w-[170px] flex-none text-right font-mono text-[12px] text-ink-3">
                          подходит {item.matchCount}
                        </span>
                        <span className="w-[110px] flex-none text-[12px] text-ink-3">
                          {item.enabled ? 'включено' : 'выключено'}
                        </span>
                        <Button
                          variant="quiet"
                          onClick={() =>
                            setRule({
                              id: item.id,
                              tagId: item.tagId,
                              condition: item.condition,
                              value: item.value,
                              enabled: item.enabled
                            })
                          }
                        >
                          Править
                        </Button>
                        <Button
                          variant="quiet"
                          onClick={() => action.run(() => api.tags.removeRule(item.id), after)}
                        >
                          Удалить
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  )
}
