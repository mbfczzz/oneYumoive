// The audio side's tools: one card each on the Audio page (AudioHome.jsx), in this order, each its own page. needs:
// what a tool requires beyond IV Studio itself; credit: the models it runs on (credits.js has the full list).
export const AUDIO_TOOLS = [
  {
    page: 'voices',
    name: 'Voices',
    tag: 'A voice for every character',
    about: '描述一个不存在的声音，或上传录音，再交给角色。',
    needs: []
  },
  {
    page: 'lines',
    name: 'Lines',
    tag: 'Say it in their voice',
    about: '写一句台词，选一个音色，放进镜头里对口型。',
    needs: ['A voice from Voices']
  },
  {
    page: 'music',
    name: 'Music',
    tag: 'Songs and scores',
    about: '描述想要的音乐，可以加歌词，也可以改编已有的歌。',
    needs: []
  },
  {
    page: 'sounds',
    name: 'Sounds',
    tag: 'Effects, ambiences and loops',
    about: '描述一个声音，一次出几条，挑一条放进剪辑。',
    needs: []
  }
]

// The Audio home's Make bar hands its words to the tool it opens: giveWords before go(page), and the page takes them
// once when it opens (takeWords returns '' for any other page, and clears them either way).
let handoff = null
export const giveWords = (page, words) => {
  handoff = { page, words: String(words || '').trim() }
}
export function takeWords(page) {
  const h = handoff
  handoff = null
  return h && h.page === page ? h.words : ''
}
