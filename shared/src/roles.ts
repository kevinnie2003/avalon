// 角色、阵营和说明。说明是我们自己的话，不照搬官方文字
export type Team = 'good' | 'evil'

export type Role =
  | 'merlin'
  | 'percival'
  | 'servant'
  | 'lancelotGood'
  | 'assassin'
  | 'morgana'
  | 'mordred'
  | 'oberon'
  | 'minion'
  | 'lancelotEvil'

export const ROLES: Role[] = ['merlin', 'percival', 'servant', 'lancelotGood', 'assassin', 'morgana', 'mordred', 'oberon', 'minion', 'lancelotEvil']

export const ROLE_TEAM: Record<Role, Team> = {
  merlin: 'good',
  percival: 'good',
  servant: 'good',
  lancelotGood: 'good',
  assassin: 'evil',
  morgana: 'evil',
  mordred: 'evil',
  oberon: 'evil',
  minion: 'evil',
  lancelotEvil: 'evil',
}

export const ROLE_NAME: Record<Role, string> = {
  merlin: '梅林',
  percival: '派西维尔',
  servant: '忠臣',
  lancelotGood: '好兰斯洛特',
  assassin: '刺客',
  morgana: '莫甘娜',
  mordred: '莫德雷德',
  oberon: '奥伯伦',
  minion: '爪牙',
  lancelotEvil: '坏兰斯洛特',
}

export const TEAM_NAME: Record<Team, string> = { good: '好人', evil: '坏人' }

/** 角色说明：一句话讲清楚这个角色知道什么、要干什么 */
export const ROLE_DESC: Record<Role, string> = {
  merlin: '开局就知道哪些人是坏人（莫德雷德除外）。要把好人往对的方向带，但别让坏人看出你是谁：好人赢下三个任务后，刺客还有一次机会刺杀你。',
  percival: '开局看到两个人，其中一个是梅林，另一个是莫甘娜，你分不清。保护真梅林，别被假的骗了。',
  servant: '什么也不知道，只能靠发言、组队和投票找出坏人。',
  lancelotGood: '开局是好人，什么也不知道。从第三个任务起，每轮开始会翻一张忠诚卡，翻到“换边”时你和坏兰斯洛特交换阵营。',
  assassin: '坏人，认识其他坏人（奥伯伦除外）。好人赢下三个任务后，由你指认一个人，指中梅林坏人就翻盘。',
  morgana: '坏人，认识其他坏人（奥伯伦除外）。派西维尔会把你和梅林一起看到，冒充梅林把他带偏。',
  mordred: '坏人，认识其他坏人（奥伯伦除外）。梅林看不到你，你是藏得最深的那个。',
  oberon: '坏人，但你不认识其他坏人，他们也不认识你。梅林能看到你。',
  minion: '坏人，认识其他坏人（奥伯伦除外），没有别的能力。',
  lancelotEvil: '开局是坏人，和其他坏人互相认识（奥伯伦除外），梅林也能看到你。翻到“换边”时你和好兰斯洛特交换阵营。',
}

/** 可以有好几个的角色，其他角色每局最多一个 */
export const REPEATABLE: ReadonlySet<Role> = new Set<Role>(['servant', 'minion'])
