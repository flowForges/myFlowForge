import { describe, it, expect } from 'vitest'
import { suggestedReplies as s } from './suggestedReplies'

describe('suggestedReplies', () => {
  it('提示语 + 引用块(用户截图的写法)', () => {
    expect(s('都同意的话，直接回复：\n\n> 改链接，确认摄入，按重点写\n\n“按重点写”指把 KV Cache 写细。')).toEqual(['改链接，确认摄入，按重点写'])
    expect(s('**请回复：**\n> 第一行\n> 第二行')).toEqual(['第一行\n第二行'])
  })
  it('提示语 + 无语言代码块;有语言的是代码,不算', () => {
    expect(s('回复:\n```\n同意\n```')).toEqual(['同意'])
    expect(s('Reply with:\n```text\nyes\n```')).toEqual(['yes'])
    expect(s('回复:\n```bash\nrm -rf x\n```')).toEqual([])
  })
  it('行内引号,含并列选项', () => {
    expect(s('弄好后回我一句"签好了"，我再打包。')).toEqual(['签好了'])
    expect(s('你回复"不用私有接口"（或"用"），我就开始。')).toEqual(['不用私有接口', '用'])
    expect(s('回复类似「A，回车插话」这样就行')).toEqual(['A，回车插话'])
    expect(s('回复「继续」或者「停」')).toEqual(['继续', '停'])
  })
  it('★没有提示语的引用 / 引号不算', () => {
    expect(s('> 官方文档说可以\n\n点「重试」按钮，会显示「已允许」。')).toEqual([])
    expect(s('AI 的回复里引用了很多内容。然后点「重试」')).toEqual([])
    expect(s('结论如下：\n> 摘录')).toEqual([])
  })
  it('★「回复」当名词不算(真实对话里的误判)', () => {
    for (const t of [
      '从我们开始"回复"到回复结束"这段时间算；取最长的"那条',
      'Codex 的回复里带「在 Codex 中」',
      '模型的回复显示「回答中」',
      '在回复生成时会显示"主代理思考中…"、"回答中"',
      '我们的消息是回复 App 审核用的「回复 App 审核」',
      '检查回复后点「提交」',
    ]) expect(s(t), t).toEqual([])
  })
  it('★标点起头的是引号配错位,不算', () => {
    expect(s('请回复`，HEAD 是`')).toEqual([])
  })
  it('★否定的不算', () => {
    expect(s('不要回复「同意」')).toEqual([])
    expect(s('你不用回复：\n> 同意')).toEqual([])
  })
  it('代码块里的不算;去重;最多 4 条;太长不要', () => {
    expect(s('```md\n请回复「x」\n```')).toEqual([])
    expect(s('回复「a」\n回复「a」')).toEqual(['a'])
    expect(s([1, 2, 3, 4, 5].map(n => `回复「${n}」`).join('\n'))).toHaveLength(4)
    expect(s('回复：\n> ' + 'x'.repeat(600))).toEqual([])
  })
  it('★看不见的字符洗掉', () => {
    expect(s(`回复「同${String.fromCodePoint(0x202e)}意${String.fromCodePoint(0x200b)}」`)).toEqual(['同意'])
  })
})
