// A picture for each picture model (assets/models/<id>.webp), painted by that model, for the model picker
const FILES = Object.fromEntries(Object.entries(import.meta.glob('./assets/models/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url]))
export const modelCover = (id) => {
  const key = /nano-banana-3$/.test(id) ? 'nano-banana-3' : id
  const picture = FILES[key]
  return picture ? { picture, what: '由这个模型生成的样图' } : null
}
