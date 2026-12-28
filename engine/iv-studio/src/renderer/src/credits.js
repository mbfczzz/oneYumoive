// 致谢：引擎用到的开源作品（设置 → 关于 → 开源致谢）。每一项写明是什么、谁做的、用在哪、什么许可。
export const CREDITS = [
  {
    group: '创作引擎',
    items: [
      { name: 'IV Studio', by: 'Infinite Variance', use: '镜头、剪辑、角色、声音和工具这些页面的底子，已改成走模型服务', licence: 'MIT', url: 'https://github.com/hollisorg/iv-studio' },
      { name: 'OpenKatana', by: 'rk0neki', use: '智能剪辑里的动态图形片', licence: 'Apache-2.0', url: 'https://github.com/rk0neki/OpenKatana' },
      { name: 'Slate', by: 'Sam Wasserman', use: '运镜与机位方案，以及提示词工具、连贯检查和分镜表的思路', licence: 'Apache-2.0', url: 'https://wassermanproductions.com' },
      { name: 'three.js', use: '场面调度的立体预演', licence: 'MIT', url: 'https://threejs.org' },
      { name: 'FFmpeg', use: '导出、裁剪、混音和读取素材', licence: 'GPL-3.0', url: 'https://ffmpeg.org' }
    ]
  },
  {
    group: '方法与思路',
    items: [
      { name: 'Directing workflow', by: 'Matthew Hollis', use: '调度、审看和写提示词的导演规则' },
      { name: 'Imagination Studio', by: 'keys、Sam Wasserman', use: '找出镜头里的跳切、检查首尾帧、导出到 Premiere 和达芬奇的思路（没有使用代码）', licence: 'Apache-2.0', url: 'https://github.com/drowzeys/Imagination-Studio-by-keys-Wasserman' },
      { name: 'Valtz', by: 'tgo-app-dev', use: '提示词检查、@ 提及和版本对比的思路（没有使用代码）', url: 'https://github.com/tgo-app-dev/valtz' },
      { name: 'Freefield', by: 'Sammir Femat', use: '声音和图片工具的做法', licence: 'MIT' }
    ]
  },
  {
    group: '程序与字体',
    items: [
      { name: 'React', use: '界面', licence: 'MIT', url: 'https://react.dev' },
      { name: 'Model Context Protocol SDK', use: '助手调用工具', licence: 'MIT', url: 'https://github.com/modelcontextprotocol/typescript-sdk' },
      { name: 'zod', use: '检查工具的输入', licence: 'MIT', url: 'https://zod.dev' },
      { name: 'Barlow、Barlow Condensed', by: 'Jeremy Tribby', use: '导出的标题字', licence: 'SIL OFL 1.1', url: 'https://github.com/jpt/barlow' },
      { name: 'DM Sans', by: 'Colophon Foundry', use: '正文西文字体', licence: 'SIL OFL 1.1', url: 'https://github.com/googlefonts/dm-fonts' },
      { name: 'JetBrains Mono', by: 'JetBrains', use: '等宽字体', licence: 'SIL OFL 1.1', url: 'https://www.jetbrains.com/lp/mono/' }
    ]
  }
]
