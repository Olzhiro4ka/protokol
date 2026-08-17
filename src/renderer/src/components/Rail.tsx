/**
 * Поле подшивки – подпись продукта. Полоса у левого края окна с тремя
 * отверстиями пробивки. Ничем не управляет, поэтому скрыта от чтения с экрана.
 */
export function Rail(): JSX.Element {
  return (
    <div
      aria-hidden
      className="flex w-rail flex-none flex-col items-center justify-center gap-[120px] border-r border-line bg-surface-2"
    >
      <Hole />
      <Hole />
      <Hole />
    </div>
  )
}

function Hole(): JSX.Element {
  return <div className="h-[9px] w-[9px] rounded-full border border-line-strong" />
}
