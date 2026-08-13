import path from 'node:path'
import pxtorem from 'postcss-pxtorem'
import type { RemPluginOptions, ResolvedRemOptions } from './types'

export const PLUGIN_NAME = 'saco-rem-plugin'
/** runtime 文件名 */
export const RUNTIME_FILE_NAME = 'saco-rem-runtime.js'
/** 开发服务器上的 runtime 路径 */
export const RUNTIME_DEV_PATH = '/@saco-rem/runtime.js'
/** 默认输出目录（相对 outDir） */
export const DEFAULT_OUTPUT_DIR = 'static/js'

export function resolveOptions(options: RemPluginOptions = {}): ResolvedRemOptions {
    return {
        outputDir: (options.output ?? DEFAULT_OUTPUT_DIR).trim().replace(/\\/g, '/'),
        designWidth: options.designWidth ?? 1920,
        rootValue: options.rootValue ?? 16,
        minRoot: options.minRoot ?? 12,
        maxRoot: options.maxRoot ?? 16,
        minPixelValue: options.minPixelValue ?? 2,
        selectorBlackList: options.selectorBlackList ?? ['.norem']
    }
}

/**
 * 将 output 规范为相对 outDir 的路径。
 * `dist/static/js` + outDir`dist` → `static/js`
 */
export function toOutRelative(output: string, outDir: string, root: string): string {
    const normalized = output.trim().replace(/\\/g, '/')
    // 已是相对 outDir 的简写（不含盘符、不以 dist 绝对路径表达时）
    const absOutDir = path.resolve(root, outDir)
    const absOutput = path.isAbsolute(normalized)
        ? normalized
        : path.resolve(root, normalized)
    const rel = path.relative(absOutDir, absOutput).replace(/\\/g, '/')

    if (!rel || rel === '.') return ''
    if (rel.startsWith('..')) {
        // 若用户直接写 static/js，相对 root 会跑出 outDir；再按「相对 outDir」解释一次
        const asOutRelative = normalized.replace(/^\.?\//, '')
        if (!asOutRelative.startsWith('..') && !path.isAbsolute(asOutRelative)) {
            return asOutRelative.replace(/\/$/, '')
        }
        throw new Error(
            `[@saco/rem-plugin] output "${output}" 必须落在构建 outDir ("${outDir}") 内`
        )
    }
    return rel.replace(/\/$/, '')
}

/** 产物内 runtime 相对路径：static/js/saco-rem-runtime.js */
export function getRuntimeAssetPath(outputDir: string) {
    const dir = outputDir.replace(/^\/|\/$/g, '')
    return dir ? `${dir}/${RUNTIME_FILE_NAME}` : RUNTIME_FILE_NAME
}

export function joinUrlPath(base: string, assetPath: string) {
    const normalizedBase = base.endsWith('/') ? base : `${base}/`
    return `${normalizedBase}${assetPath}`.replace(/\/{2,}/g, '/')
}

/** postcss-pxtorem 实例 */
export function createPxtorem(options: ResolvedRemOptions): any {
    return pxtorem({
        rootValue: options.rootValue,
        unitPrecision: 5,
        propList: ['*'],
        minPixelValue: options.minPixelValue,
        mediaQuery: false,
        selectorBlackList: options.selectorBlackList
    })
}
