/**
 * Tailwind настроен как тонкий слой над токенами: все цвета, размеры и шрифты
 * ссылаются на CSS-переменные из src/renderer/src/styles/tokens.css.
 * Собственной палитры у Tailwind нет — хардкод цветов в компонентах невозможен.
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    // Полностью заменяем палитру, а не расширяем: чужих цветов быть не должно.
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      bg: 'var(--bg)',
      surface: 'var(--surface)',
      'surface-2': 'var(--surface-2)',
      paper: 'var(--paper)',
      line: 'var(--line)',
      'line-strong': 'var(--line-strong)',
      ink: 'var(--ink)',
      'ink-2': 'var(--ink-2)',
      'ink-3': 'var(--ink-3)',
      accent: 'var(--accent)',
      'accent-soft': 'var(--accent-soft)',
      'on-accent': 'var(--on-accent)',
      hl: 'var(--hl)',
      new: 'var(--st-new)',
      progress: 'var(--st-progress)',
      done: 'var(--st-done)',
      cancel: 'var(--st-cancel)',
      overdue: 'var(--st-overdue)',
      'overdue-soft': 'var(--st-overdue-soft)',
      'new-soft': 'var(--st-new-soft)',
      'progress-soft': 'var(--st-progress-soft)',
      'done-soft': 'var(--st-done-soft)',
      'cancel-soft': 'var(--st-cancel-soft)',
      l1: 'var(--l1)',
      l2: 'var(--l2)',
      l3: 'var(--l3)',
      l4: 'var(--l4)',
      l5: 'var(--l5)',
      l6: 'var(--l6)',
      l7: 'var(--l7)',
      l8: 'var(--l8)'
    },
    borderRadius: {
      none: 'var(--radius-0)',
      full: 'var(--radius-round)'
    },
    fontFamily: {
      ui: 'var(--font-ui)',
      doc: 'var(--font-doc)',
      mono: 'var(--font-mono)'
    },
    extend: {
      // Интерлиньяж листа документа: одно значение на весь предпросмотр,
      // остальные размеры листа считаются от кегля из настроек.
      lineHeight: {
        doc: 'var(--doc-line)'
      },
      spacing: {
        'doc-gap': 'var(--doc-gap)',
        1: 'var(--sp-1)',
        2: 'var(--sp-2)',
        3: 'var(--sp-3)',
        4: 'var(--sp-4)',
        5: 'var(--sp-5)',
        6: 'var(--sp-6)',
        8: 'var(--sp-8)',
        rail: 'var(--rail)',
        sidebar: 'var(--sidebar)',
        panel: 'var(--panel)',
        'panel-editor': 'var(--panel-editor)',
        topbar: 'var(--topbar)',
        filterbar: 'var(--filterbar)',
        sheet: 'var(--sheet)',
        'page-pad': 'var(--page-pad)',
        'row-table': 'var(--row-table)',
        'row-table-dense': 'var(--row-table-dense)',
        'row-list': 'var(--row-list)',
        'row-nav': 'var(--row-nav)',
        'head-row': 'var(--head-row)',
        control: 'var(--control)',
        'control-sm': 'var(--control-sm)',
        button: 'var(--button)',
        chip: 'var(--chip)',
        'head-panel': 'var(--head-panel)',
        'head-section': 'var(--head-section)',
        seg: 'var(--seg)',
        'row-suggest': 'var(--row-suggest)',
        'row-pick': 'var(--row-pick)',
        'row-palette': 'var(--row-palette)'
      },
      // Полосы фильтров растут вместе с переносом строк, но не становятся
      // ниже своей обычной высоты.
      minHeight: {
        filterbar: 'var(--filterbar)',
        topbar: 'var(--topbar)',
        'row-table': 'var(--row-table)',
        'row-list': 'var(--row-list)'
      },
      boxShadow: {
        pop: 'var(--shadow-pop)',
        drag: 'var(--shadow-drag)',
        sheet: 'var(--shadow-sheet)'
      }
    }
  },
  plugins: []
}
