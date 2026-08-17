-- Журнал отмены. Перед обратимой операцией сюда кладётся всё удаляемое
-- вместе со связями, и по этой записи операцию можно откатить.
--
-- payload — JSON: список шагов восстановления в порядке применения, каждый
-- шаг это таблица и строки целиком. Внешних ключей у таблицы нет намеренно:
-- запись переживает удаление того, на что ссылается, в этом её смысл.
CREATE TABLE undo_stack (
  id         TEXT PRIMARY KEY,
  -- Что именно откатывается: protocol, agenda-item, participant, task, tag,
  -- people-merge. Определяет только текст сообщения, не порядок действий.
  kind       TEXT NOT NULL,
  -- Как назвать это человеку: «Протокол № 5/ГД от 12.03.2026».
  title      TEXT NOT NULL,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_undo_created ON undo_stack (created_at DESC);
