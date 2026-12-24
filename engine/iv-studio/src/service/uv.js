// uv, the small tool that gives Shinobi (the auto editor) its own Python. Downloaded once into the data folder.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

const WIN = process.platform === 'win32'
// uv's own release builds, checked against the SHA-256 uv publishes next to each. The Linux and Mac ones unpack
// into a folder.
export const UV_BUILDS = {
  win32: { url: 'https://github.com/astral-sh/uv/releases/download/0.13.0/uv-x86_64-pc-windows-msvc.zip', sha256: '088962f9e7b7bd9ea740c04c650b2a21c8928c345bd99ac24350dc924dba656c', file: 'uv.zip' },
  linux: { url: 'https://github.com/astral-sh/uv/releases/download/0.13.0/uv-x86_64-unknown-linux-gnu.tar.gz', sha256: '1468ebd5a5541121837c5a2817b9972ba6090fa6caa3d142620850a47fb75154', file: 'uv.tar.gz', strip: 1 },
  'darwin-arm64': { url: 'https://github.com/astral-sh/uv/releases/download/0.13.0/uv-aarch64-apple-darwin.tar.gz', sha256: 'a9c1b29002cf3c83f07fa9cd8a887a3be0107d90e23189721221e7257db8e3d6', file: 'uv.tar.gz', strip: 1 },
  'darwin-x64': { url: 'https://github.com/astral-sh/uv/releases/download/0.13.0/uv-x86_64-apple-darwin.tar.gz', sha256: '5f44dcbde809b632f47c36fadb241cb4d6f9af71d0c8f172b5d2026d3dde742c', file: 'uv.tar.gz', strip: 1 }
}
export const UV = { version: '0.13.0', ...(UV_BUILDS[process.platform === 'darwin' ? `darwin-${process.arch}` : process.platform] || UV_BUILDS.linux) }

export class Uv {
  constructor({ dataDir, onLog }) {
    this.dir = path.join(dataDir, 'cloud') // the folder name older copies used, so a finished download still counts
    this.onLog = onLog || (() => {})
  }
  get uvExe() {
    return path.join(this.dir, 'uv', WIN ? 'uv.exe' : 'uv')
  }
  uvEnv = () => ({ UV_PYTHON_INSTALL_DIR: path.join(this.dir, 'python'), UV_CACHE_DIR: path.join(this.dir, 'uv-cache') })
  async ensureUv() {
    fs.mkdirSync(path.join(this.dir, 'uv'), { recursive: true })
    if (!fs.existsSync(this.uvExe)) {
      this.onLog('Downloading uv (Python manager)…')
      const zip = path.join(this.dir, UV.file)
      const res = await fetch(UV.url)
      if (!res.ok) throw new Error(`Could not download uv (${res.status}).`)
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(zip))
      const sum = createHash('sha256').update(fs.readFileSync(zip)).digest('hex')
      if (sum !== UV.sha256) {
        fs.rmSync(zip, { force: true })
        throw new Error('The uv download did not match its published checksum.')
      }
      // Windows' own tar (bsdtar) unpacks zips; a GNU tar earlier on PATH (Git's) can't, and reads C: as a host
      const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
      await this.exec(tar, ['-xf', zip, '-C', path.join(this.dir, 'uv'), ...(UV.strip ? [`--strip-components=${UV.strip}`] : [])])
      if (!WIN) fs.chmodSync(this.uvExe, 0o755)
      fs.rmSync(zip, { force: true })
    }
    return this.uvExe
  }

  exec(cmd, args, { cwd, env = {}, quiet = false, secret = false, onSpawn, onText, onLine } = {}) {
    return new Promise((resolve, reject) => {
      if (cwd) fs.mkdirSync(cwd, { recursive: true })
      const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, windowsHide: true })
      onSpawn?.(p)
      let out = ''
      const take = (buf) => {
        const text = buf.toString()
        out += text
        onText?.(out)
        for (const line of text.split(/\r?\n/)) {
          if (!line.trim()) continue
          if (!quiet) this.onLog(line.trim())
          onLine?.(line.trim())
        }
      }
      p.stdout.on('data', take)
      p.stderr.on('data', take)
      p.on('error', reject)
      p.on('close', (code) => {
        if (code === 0) return resolve(out)
        const tail = out.trim().split(/\r?\n/).slice(-6).join('\n')
        reject(new Error(`${path.basename(cmd)} ${secret ? args[0] : args.join(' ')} failed:\n${tail}`))
      })
    })
  }
}
