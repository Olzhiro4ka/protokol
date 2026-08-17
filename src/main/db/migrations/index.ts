import init001 from './001_init.sql?raw'
import speakers002 from './002_speakers.sql?raw'
import undo003 from './003_undo_stack.sql?raw'
import versions004 from './004_protocol_versions.sql?raw'
import drafts005 from './005_editor_drafts.sql?raw'
import phrases006 from './006_phrases.sql?raw'

/**
 * Список миграций в порядке применения. Индекс + 1 – это user_version базы.
 * Существующие строки не меняются и не переставляются никогда: новая
 * миграция добавляется только в конец.
 */
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  { version: 1, name: '001_init', sql: init001 },
  { version: 2, name: '002_speakers', sql: speakers002 },
  { version: 3, name: '003_undo_stack', sql: undo003 },
  { version: 4, name: '004_protocol_versions', sql: versions004 },
  { version: 5, name: '005_editor_drafts', sql: drafts005 },
  { version: 6, name: '006_phrases', sql: phrases006 }
]
