import esbuild from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ResolvedRemOptions } from './types'

/** 解析已构建的 runtime 模块（不暴露 src） */
function resolveRuntimeModulePath() {
    const self = fileURLToPath(import.meta.url)
    const dir = path.dirname(self)
    const preferCjs = self.endsWith('.cjs')
    const candidates = [
        path.join(dir, preferCjs ? 'runtime.cjs' : 'runtime.mjs'),
        path.join(dir, 'runtime.mjs'),
        path.join(dir, 'runtime.cjs'),
        // 仅本地未 build 时回退，不随包发布
        path.resolve(dir, '../src/runtime.ts')
    ]
    const found = candidates.find((p) => fs.existsSync(p))
    if (!found) {
        throw new Error(
            '[@saco/rem-plugin] 未找到 runtime 模块，请先在包目录执行 pnpm build'
        )
    }
    return found
}

/** 用已构建 runtime + 配置编译出可注入的 IIFE JS */
export function generateRuntimeCode(
    options: Pick<ResolvedRemOptions, 'designWidth' | 'rootValue' | 'minRoot' | 'maxRoot'>
) {
    const runtimeModulePath = resolveRuntimeModulePath()
    const isTs = runtimeModulePath.endsWith('.ts')

    const entry = [
        `import { createRemRuntime } from ${JSON.stringify(runtimeModulePath.replace(/\\/g, '/'))};`,
        `createRemRuntime(${JSON.stringify({
            designWidth: options.designWidth,
            rootValue: options.rootValue,
            minRoot: options.minRoot,
            maxRoot: options.maxRoot
        })});`
    ].join('\n')

    const result = esbuild.buildSync({
        stdin: {
            contents: entry,
            resolveDir: path.dirname(runtimeModulePath),
            sourcefile: 'saco-rem-entry.ts',
            loader: isTs ? 'ts' : 'js'
        },
        bundle: true,
        format: 'iife',
        platform: 'browser',
        write: false,
        minify: true
    })

    const file = result.outputFiles[0]
    if (!file) {
        throw new Error('[@saco/rem-plugin] runtime 编译失败：无输出文件')
    }
    return file.text
}

/** 写入业务项目中的 runtime 文件 */
export function writeRuntimeFile(filePath: string, code: string) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, code, 'utf8')
}

export function getRuntimeCachePath(projectRoot: string, fileName: string) {
    return path.resolve(projectRoot, 'node_modules/.cache/@saco/rem-plugin', fileName)
}
