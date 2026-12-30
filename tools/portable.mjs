// Embedded in SplatLab.html. Only the selected scene is read from disk.
const scene = new URLSearchParams(location.search).get('scene')
const key = ['class', 'classic', 'room'].includes(scene) ? scene : 'class'
const status = document.getElementById('status')

function decode(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text)
  const raw = atob(text), data = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i)
  return data
}

try {
  status.textContent = '正在读取本地地图与实拍帧…'
  await new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = './assets/' + key + '.js'
    script.onload = resolve
    script.onerror = () => reject(Error('请先完整解压，保留 SplatLab.html 旁的 assets 文件夹。'))
    document.head.append(script)
  })

  // The source application reads five binary/JSON assets and decodes JPEGs.
  // Only its generated modules use these adapters. No global fetch override.
  globalThis.replayFile = async path => {
    const encoded = globalThis.replayData[path]
    if (!encoded) throw Error('缺少文件 ' + path)
    const bytes = decode(encoded)
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')))
  }
  globalThis.replayPhoto = path => 'data:image/jpeg;base64,' + globalThis.replayData[path]
  if (typeof DecompressionStream === 'undefined') throw Error('请使用新版 Edge、Chrome、Firefox 或 Safari。')
  await import('splat/app.mjs')
  // Camera textures, frames and typed arrays now own the decoded data.
  delete globalThis.replayData
} catch (error) {
  status.textContent = '无法启动回放。' + error.message
  status.classList.add('bad')
  document.getElementById('detail').textContent = '请检查解压目录，并使用支持 WebGL 2 的新版浏览器。'
  console.error(error)
}
