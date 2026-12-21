import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import { currentLanguage, type Language, LANGUAGES } from '../../shared/language'
import { strings } from '../../shared/strings'
import { IconButton } from '../ui/IconButton'
import { Switch } from '../ui/Switch'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { ACCENTS, FONT_SIZES, type Preferences, THEMES } from '../preferences'
import { OkrGuide } from './OkrGuide'
import { SettingsPage, SettingsRow, SettingsSection, SettingsSelect } from './SettingsSection'

interface Props {
  bridge: Pick<AppBridge, 'setLanguage'>
  preferences: Preferences
  onPreferencesChange: (preferences: Preferences) => void
  isOkrOn: boolean
  onOkrModeChange: (isOn: boolean) => Promise<void>
}

/** Look and feel. Every change applies at once; there is nothing to save. */
export function GeneralSettings({ bridge, preferences, onPreferencesChange, isOkrOn, onOkrModeChange }: Props) {
  const words = strings().settings.general
  const [languageError, setLanguageError] = useState<string | null>(null)
  const [okrError, setOkrError] = useState<string | null>(null)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  const change = (patch: Partial<Preferences>) => onPreferencesChange({ ...preferences, ...patch })
  // the text is made as the app loads, so it reloads to show the new language
  const changeLanguage = (language: Language) =>
    bridge.setLanguage(language).then(
      () => location.reload(),
      (error) => setLanguageError(ipcErrorMessage(error)),
    )
  const switchOkrMode = (isOn: boolean) => {
    setOkrError(null)
    onOkrModeChange(isOn).catch((error) => setOkrError(ipcErrorMessage(error)))
  }

  return (
    <SettingsPage title={words.title}>
      <SettingsSection title={words.appearance}>
        <SettingsRow id="theme" label={words.theme}>
          <SettingsSelect
            id="theme"
            value={preferences.theme}
            options={THEMES}
            onChange={(theme) => change({ theme })}
          />
        </SettingsRow>
        <SettingsRow id="font-size" label={words.fontSize}>
          <SettingsSelect
            id="font-size"
            value={preferences.fontSize}
            options={FONT_SIZES}
            onChange={(fontSize) => change({ fontSize })}
          />
        </SettingsRow>
        <SettingsRow id="accent" label={words.accent} hint={words.accentHint}>
          <SettingsSelect
            id="accent"
            value={preferences.accent}
            options={ACCENTS}
            onChange={(accent) => change({ accent })}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={words.chat}>
        <SettingsRow id="send-key" label={words.sendKey} hint={words.sendKeyHint}>
          <Switch
            id="send-key"
            isOn={preferences.sendKey === 'mod-enter'}
            onChange={(isOn) => change({ sendKey: isOn ? 'mod-enter' : 'enter' })}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={words.region}>
        <SettingsRow
          id="language"
          label={words.language}
          hint={languageError && <span className="text-danger">{languageError}</span>}
        >
          <SettingsSelect id="language" value={currentLanguage()} options={LANGUAGES} onChange={changeLanguage} />
        </SettingsRow>
        <SettingsRow label={words.timezone} hint={words.timezoneHint}>
          <span className="shrink-0 text-sm text-soft">{words.beijingTime}</span>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={words.developer}>
        <SettingsRow id="debug" label={words.debug} hint={words.debugHint}>
          <Switch id="debug" isOn={preferences.isDebug} onChange={(isDebug) => change({ isDebug })} />
        </SettingsRow>
        <SettingsRow
          id="okr-mode"
          label={words.okrMode}
          hint={okrError ? <span className="text-danger">{okrError}</span> : words.okrModeHint}
        >
          <span className="flex shrink-0 items-center gap-2">
            <IconButton icon="help" label={words.okrGuide.title} onClick={() => setIsGuideOpen(true)} />
            <Switch id="okr-mode" isOn={isOkrOn} onChange={switchOkrMode} />
          </span>
        </SettingsRow>
      </SettingsSection>
      <AnimatePresence>
        {isGuideOpen && (
          <OkrGuide isOkrOn={isOkrOn} onTurnOn={() => switchOkrMode(true)} onClose={() => setIsGuideOpen(false)} />
        )}
      </AnimatePresence>
    </SettingsPage>
  )
}
