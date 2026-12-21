import { type ComponentProps, useState } from 'react'
import {
  type AccountUse,
  type AccountView,
  type ModelServicesView,
  SERVICES,
  type ServiceId,
} from '../../shared/modelServices'
import { Dialog } from '../ui/Dialog'
import { AccountForm } from './AccountForm'
import { DialogPages } from './DialogPages'
import { ServiceList } from './ServiceList'

/** Where the dialog is: picking a service, or the form of one account. */
export type AccountStep =
  | { kind: 'list' }
  | { kind: 'form'; service: ServiceId; account: AccountView | null; isFromList: boolean }

interface Props {
  start: AccountStep
  use: AccountUse | null // what the account is being connected for
  services: ModelServicesView
  bridge: ComponentProps<typeof AccountForm>['bridge']
  onDone: (services: ModelServicesView) => void
  onClose: () => void
}

/** Adding an account (pick a service, then fill in its key) or changing one, over the settings. */
export function AccountDialog({ start, use, services, bridge, onDone, onClose }: Props) {
  const [step, setStep] = useState(start)
  const [isPending, setIsPending] = useState(false)
  const close = () => {
    if (!isPending) onClose()
  }

  return (
    <Dialog labelledBy="account-title" onClose={close} className="w-[420px] rounded-2xl bg-canvas">
      <DialogPages page={step.kind} side={step.kind === 'list' ? 'left' : 'right'}>
        {step.kind === 'list' ? (
          <ServiceList
            connected={services.accounts.map((account) => account.service)}
            onPick={(service) => setStep({ kind: 'form', service: service.id, account: null, isFromList: true })}
            onClose={onClose}
          />
        ) : (
          <AccountForm
            key={step.service}
            service={SERVICES[step.service]}
            account={step.account}
            services={services}
            use={use}
            bridge={bridge}
            onBack={step.isFromList ? () => setStep({ kind: 'list' }) : null}
            isPending={isPending}
            onPendingChange={setIsPending}
            onDone={onDone}
            onClose={onClose}
          />
        )}
      </DialogPages>
    </Dialog>
  )
}
