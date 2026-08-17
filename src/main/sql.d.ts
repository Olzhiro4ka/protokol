/** Миграции подключаются как текст: import sql from './001_init.sql?raw'. */
declare module '*.sql?raw' {
  const content: string
  export default content
}
