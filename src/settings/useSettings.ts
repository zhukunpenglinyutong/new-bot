import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import type { DevicesView, PairingRequest } from '../../shared/devices'
import type { ModelServicesView } from '../../shared/modelServices'
import { strings } from '../../shared/strings'
import { useReadOnMount } from '../ui/useReadOnMount'
import { useSubscription } from '../ui/useSubscription'
import type { SettingsPage } from './SettingsDialog'

const PAGES_WITH_DRAFTS = new Set<SettingsPage>(['model', 'connectors', 'usage', 'limits'])

/**
 * The settings and what only the computer keeps: the model services, the devices and the device asking to pair.
 * Onboarding handles model setup and credential recovery itself. A failed bridge call goes to `onFailure`.
 */
export function useSettings(
  bridge: AppBridge,
  canOpenModelSettings: boolean,
  onFailure: (what: string, error: unknown) => void,
) {
  const [page, setPage] = useState<SettingsPage | null>(null)
  const [modelServices, setModelServices] = useState<ModelServicesView | null>(null)
  const [devices, setDevices] = useState<DevicesView | null>(null)
  const [pairing, setPairing] = useState<PairingRequest | null>(null)
  const failedToRead = (error: unknown) => onFailure(strings().app.failures.readModelServices, error)
  const requestPage = (next: 'model' | 'data') =>
    setPage((current) => {
      if (!current) return next
      if (next === 'data' && !PAGES_WITH_DRAFTS.has(current)) return next
      return current
    })

  useReadOnMount(
    () => bridge.getModelServices(),
    (services) => {
      setModelServices(services)
      if (canOpenModelSettings && (services.credentialIssue || services.chat === null)) requestPage('model')
    },
    failedToRead,
  )
  useSubscription(bridge.onEvent, (event) => {
    if (event.kind === 'open-settings') requestPage(event.page ?? 'model')
    if (canOpenModelSettings && event.kind === 'error' && event.code === 'no-key') requestPage('model')
    if (event.kind === 'devices') setDevices(event.devices)
    if (event.kind === 'pairing') setPairing(event.request)
  })

  return {
    page, // null while the settings are closed
    modelServices, // null until the first read from the bridge lands
    setModelServices, // the 模型服务 page changes them through the bridge and hands back what it answered
    devices, // the latest the harness reported; null until it reports one
    pairing, // the device asking to be let in now
    open(next: SettingsPage) {
      setPage(next)
      // the first read failed and was reported: try again, or the settings could never be opened
      if (!modelServices) bridge.getModelServices().then(setModelServices, failedToRead)
    },
    close: () => setPage(null),
  }
}
