import { useContext, useState, useSyncExternalStore } from 'react'
import { InterfacePreferencesContext } from '../../data/interface-preferences'
import { Segmented } from '../settings/ui'
import { Floating, type Anchor } from './Floating'

const textSizes = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
] as const
const widths = [
  { value: 'default', label: 'Default' },
  { value: 'wide', label: 'Wide' },
  { value: 'full', label: 'Full' },
] as const
export type DocTextSize = (typeof textSizes)[number]['value']
export type DocWidth = (typeof widths)[number]['value']

const noSubscription = () => () => {}
/** A choice Core keeps for every document. A pick shows at once and gives way to the next value Core reports. */
function useChoice<T extends string>(
  name: 'documentTextSize' | 'documentWidth',
  options: readonly { value: T }[],
  initial: T,
) {
  const preferences = useContext(InterfacePreferencesContext)
  const saved = useSyncExternalStore(
    preferences?.subscribe ?? noSubscription,
    () => preferences?.value?.[name],
  )
  const [picked, setPicked] = useState<{ value: T; over: unknown } | null>(null)
  const value =
    picked && picked.over === saved
      ? picked.value
      : (options.find((option) => option.value === saved)?.value ?? initial)
  const pick = (next: T) => {
    setPicked({ value: next, over: saved })
    void preferences?.save({ [name]: next }).catch(() => {})
  }
  return [value, pick] as const
}

/** How every document looks: its text size, and its page width when expanded. */
export function useDocView() {
  const [size, setSize] = useChoice<DocTextSize>(
    'documentTextSize',
    textSizes,
    'default',
  )
  const [width, setWidth] = useChoice<DocWidth>('documentWidth', widths, 'wide')
  return { size, setSize, width, setWidth }
}

export function DocViewMenu({
  anchor,
  view,
  expanded,
  onClose,
}: {
  anchor: Anchor
  view: ReturnType<typeof useDocView>
  expanded: boolean
  onClose: () => void
}) {
  return (
    <Floating
      anchor={anchor}
      onClose={onClose}
      label="Text and page"
      className="doc-view-menu"
    >
      <p>Text size</p>
      <Segmented
        label="Text size"
        value={view.size}
        options={[...textSizes]}
        change={view.setSize}
      />
      {expanded && (
        <>
          <p>Page width</p>
          <Segmented
            label="Page width"
            value={view.width}
            options={[...widths]}
            change={view.setWidth}
          />
        </>
      )}
    </Floating>
  )
}
