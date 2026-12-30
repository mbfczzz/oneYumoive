// 报价 → 看票 → 点头 → 下单，创作页和作品页都走这里。返回片子的编号；他没点头、积分不够返回空。known(片子, 换成了哪一档) 让页面把草稿跟上；alive 是 take.turn 给的，说他还在不在这一页等着；now() 给出眼前这一页要拍的样子：算价钱的工夫他又改了的，照改过的再算一次，给不出来的（正在换种类、又缺了什么）不出票
const api = require('./api'), ui = require('./ui'), app = getApp()
async function take(page, body, known, alive, now) {
  for (;;) {
    // 草稿指着的那一条已经删掉了：当新的一条来拍
    const q = await api.post('mini/price', body).catch((e) => { if (e.status !== 404 || !body.film) throw e; body.film = ''; return api.post('mini/price', body) }); if (alive && !alive()) return ''; body.film = q.film; if (known) known(q.film)
    const n = now ? now() : body; if (!n) return ''; if (Object.keys(n).some((k) => k !== 'film' && JSON.stringify(n[k]) !== JSON.stringify(body[k]))) { body = { ...n, film: q.film }; continue }
    const yes = await page.selectComponent('#ticket').open(q); if (!yes) return ''; if (alive) alive(true)
    if (yes === 'fit') { body.secs = q.fit.secs; body.model = q.fit.model; body.tier = q.fit.tier; if (known) known(q.film, q.fit); continue }
    // 网断了不知道送没送到：拿同一个编号再送，送到过的不会再拍一遍、再扣一次
    for (const request = api.uuid(); ;) {
      try { ui.busy('正在开拍'); const r = await api.post('mini/shoot', { quote: q.quote, request }); ui.busy(''); app.sync().catch(() => {}); return r.film } catch (e) {
        ui.busy(''); if (e.code === 'net') { if (await ui.ask('没有收到结果', '网络断了一下，不知道送没送到。再送一次不会重复扣积分。', '再送一次', '先不送', { ic: 'i-again' })) continue; return '' }
        if (e.code === 'same') { await ui.tell('已经在拍了', e.message); return q.film } if (['quote_expired', 'quote_stale'].includes(e.code)) { await ui.tell('重新看一下价钱', e.message); break } throw Object.assign(e, { sure: true }) // 点过头的没成，切出去过也要告诉他
      }
    }
  }
}
/** 一趟：走开了、又点了别的，算好的价钱就不要了。alive(true)：他刚在票上点了一下，人就在这一页，看票的时候切出去过也算数 */
take.turn = (page) => { let my = (page.turn = (page.turn || 0) + 1); return (here) => { if (here) my = page.turn = (page.turn || 0) + 1; return page.on && my === page.turn } }
module.exports = take
