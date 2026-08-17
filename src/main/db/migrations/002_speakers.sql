-- Несколько докладчиков у вопроса повестки.
--
-- До этой миграции докладчик был один: speaker_id и speaker_snapshot.
-- Теперь список лежит в speakers – JSON-массив { personId, name } со снимком
-- имени, как уже сделано у spoke_people. Старые столбцы остаются и хранят
-- первого докладчика: по speaker_id ходят объединение дублей и карточка
-- человека, переписывать их незачем.
--
-- Реплики выступивших хранятся в том же spoke_people: у элемента появляется
-- поле text. Записи без него читаются как реплика с пустым текстом, поэтому
-- перекладывать существующий JSON не требуется.

ALTER TABLE agenda_items ADD COLUMN speakers TEXT NOT NULL DEFAULT '[]';

UPDATE agenda_items
SET speakers = json_array(json_object('personId', speaker_id, 'name', speaker_snapshot))
WHERE trim(speaker_snapshot) <> '';
