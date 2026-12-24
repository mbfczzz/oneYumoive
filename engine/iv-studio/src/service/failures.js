// A failed render in plain words: what happened, why, and a button for each thing that helps. The message as it came
// is kept and shown under Details.
//
// explainFailure(text) -> { id, title, why, fixes: [{ id, label }], raw }, or null when the message isn't one it knows
// (the page then shows the message itself). The window (components/Failure.jsx) handles the fix ids relay-settings,
// free-space and try-again.

const RELAY = { id: 'relay-settings', label: '打开中转站设置' }
const AGAIN = { id: 'try-again', label: 'Try again' }
const RULES = [
  {
    id: 'missing-model',
    test: /model[_ ]not[_ ]found|model .* (not found|does not exist)|no available channel|unsupported model|模型不存在|无可用渠道|没有能用的.*模型/i,
    title: '中转站里没有这个模型',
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
    title: '中转站余额不够',
    why: '充值以后再试一次。没有生成的部分不会扣费。',
    fixes: [AGAIN]
  },
  {
    id: 'sign-in',
    test: /unauthori[sz]ed|\b401\b|invalid api key|api key (is )?(missing|invalid|expired)|please (log|sign) in|forbidden|\b403\b|无效的令牌/i,
    title: '中转站没有接受密钥',
    why: '密钥可能填错、过期，或者没有这个模型的权限。请在网站的设置里检查。',
    fixes: [RELAY, AGAIN]
  },
  {
    id: 'busy',
    test: /\b429\b|rate limit|too many requests|请求过于频繁|排队已满/i,
    title: '中转站现在太忙',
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
    title: '中转站没有回应',
    why: '网络断了，或者中转站正在重启。已经提交的任务不会重复扣费。',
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
