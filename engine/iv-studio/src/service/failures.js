// A failed render in plain words: what happened, why, and a button for each thing that helps. The message as it came
// is kept and shown under Details.
//
// explainFailure(text) -> { id, title, why, fixes: [{ id, label }], raw }, or null when the message isn't one it knows
// (the page then shows the message itself). The window (components/Failure.jsx) handles the fix ids relay-settings,
// free-space and try-again.

// The relay may already have charged for it (server/src/relay.rs UNSURE and HELD): never sent again on its own, and never
// told as something that is safe to do over.
export const inDoubt = (text) => /提交结果不明|核对之前先别重做|找不到这个任务|可能已经(开始生成|扣)|先到(中转站|模型服务)(后台)?(查看|看)|超过 \d+ 分钟(还没做完|没有完成)/.test(String(text || ''))
// What the relay has taken it makes, and charges for, whatever is pressed here. So it is followed to its end and kept, and
// can't be deleted before that.
export const STILL = '模型服务还在做这个，停不下来，也会照样扣积分。等它做完再删。'
// Nothing that costs points starts without the yes given in the window, or on the assistant's card
export const needsYes = (spend) => {
  if (!spend?.approved) throw Object.assign(new Error('这一步要扣减积分，还没有确认。'), { code: 'spend_not_approved' })
}
const RELAY = { id: 'relay-settings', label: '打开模型服务设置' }
const AGAIN = { id: 'try-again', label: 'Try again' }
const RULES = [
  {
    id: 'in-doubt',
    test: { test: inDoubt },
    title: '说不准有没有扣积分',
    why: '模型服务可能已经收了这一单，积分也可能先扣着。请让管理员到模型服务后台核对，确认没有扣或者已经退回，再重新生成。',
    fixes: []
  },
  {
    id: 'missing-model',
    test: /model[_ ]not[_ ]found|model .* (not found|does not exist)|no available channel|unsupported model|模型不存在|无可用渠道|没有能用的.*模型|没有开通.*模型/i,
    title: '还没有开通这个模型',
    why: '模型可能下架了，或者这个密钥不能用它。到设置里点“保存并刷新模型”，再换一个模型试试。',
    fixes: [RELAY, AGAIN]
  },
  {
    id: 'disk-full',
    test: /no space left|enospc|disk (is )?full|not enough (disk )?space/i,
    title: '服务器的硬盘满了',
    why: '没有地方保存生成的视频。删掉一些不用的素材再试一次。',
    fixes: [{ id: 'free-space', label: '查看占用的空间' }]
  },
  {
    id: 'credits',
    test: /insufficient (credits|balance|funds|quota|user quota)|payment required|\b402\b|not enough credits|out of credits|credit balance|余额不足|额度不足|积分不足/i,
    title: '模型服务余额不够',
    why: '充值以后再试一次。没有生成的部分不会扣费。',
    fixes: [AGAIN]
  },
  {
    id: 'sign-in',
    test: /unauthori[sz]ed|\b401\b|invalid api key|api key (is )?(missing|invalid|expired)|please (log|sign) in|forbidden|\b403\b|无效的令牌/i,
    title: '模型服务没有接受密钥',
    why: '密钥可能填错、过期，或者没有这个模型的权限。请在网站的设置里检查。',
    fixes: [RELAY, AGAIN]
  },
  {
    id: 'busy',
    test: /\b429\b|rate limit|too many requests|请求过于频繁|排队已满/i,
    title: '模型服务现在太忙',
    why: '同一时间的请求太多，被挡了回来。过一两分钟再试。',
    fixes: [AGAIN]
  },
  {
    id: 'moderation',
    test: /content (policy|moderation)|moderat(ed|ion)|safety (filter|system)|flagged|sensitive content|nsfw.*(blocked|detected)|敏感|违规|审核/i,
    title: '模型拒绝了这个画面',
    why: '模型自己的内容审核没有通过。换个说法，或者换几张参考图，一般就能过。',
    fixes: []
  },
  {
    id: 'unreachable',
    test: /econnrefused|econnreset|enotfound|etimedout|fetch failed|socket hang up|network (error|request failed)|didn.t answer|did not answer|connection (refused|reset|closed)|bad gateway|\b50[234]\b/i,
    title: '模型服务没有回应',
    why: '网络断了，或者模型服务正在重启。已经提交的任务不会重复扣费。',
    fixes: [AGAIN]
  },
  {
    id: 'bad-input',
    test: /cannot identify image|invalid (image|video)|moov atom not found|could not (open|read|decode)|failed to (open|read|decode)|corrupt/i,
    title: '有一个文件读不出来',
    why: '用到的图片或视频损坏了，或者格式不支持。换成 PNG、JPG 或 MP4 再试。',
    fixes: []
  }
]

export function explainFailure(text) {
  const raw = String(text || '').trim()
  const rule = raw && RULES.find((r) => r.test.test(raw))
  return rule ? { id: rule.id, title: rule.title, why: rule.why, fixes: rule.fixes, raw } : null
}
