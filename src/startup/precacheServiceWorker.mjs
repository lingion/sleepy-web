import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

/** 教务院校目录体积大且网页端用不到离线, 含它的分包不预缓存 (首次打开时仍按运行时缓存) */
const SCHOOL_DIRECTORY = /\/views\/jw\/school[^/]*\.json$/

export function precacheList(bundle) {
  return Object.values(bundle)
    .filter(item => item.type === 'chunk'
      ? !Object.keys(item.modules).some(id => SCHOOL_DIRECTORY.test(id))
      : item.fileName.endsWith('.css'))
    .map(item => `./${item.fileName}`)
    .sort()
}

export function injectServiceWorker(source, buildId, files) {
  const idLine = "const BUILD_ID = 'dev'", listLine = 'const PRECACHE = []'
  if (!source.includes(idLine) || !source.includes(listLine)) throw Error('sw.js 缺少构建注入点')
  return source
    .replace(idLine, () => `const BUILD_ID = ${JSON.stringify(buildId)}`)
    .replace(listLine, () => `const PRECACHE = ${JSON.stringify(files)}`)
}

/** 构建时给 dist/sw.js 写入版本号与预缓存清单 */
export function precacheServiceWorker() {
  let config, files, buildId
  return {
    name: 'sleepy-precache-service-worker',
    apply: 'build',
    configResolved(value) { config = value },
    generateBundle: { order: 'post', handler(_options, bundle) {
      files = precacheList(bundle)
      // 排在启动引导插件之后, 此时 index.html 已是最终内容
      buildId = createHash('sha256').update(String(bundle['index.html']?.source)).update(files.join('\n')).digest('hex').slice(0, 12)
    } },
    closeBundle() {
      if (!files) return
      const file = path.resolve(config.root, config.build.outDir, 'sw.js')
      const source = fs.readFileSync(file, 'utf8')
      // 版本号并入 sw.js 自身内容, 只改 worker 逻辑时也会换桶
      const id = createHash('sha256').update(buildId).update(source).digest('hex').slice(0, 12)
      fs.writeFileSync(file, injectServiceWorker(source, id, files))
    },
  }
}
