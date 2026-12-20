import { LayoutGroup } from 'motion/react'
import { MAIN_BOT_ID } from '../../shared/bot'
import { strings } from '../../shared/strings'
import { useSkills } from '../skills/SkillsContext'
import { SkillsTab } from '../skills/SkillsTab'
import { SkillUploader } from '../skills/SkillUploader'
import { useAbilities } from './AbilitiesContext'
import { DutyTab } from './DutyTab'
import { FlowsTab } from './FlowsTab'
import { Pill } from './PanelCard'

/** What the Bot 核心 tab shows: the duty, the flows or the skills. */
export type Ability = 'duty' | 'flows' | 'skills'

interface Props {
  ability: Ability
  onAbility: (ability: Ability) => void
}

/** The panel's Bot 核心 tab: why a bot is there and what it does (duty), and its ways of working, learned (flows) or installed (skills). */
export function AbilitiesTab({ ability, onAbility }: Props) {
  const { bot, bots, thread, onFill } = useAbilities()
  const { panel } = thread
  const words = strings().bot.panel.abilityKinds
  const counts = {
    duty: panel.duty.responsibilities.length || '',
    flows: panel.flows.length,
    skills: panel.skills.length,
  }
  const shared = useSkills().upload
  const upload = shared ? { ...shared, offer: shared.offer?.botId === bot.id ? shared.offer : null } : null // picked for another bot
  const content = () => {
    switch (ability) {
      case 'duty':
        return <DutyTab />
      case 'flows':
        return <FlowsTab botId={bot.id} flows={panel.flows} tasks={panel.tasks} onFill={onFill} />
      case 'skills':
        return <SkillsTab bot={bot} bots={bots} skills={panel.skills} onFill={onFill} upload={upload} />
      default:
        return ability satisfies never
    }
  }
  return (
    <>
      <div className="sticky top-10 z-10 flex items-center justify-between gap-1.5 bg-canvas pt-3.5">
        <LayoutGroup id="ability-kind">
          <div role="group" aria-label={words.label} className="flex gap-1.5">
            {(['duty', 'flows', 'skills'] as const).map((kind) => (
              <Pill key={kind} isOn={ability === kind} onClick={() => onAbility(kind)}>
                {words[kind]}
                <span className="text-xs opacity-60">{counts[kind]}</span>
              </Pill>
            ))}
          </div>
        </LayoutGroup>
        {ability === 'skills' && upload && (
          <SkillUploader
            botName={bot.name}
            isMain={bot.id === MAIN_BOT_ID}
            isPicking={upload.isPicking}
            onPick={upload.pick}
          />
        )}
      </div>
      {content()}
    </>
  )
}
