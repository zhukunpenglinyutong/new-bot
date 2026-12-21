import { useState } from 'react'
import { strings } from '../../shared/strings'
import { Icon } from '../ui/Icon'
import { FormField } from './FormField'

interface Props {
  id: string
  value: string
  placeholder: string
  autoFocus: boolean
  onChange: (value: string) => void
}

export function ApiKeyField({ id, value, placeholder, autoFocus, onChange }: Props) {
  const words = strings().models.account
  const [isKeyShown, setIsKeyShown] = useState(false)
  return (
    <FormField
      id={id}
      label={words.apiKey}
      type={isKeyShown ? 'text' : 'password'}
      autoFocus={autoFocus}
      autoComplete="off"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
    >
      <button
        type="button"
        onClick={() => setIsKeyShown((isShown) => !isShown)}
        aria-label={isKeyShown ? words.hideKey : words.showKey}
        className="absolute inset-y-0 right-1 my-auto grid size-7 place-items-center rounded-sm text-muted"
      >
        <Icon name={isKeyShown ? 'eyeOff' : 'eye'} size={16} />
      </button>
    </FormField>
  )
}
