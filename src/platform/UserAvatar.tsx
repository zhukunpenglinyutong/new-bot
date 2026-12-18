import { PALETTE } from '../../shared/bot'

interface Props {
  name: string
  size: number
}

/** 平台名录里的人：名字首字落在按名字挑的配色上（配色来自 PALETTE，与 Bot 同一个出处）。 */
export function UserAvatar({ name, size }: Props) {
  const sum = [...name].reduce((total, char) => total + char.charCodeAt(0), 0)
  const color = PALETTE[sum % PALETTE.length]
  return (
    <span
      title={name}
      style={{ background: color.value, width: size, height: size, fontSize: size * 0.42 }}
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white"
    >
      {name.slice(0, 1)}
    </span>
  )
}
