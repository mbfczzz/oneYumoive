// 开拍前的票：多少积分、拍完还剩多少、什么样子。open(报价) 返回点没点头；积分不够、点了换成够得着的那一档，返回 'fit'
const ui = require('../../lib/ui'), api = require('../../lib/api')
Component({
  options: { styleIsolation: 'isolated' },
  data: { show: false, q: null, pics: [], facts: [], short: false, say: '', to: '' },
  methods: {
    open(q) {
      const facts = [{ k: '时长', v: `${q.secs} 秒` }, { k: '比例', v: ui.SHAPE[q.aspect] || q.aspect }, { k: '清晰度', v: q.tier_name }, { k: '模型', v: q.model_name }]
      const short = q.balance < q.points, f = short && q.fit, to = f ? [f.model === q.model ? '' : `${f.model_name} `, f.secs === q.secs ? '' : `${f.secs} 秒`, f.tier === q.tier ? '' : f.tier_name].filter(Boolean).map((x) => x.trim()).join('、').replace(/^(?=[A-Za-z\d])/, '\u00a0' /* 按钮上写“改成 5 秒”，普通的空格会被吃掉 */).replace(/([A-Za-z\d])$/, '$1 ') : ''
      const say = short ? `这次要 ${q.points} 积分，你有 ${q.balance} 积分，还差 ${q.points - q.balance} 积分。${f ? `改成${to}就够，只要 ${f.points} 积分。` : ''}` : `现在有 ${q.balance} 积分，拍完还剩 ${q.balance - q.points} 积分。${q.usual_ms ? `大约要等 ${ui.spell(q.usual_ms)}。` : ''}没有拍成会退回积分。`
      this.setData({ q, facts, sort: [q.style_name, q.kind_name, q.lines ? '有台词' : ''].filter(Boolean).join('，'), pics: (q.pics || []).map((x) => ({ n: x.name, m: ui.fit(x.r, 0.81), url: api.full(x.url) })), short, say, to, show: true }); return new Promise((ok) => { this.done = ok })
    },
    end(v) { this.setData({ show: false }); const f = this.done; this.done = null; if (f) f(v) },
    /** 连点两下“生成视频”，第二下不会当成点了头：票升上来停稳之前点不到（sheet.js） */
    yes() { this.end(true) }, no() { this.end(false) }, fit() { this.end('fit') }
  }
})
