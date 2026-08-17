-- Снимки протокола на момент подписания и возврата в черновик.
--
-- activity_log помнит, что подписание было, но не помнит, что именно
-- подписали. После круга «вернуть в черновик – поправить – подписать снова»
-- доказать содержимое первой редакции больше нечем. Это и закрывает таблица.
--
-- Внешнего ключа на protocols нет намеренно: снимок обязан пережить всё, в
-- том числе удаление самого протокола. Снимки не удаляются никогда.
CREATE TABLE protocol_versions (
  id          TEXT PRIMARY KEY,
  protocol_id TEXT NOT NULL,
  -- Порядковый номер редакции внутри протокола, начиная с 1.
  version     INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('signed', 'reverted')),
  -- Полный JSON протокола: шапка, участники, вопросы, поручения.
  payload     TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_versions_number ON protocol_versions (protocol_id, version);
CREATE INDEX idx_versions_protocol ON protocol_versions (protocol_id, created_at DESC);
