import { expect, test, vi } from 'vitest'
import { define, id } from '@main/ipc/define'

test('обработчик IPC проверяет вход до выполнения операции', async () => {
  const operation = vi.fn(({ id }: { id: string }) => id)
  const handler = define(id, operation)

  expect(() => handler({ id: 123 })).toThrow('Неверное значение поля «id»')
  expect(operation).not.toHaveBeenCalled()
  expect(await handler({ id: 'protocol-1' })).toBe('protocol-1')
  expect(operation).toHaveBeenCalledOnce()
})
