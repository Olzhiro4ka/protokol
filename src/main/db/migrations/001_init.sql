-- Начальная схема. Миграции только вперёд: этот файл больше не меняется,
-- любое изменение схемы — новый файл с большим номером.
--
-- Соглашения:
--   * идентификаторы — TEXT, UUID v4;
--   * даты — TEXT 'YYYY-MM-DD', отметки времени — ISO 8601 с таймзоной;
--   * ON DELETE CASCADE там, где запись не имеет смысла без владельца;
--   * должности и имена участников сохраняются снимком на момент совещания.

-- Реквизиты организации. Строка одна, но таблица позволяет сменить их,
-- не переписывая уже составленные протоколы: в протоколе лежит снимок.
CREATE TABLE organizations (
  id         TEXT PRIMARY KEY,
  full_name  TEXT NOT NULL,
  short_name TEXT NOT NULL,
  city       TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE positions (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE people (
  id          TEXT PRIMARY KEY,
  last_name   TEXT NOT NULL,
  first_name  TEXT NOT NULL,
  middle_name TEXT NOT NULL DEFAULT '',
  position_id TEXT REFERENCES positions (id) ON DELETE SET NULL,
  email       TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX idx_people_last_name ON people (last_name);

-- Вид совещания. genitive — форма для заголовка листа: «совещания у ...».
-- code попадает в номер протокола: 1/ГД.
CREATE TABLE meeting_types (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  genitive   TEXT NOT NULL,
  code       TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- Шаблон совещания: постоянный состав и типовая повестка.
CREATE TABLE templates (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  meeting_type_id TEXT REFERENCES meeting_types (id) ON DELETE SET NULL,
  -- Типовая повестка: JSON-массив строк-заголовков вопросов.
  agenda          TEXT NOT NULL DEFAULT '[]',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE template_participants (
  id          TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES templates (id) ON DELETE CASCADE,
  person_id   TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  role        TEXT NOT NULL
    CHECK (role IN ('chair', 'secretary', 'present', 'invited', 'absent')),
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_template_participants ON template_participants (template_id, sort_order);

CREATE TABLE protocols (
  id                    TEXT PRIMARY KEY,
  number                TEXT NOT NULL,
  date                  TEXT NOT NULL,
  meeting_type_id       TEXT REFERENCES meeting_types (id) ON DELETE SET NULL,
  -- Снимки на момент совещания: справочник потом можно править свободно.
  meeting_type_name     TEXT NOT NULL DEFAULT '',
  meeting_type_genitive TEXT NOT NULL DEFAULT '',
  org_full_name         TEXT NOT NULL DEFAULT '',
  org_short_name        TEXT NOT NULL DEFAULT '',
  city                  TEXT NOT NULL DEFAULT '',
  status                TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'signed', 'archived')),
  signed_at             TEXT,
  template_id           TEXT REFERENCES templates (id) ON DELETE SET NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

-- Номер уникален внутри года: 1/ГД в 2017 и 1/ГД в 2018 — разные протоколы.
CREATE UNIQUE INDEX idx_protocols_number_year ON protocols (number, substr(date, 1, 4));
CREATE INDEX idx_protocols_date ON protocols (date DESC);
CREATE INDEX idx_protocols_status ON protocols (status);

CREATE TABLE protocol_participants (
  id                TEXT PRIMARY KEY,
  protocol_id       TEXT NOT NULL REFERENCES protocols (id) ON DELETE CASCADE,
  person_id         TEXT REFERENCES people (id) ON DELETE SET NULL,
  role              TEXT NOT NULL
    CHECK (role IN ('chair', 'secretary', 'present', 'invited', 'absent')),
  -- Должность на момент совещания. Человек сменит должность — протокол не изменится.
  position_snapshot TEXT NOT NULL DEFAULT '',
  name_snapshot     TEXT NOT NULL,
  -- Причина отсутствия: «командировка», «отпуск».
  note              TEXT NOT NULL DEFAULT '',
  sort_order        INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_participants_protocol ON protocol_participants (protocol_id, role, sort_order);
CREATE INDEX idx_participants_person ON protocol_participants (person_id);

CREATE TABLE agenda_items (
  id               TEXT PRIMARY KEY,
  protocol_id      TEXT NOT NULL REFERENCES protocols (id) ON DELETE CASCADE,
  position         INTEGER NOT NULL,
  title            TEXT NOT NULL DEFAULT '',
  speaker_id       TEXT REFERENCES people (id) ON DELETE SET NULL,
  speaker_snapshot TEXT NOT NULL DEFAULT '',
  listened         TEXT NOT NULL DEFAULT '',
  spoke            TEXT NOT NULL DEFAULT '',
  -- Список выступивших: JSON-массив { personId, name } со снимком имени.
  spoke_people     TEXT NOT NULL DEFAULT '[]',
  decided          TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_agenda_protocol ON agenda_items (protocol_id, position);

CREATE TABLE tasks (
  id                TEXT PRIMARY KEY,
  protocol_id       TEXT NOT NULL REFERENCES protocols (id) ON DELETE CASCADE,
  agenda_item_id    TEXT REFERENCES agenda_items (id) ON DELETE CASCADE,
  -- Номер пункта РЕШИЛИ, из которого поручение появилось. Нужен для выписки.
  item_number       TEXT NOT NULL DEFAULT '',
  assignee_id       TEXT REFERENCES people (id) ON DELETE SET NULL,
  assignee_snapshot TEXT NOT NULL DEFAULT '',
  text              TEXT NOT NULL,
  due_date          TEXT,
  status            TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_progress', 'done', 'cancelled')),
  result            TEXT NOT NULL DEFAULT '',
  done_at           TEXT,
  -- Поручение, перенесённое в следующий протокол, помнит исходное.
  source_task_id    TEXT REFERENCES tasks (id) ON DELETE SET NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE INDEX idx_tasks_protocol ON tasks (protocol_id);
CREATE INDEX idx_tasks_assignee ON tasks (assignee_id);
CREATE INDEX idx_tasks_due ON tasks (due_date);
CREATE INDEX idx_tasks_status ON tasks (status);

-- Метки. Цвет — только номер из восьми, соответствует токенам --l1…--l8.
CREATE TABLE tags (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  color       INTEGER NOT NULL CHECK (color BETWEEN 1 AND 8),
  description TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);

-- Правило автопокраски: условие плюс метка.
CREATE TABLE tag_rules (
  id         TEXT PRIMARY KEY,
  tag_id     TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  condition  TEXT NOT NULL CHECK (condition IN (
    'has_overdue_task',
    'all_tasks_done',
    'no_tasks',
    'meeting_type_is',
    'text_contains'
  )),
  -- Параметр условия: вид совещания или искомое слово. Иначе пусто.
  value      TEXT NOT NULL DEFAULT '',
  enabled    INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE protocol_tags (
  protocol_id TEXT NOT NULL REFERENCES protocols (id) ON DELETE CASCADE,
  tag_id      TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  -- 1 — метка поставлена правилом. Вручную такую не снять.
  auto        INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1)),
  rule_id     TEXT REFERENCES tag_rules (id) ON DELETE CASCADE,
  PRIMARY KEY (protocol_id, tag_id)
);

CREATE INDEX idx_protocol_tags_tag ON protocol_tags (tag_id);

CREATE TABLE task_tags (
  task_id TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  tag_id  TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
);

CREATE INDEX idx_task_tags_tag ON task_tags (tag_id);

-- Выделение маркером в тексте протокола вместе с заметкой.
CREATE TABLE highlights (
  id             TEXT PRIMARY KEY,
  protocol_id    TEXT NOT NULL REFERENCES protocols (id) ON DELETE CASCADE,
  agenda_item_id TEXT REFERENCES agenda_items (id) ON DELETE CASCADE,
  -- Какой блок листа выделен.
  field          TEXT NOT NULL
    CHECK (field IN ('title', 'listened', 'spoke', 'decided')),
  start_offset   INTEGER NOT NULL,
  end_offset     INTEGER NOT NULL,
  -- Выделенный текст. Если блок отредактируют, по нему ищется новое место.
  quote          TEXT NOT NULL DEFAULT '',
  color          INTEGER NOT NULL CHECK (color BETWEEN 1 AND 8),
  note           TEXT NOT NULL DEFAULT '',
  author         TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL
);

CREATE INDEX idx_highlights_protocol ON highlights (protocol_id);

CREATE TABLE attachments (
  id          TEXT PRIMARY KEY,
  protocol_id TEXT NOT NULL REFERENCES protocols (id) ON DELETE CASCADE,
  -- Имя, которое видит пользователь, и имя файла внутри data/attachments.
  file_name   TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  size        INTEGER NOT NULL DEFAULT 0,
  added_at    TEXT NOT NULL
);

CREATE INDEX idx_attachments_protocol ON attachments (protocol_id);

CREATE TABLE activity_log (
  id          TEXT PRIMARY KEY,
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  -- Дублируется, чтобы история протокола выбиралась одним запросом.
  protocol_id TEXT,
  action      TEXT NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  at          TEXT NOT NULL
);

CREATE INDEX idx_activity_protocol ON activity_log (protocol_id, at DESC);

-- Внутренние значения, которые должны меняться в одной транзакции с данными.
-- Пользовательские настройки лежат в data/settings.json.
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Поиск. raw — исходный текст, stem — он же после русского стеммера.
-- Служебные столбцы не индексируются, они нужны только для выборки.
CREATE VIRTUAL TABLE protocols_fts USING fts5 (
  raw,
  stem,
  protocol_id UNINDEXED,
  agenda_item_id UNINDEXED,
  field UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE tasks_fts USING fts5 (
  raw,
  stem,
  task_id UNINDEXED,
  protocol_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
