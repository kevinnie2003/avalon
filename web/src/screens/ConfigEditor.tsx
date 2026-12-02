// 房主选人数、角色和玩法；其他人只看
import { MAX_PLAYERS, MIN_PLAYERS, TEAM_SIZE, defaultConfig, fillRoles, validateConfig, type GameConfig } from '../../../shared/src/config'
import { ROLE_NAME, type Role } from '../../../shared/src/roles'
import { send, showError } from '../net/room'

/** 可以开关的角色：梅林和刺客一起，两个兰斯洛特一起 */
const TOGGLES: { key: string; label: string; roles: Role[]; tone: 'good' | 'evil' }[] = [
  { key: 'merlin', label: '梅林 / 刺客', roles: ['merlin', 'assassin'], tone: 'good' },
  { key: 'percival', label: '派西维尔', roles: ['percival'], tone: 'good' },
  { key: 'morgana', label: '莫甘娜', roles: ['morgana'], tone: 'evil' },
  { key: 'mordred', label: '莫德雷德', roles: ['mordred'], tone: 'evil' },
  { key: 'oberon', label: '奥伯伦', roles: ['oberon'], tone: 'evil' },
  { key: 'lancelot', label: '兰斯洛特', roles: ['lancelotGood', 'lancelotEvil'], tone: 'good' },
]

const VARIANTS: { key: 'lady' | 'excalibur' | 'earlyAssassin'; label: string }[] = [
  { key: 'lady', label: '湖中仙女' },
  { key: 'excalibur', label: '王者之剑' },
  { key: 'earlyAssassin', label: '提前刺杀' },
]

const specialsOf = (c: GameConfig): Role[] => c.roles.filter((r) => r !== 'servant' && r !== 'minion')

function Count({ config }: { config: GameConfig }) {
  const size = TEAM_SIZE[config.players]
  const count = (r: Role) => config.roles.filter((x) => x === r).length
  return (
    <div className="count">
      <span className="azure"><span className="num">{size.good}</span> 好</span>
      <span className="gules"><span className="num">{size.evil}</span> 坏</span>
      <span className="faint">忠臣 {count('servant')}　爪牙 {count('minion')}</span>
    </div>
  )
}

export function ConfigSummary({ config }: { config: GameConfig }) {
  const specials = specialsOf(config)
  return (
    <div className="stack tight">
      <Count config={config} />
      <div className="toggles">
        {specials.map((r, i) => <span key={i} className={`toggle on ${r === 'merlin' || r === 'percival' || r === 'lancelotGood' ? 'good' : 'evil'}`}>{ROLE_NAME[r]}</span>)}
        {VARIANTS.filter((v) => config[v.key]).map((v) => <span key={v.key} className="toggle on rule">{v.label}</span>)}
      </div>
    </div>
  )
}

export function ConfigEditor({ config }: { config: GameConfig }) {
  const specials = specialsOf(config)

  const update = (next: GameConfig) => {
    const bad = validateConfig(next)
    if (bad) return showError(bad)
    send({ type: 'config', config: next })
  }

  const setPlayers = (n: number) => {
    const roles = fillRoles(n, specials)
    update(roles ? { ...config, players: n, roles } : { ...defaultConfig(n), excalibur: config.excalibur, earlyAssassin: config.earlyAssassin })
  }

  const toggle = (t: (typeof TOGGLES)[number]) => {
    const on = t.roles.every((r) => specials.includes(r))
    let next = on ? specials.filter((r) => !t.roles.includes(r)) : [...specials, ...t.roles]
    // 没有梅林时派西维尔没意义，一起拿掉
    if (t.key === 'merlin' && on) next = next.filter((r) => r !== 'percival')
    if (t.key === 'percival' && !on && !next.includes('merlin')) next = [...next, 'merlin', 'assassin']
    const roles = fillRoles(config.players, next)
    if (!roles) return showError('坏人位置不够')
    update({ ...config, roles, earlyAssassin: config.earlyAssassin && roles.includes('assassin') })
  }

  return (
    <div className="stack">
      <div className="row between">
        <div className="stepper">
          <button onClick={() => setPlayers(config.players - 1)} disabled={config.players <= MIN_PLAYERS} aria-label="少一人">−</button>
          <span className="num">{config.players}</span>
          <button onClick={() => setPlayers(config.players + 1)} disabled={config.players >= MAX_PLAYERS} aria-label="多一人">+</button>
          <span className="muted">人</span>
        </div>
        <button className="text-btn" onClick={() => update({ ...defaultConfig(config.players) })}>推荐</button>
      </div>
      <Count config={config} />
      <div className="toggles">
        {TOGGLES.map((t) => {
          const on = t.roles.every((r) => specials.includes(r))
          return <button key={t.key} className={`toggle ${on ? `on ${t.tone}` : ''}`} aria-pressed={on} onClick={() => toggle(t)}>{t.label}</button>
        })}
      </div>
      <div className="toggles">
        {VARIANTS.map((v) => (
          <button key={v.key} className={`toggle ${config[v.key] ? 'on rule' : ''}`} aria-pressed={config[v.key]}
            disabled={v.key === 'earlyAssassin' && !config.roles.includes('assassin')}
            onClick={() => update({ ...config, [v.key]: !config[v.key] })}>{v.label}</button>
        ))}
      </div>
    </div>
  )
}
