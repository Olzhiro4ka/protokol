import { z, type ZodTypeAny } from 'zod'

/**
 * Обработчик канала: сначала проверка входа схемой, потом работа.
 * Ни один обработчик не получает непроверенных данных из окна.
 */
export type RegisteredHandler = (payload: unknown) => Promise<unknown> | unknown

export function define<S extends ZodTypeAny, R>(
  schema: S,
  run: (input: z.infer<S>) => R
): RegisteredHandler {
  return (payload: unknown) => {
    const parsed = schema.safeParse(payload)
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      const path = first?.path.join('.') ?? ''
      throw new Error(
        path
          ? `Неверное значение поля «${path}»: ${first?.message}`
          : `Неверные данные: ${first?.message}`
      )
    }
    return run(parsed.data)
  }
}

/** Каналы без входных данных. */
export const nothing = z.union([z.undefined(), z.null(), z.object({}).strict()])

export const id = z.object({ id: z.string().min(1) })

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'дата должна быть в формате ГГГГ-ММ-ДД')

/** Восемь литералов, а не диапазон: тип совпадает с LabelColor. */
export const labelColor = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
  z.literal(8)
])

export const searchHitKind = z.enum([
  'title',
  'listened',
  'spoke',
  'decided',
  'task',
  'person',
  'number',
  'tag'
])

export const participantRole = z.enum(['chair', 'secretary', 'present', 'invited', 'absent'])
export const protocolStatus = z.enum(['draft', 'signed', 'archived'])
export const taskStatus = z.enum(['new', 'in_progress', 'done', 'cancelled'])
export const highlightField = z.enum(['title', 'listened', 'spoke', 'decided'])
export const phraseKind = z.enum(['listened', 'decided', 'task'])
export const tagRuleCondition = z.enum([
  'has_overdue_task',
  'all_tasks_done',
  'no_tasks',
  'meeting_type_is',
  'text_contains'
])
