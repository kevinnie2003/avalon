// 记录：计分表。一行一次组队，格子里是每个人的票，黄铜圈是队员，底色是队长
import { Fragment } from 'react'
import type { PublicGame } from '../../../shared/src/view'

export function History({ game }: { game: PublicGame }) {
  if (game.proposals.length === 0) return <div className="center faint" style={{ padding: 24 }}>—</div>
  const seats = game.names.map((_, i) => i)
  const quests = [...new Set(game.proposals.map((p) => p.quest))]
  return (
    <table className="sheetgrid">
      <thead>
        <tr><th />{seats.map((i) => <th key={i}>{i + 1}</th>)}</tr>
      </thead>
      <tbody>
        {quests.map((q) => {
          const result = game.quests[q]
          const lady = q >= 1 && q <= 3 && result ? game.ladyChecks[q - 1] : undefined
          const flip = q >= 2 ? game.loyaltyFlips[q - 2] : undefined
          const notes = [
            flip === 'switch' ? '换边' : '',
            result?.excalibur?.target != null ? `剑 ${result.excalibur.holder + 1}→${result.excalibur.target + 1}` : '',
            lady ? `湖 ${lady.holder + 1}→${lady.target + 1}` : '',
          ].filter(Boolean)
          return (
            <Fragment key={q}>
              {game.proposals.filter((p) => p.quest === q).map((p) => (
                <tr key={p.attempt}>
                  <td className="q num">{q + 1}.{p.attempt + 1}</td>
                  {seats.map((i) => {
                    const v = p.votes?.[i]
                    const cls = ['v', v === true ? 'y' : v === false ? 'n' : '', p.team.includes(i) ? 'in' : ''].join(' ')
                    return (
                      <td key={i} className={i === p.leader ? 'lead' : ''}>
                        <span className={cls}>{v === true ? '✓' : v === false ? '✕' : ''}</span>
                      </td>
                    )
                  })}
                </tr>
              ))}
              {result && (
                <tr className="result">
                  <td />
                  <td colSpan={seats.length}>
                    <span className={result.success ? 'azure' : 'gules'}>{result.success ? '成功' : `失败 ×${result.fails}`}</span>
                    {notes.length > 0 && <span className="faint">　{notes.join('　')}</span>}
                  </td>
                </tr>
              )}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}
