// 怎么玩：一局的流程、人数配置、角色、扩展规则。首页单独一页，房间里在抽屉里打开
import { useEffect, useRef, type ReactNode } from 'react'
import { MAX_REJECTS, QUEST_SIZES, TEAM_SIZE, failsNeeded, type GameConfig } from '../../../shared/src/config'
import type { Phase } from '../../../shared/src/engine'
import { ROLES, ROLE_DESC, ROLE_NAME, ROLE_TEAM, type Role } from '../../../shared/src/roles'
import { go } from '../nav'
import { Bar } from '../ui/kit'

type Step = 'see' | 'propose' | 'vote' | 'quest' | 'assassin'

const STEPS: { key: Step; title: string; body: ReactNode }[] = [
  { key: 'see', title: '看身份', body: <>开局后按住“按住看身份”。梅林、派西维尔和坏人会看到一些人，其他人什么也不知道。</> },
  { key: 'propose', title: '组队', body: <>戴皇冠的是队长，点座位挑出这个任务要的人数，可以挑自己，挑好了点“发车”。每次组队后队长顺时针换给下一个人。</> },
  { key: 'vote', title: '投票', body: <>所有人对这支队伍投赞成或反对，过半数赞成才出发，平票算否决。否决了就换队长重新组队，同一个任务连续 {MAX_REJECTS} 次否决，坏人直接赢。</> },
  { key: 'quest', title: '做任务', body: <>队员暗中出“成功”或“失败”，好人只能出成功。只公布失败的张数，有一张失败任务就失败。7 人以上的第 4 个任务要两张失败才算失败。</> },
  { key: 'assassin', title: '刺杀梅林', body: <>好人先完成三个任务时，坏人可以商量，由刺客指认一个人。指中梅林坏人翻盘，指错好人赢。</> },
]

const PHASE_STEP: Partial<Record<Phase, Step>> = { propose: 'propose', vote: 'vote', quest: 'quest', excalibur: 'quest', assassin: 'assassin' }

const EXTRAS: { key: 'lady' | 'excalibur' | 'earlyAssassin' | 'lancelot'; title: string; body: string }[] = [
  { key: 'lady', title: '湖中仙女', body: '开局在第一个队长右手边的人手上。第 2、3、4 个任务结束后，拿着仙女的人查验一个人是好是坏（只有他自己看到），然后把仙女交给被查的人。拿过仙女的人不能被查。' },
  { key: 'excalibur', title: '王者之剑', body: '队长组队时把剑交给一名队员（不能给自己）。大家出完牌后，拿剑的人可以把另一名队员的牌翻成相反的，翻之前他能看到原来那张。' },
  { key: 'earlyAssassin', title: '提前刺杀', body: '刺客不用等到最后，任何时候都可以出手（在“⋯”里）。指中梅林坏人赢，指错好人赢，所以只有一次机会。' },
  { key: 'lancelot', title: '兰斯洛特', body: '好坏兰斯洛特各一个。从第 3 个任务开始，每个任务开始时翻一张忠诚卡（共 5 张，2 张“换边”），翻到换边时两人交换阵营。' },
]

export function GuidePage() {
  return (
    <>
      <Bar title="怎么玩" onBack={() => (history.length > 1 ? history.back() : go({ page: 'home' }))} />
      <Guide />
    </>
  )
}

/** 有 config 时只讲这一局用到的角色和规则，并标出当前人数；有 phase 时标出现在走到哪一步 */
export function Guide({ config, phase }: { config?: GameConfig; phase?: Phase }) {
  const now = phase ? PHASE_STEP[phase] : undefined
  const nowRef = useRef<HTMLLIElement>(null)
  useEffect(() => { nowRef.current?.scrollIntoView({ block: 'center' }) }, [])

  const roles: Role[] = config ? ROLES.filter((r) => config.roles.includes(r)) : ROLES
  const lancelot = config ? config.roles.includes('lancelotGood') : true
  const extras = EXTRAS.filter((x) => !config || (x.key === 'lancelot' ? lancelot : config[x.key]))

  return (
    <div className="guide">
      <section>
        <div className="goal">
          <div><b className="azure">好人</b>完成三个任务，并且藏好梅林</div>
          <div><b className="gules">坏人</b>让三个任务失败，或者刺中梅林</div>
        </div>
      </section>

      <section>
        <h2>一局怎么走</h2>
        <ol className="steps">
          {STEPS.map((s) => (
            <li key={s.key} ref={s.key === now ? nowRef : undefined} className={s.key === now ? 'now' : ''}>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
        <p className="muted small">组队、投票、做任务重复进行，直到一方赢下三个任务。</p>
      </section>

      <section>
        <h2>人数配置</h2>
        <table className="cfg">
          <thead>
            <tr><th>人数</th><th className="azure">好</th><th className="gules">坏</th><th colSpan={5}>每个任务的人数</th></tr>
          </thead>
          <tbody>
            {Object.keys(TEAM_SIZE).map(Number).map((n) => (
              <tr key={n} className={config?.players === n ? 'now' : ''}>
                <td className="num">{n}</td>
                <td className="num azure">{TEAM_SIZE[n].good}</td>
                <td className="num gules">{TEAM_SIZE[n].evil}</td>
                {QUEST_SIZES[n].map((size, q) => (
                  <td key={q} className="num">{size}{failsNeeded(n, q) > 1 && <sup>*</sup>}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">* 要两张失败才算失败</p>
      </section>

      <section>
        <h2>{config ? '这局的角色' : '角色'}</h2>
        <div className="roles">
          {roles.map((r) => (
            <div key={r}>
              <h3 className={ROLE_TEAM[r] === 'evil' ? 'gules' : 'azure'}>{ROLE_NAME[r]}</h3>
              <p>{ROLE_DESC[r]}</p>
            </div>
          ))}
        </div>
      </section>

      {extras.length > 0 && (
        <section>
          <h2>{config ? '这局的扩展' : '扩展规则'}</h2>
          <div className="roles">
            {extras.map((x) => (
              <div key={x.key}>
                <h3 className="brass">{x.title}</h3>
                <p>{x.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
