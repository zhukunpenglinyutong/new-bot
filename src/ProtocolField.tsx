import { useId } from 'react'
import { MODEL_PROTOCOLS, ModelProtocol } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { Icon } from './ui/Icon'
import { MenuButton } from './ui/MenuButton'

interface Props {
  value: ModelProtocol
  onChange: (protocol: ModelProtocol) => void
  disabled?: boolean
}

export function ProtocolField({ value, onChange, disabled }: Props) {
  const id = useId()
  const label = strings().models.account.protocol
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm text-soft">
        {label}
      </label>
      <MenuButton
        id={id}
        disabled={disabled}
        menuLabel={label}
        aria-label={`${label} ${MODEL_PROTOCOLS[value].name}`}
        items={ModelProtocol.options.map((protocol) => ({
          label: MODEL_PROTOCOLS[protocol].name,
          detail: MODEL_PROTOCOLS[protocol].path,
          checked: protocol === value,
          onSelect: () => onChange(protocol),
        }))}
        className="flex h-9 items-center justify-between rounded-md border border-line bg-surface px-3 text-sm focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
      >
        {MODEL_PROTOCOLS[value].name}
        <span className="text-muted">
          <Icon name="down" size={14} />
        </span>
      </MenuButton>
    </div>
  )
}
