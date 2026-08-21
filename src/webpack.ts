import { createRequire } from 'node:module'
import type { Compiler } from 'webpack'
import type { RemPluginOptions } from './types'
import {
    PLUGIN_NAME,
    RUNTIME_FILE_NAME,
    createPxtorem,
    getRuntimeAssetPath,
    resolveOptions,
    toOutRelative
} from './shared'
import {
    generateRuntimeCode,
    getRuntimeCachePath,
    writeRuntimeFile
} from './generate-runtime'

const require = createRequire(import.meta.url)

type WebpackPluginInstance = {
    apply: (compiler: Compiler) => void
}

type LoaderObject = {
    loader?: string
    options?: Record<string, unknown> & {
        postcssOptions?: {
            plugins?: unknown
        }
    }
}

type HtmlTag = {
    tagName: string
    voidTag?: boolean
    attributes?: Record<string, string | boolean | null | undefined>
}

type HtmlHooks = {
    alterAssetTagGroups?: {
        tap: (name: string, fn: (data: { headTags: HtmlTag[] }) => { headTags: HtmlTag[] }) => void
    }
    beforeEmit?: {
        tapAsync: (
            name: string,
            fn: (data: { html: string }, cb: (err: Error | null, data: { html: string }) => void) => void
        ) => void
    }
}

function isPostcssLoader(loader: string | undefined) {
    if (!loader) return false
    return /postcss-loader/.test(loader)
}

function normalizeUse(use: unknown): LoaderObject[] {
    if (!use) return []
    if (typeof use === 'string') return [{ loader: use }]
    if (typeof use === 'function') return []
    if (!Array.isArray(use)) {
        if (typeof use === 'object' && use !== null && 'loader' in use) {
            return [use as LoaderObject]
        }
        return []
    }
    const result: LoaderObject[] = []
    for (const item of use) {
        if (typeof item === 'string') result.push({ loader: item })
        else if (typeof item === 'object' && item !== null && 'loader' in item) {
            result.push(item as LoaderObject)
        }
    }
    return result
}

function injectPostcssPlugin(rules: unknown, plugin: unknown) {
    if (!Array.isArray(rules)) return

    for (const rule of rules) {
        if (!rule || typeof rule !== 'object') continue
        const current = rule as {
            oneOf?: unknown
            rules?: unknown
            use?: unknown
        }
        if (current.oneOf) injectPostcssPlugin(current.oneOf, plugin)
        if (current.rules) injectPostcssPlugin(current.rules, plugin)

        const uses = normalizeUse(current.use)
        for (const use of uses) {
            if (!isPostcssLoader(use.loader)) continue
            const options = (use.options ??= {})
            const postcssOptions = (options.postcssOptions ??= {})
            const prev = postcssOptions.plugins
            if (Array.isArray(prev)) {
                postcssOptions.plugins = [...prev, plugin]
            } else if (prev && typeof prev === 'object') {
                postcssOptions.plugins = [prev, plugin]
            } else {
                postcssOptions.plugins = [plugin]
            }
        }
    }
}

function injectScriptTagIntoHtml(html: string, src: string) {
    const tag = `<script src="${src}"></script>`
    if (/<head[^>]*>/i.test(html)) {
        return html.replace(/<head[^>]*>/i, (m) => `${m}${tag}`)
    }
    if (/<html[^>]*>/i.test(html)) {
        return html.replace(/<html[^>]*>/i, (m) => `${m}${tag}`)
    }
    return `${tag}${html}`
}

function getHtmlWebpackPluginHooks(compilation: unknown): HtmlHooks | null {
    try {
        const HtmlWebpackPlugin = require('html-webpack-plugin') as {
            getHooks?: (compilation: unknown) => HtmlHooks
        }
        return HtmlWebpackPlugin.getHooks?.(compilation) ?? null
    } catch {
        return null
    }
}

function joinPublicPath(publicPath: string, fileName: string) {
    if (!publicPath || publicPath === 'auto') return fileName
    return publicPath.endsWith('/') ? `${publicPath}${fileName}` : `${publicPath}/${fileName}`
}

/** Webpack 插件：注入 postcss-pxtorem + 生成并引用 runtime.js */
export function webpackPlugin(options: RemPluginOptions = {}): WebpackPluginInstance {
    const resolved = resolveOptions(options)
    const pxtoremPlugin = createPxtorem(resolved)

    return {
        apply(compiler) {
            const outDir =
                typeof compiler.options.output?.path === 'string'
                    ? compiler.options.output.path
                    : 'dist'
            const outputDir = toOutRelative(resolved.outputDir, outDir, compiler.context)
            const assetPath = getRuntimeAssetPath(outputDir)

            const runtimeCode = generateRuntimeCode(resolved)
            const cachePath = getRuntimeCachePath(compiler.context, RUNTIME_FILE_NAME)
            writeRuntimeFile(cachePath, runtimeCode)

            compiler.hooks.afterEnvironment.tap(PLUGIN_NAME, () => {
                injectPostcssPlugin(compiler.options.module?.rules, pxtoremPlugin)
            })

            new compiler.webpack.DefinePlugin({
                __SACO_REM_CONFIG__: JSON.stringify({
                    designWidth: resolved.designWidth,
                    rootValue: resolved.rootValue,
                    minRoot: resolved.minRoot,
                    maxRoot: resolved.maxRoot
                })
            }).apply(compiler)

            compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
                const { RawSource } = compiler.webpack.sources
                compilation.hooks.processAssets.tap(
                    {
                        name: PLUGIN_NAME,
                        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL
                    },
                    () => {
                        if (!compilation.getAsset(assetPath)) {
                            compilation.emitAsset(assetPath, new RawSource(runtimeCode))
                        }
                    }
                )
            })

            compiler.hooks.compilation.tap(PLUGIN_NAME, (compilation) => {
                const hooks = getHtmlWebpackPluginHooks(compilation)
                if (!hooks) return

                const publicPath =
                    typeof compilation.outputOptions.publicPath === 'string'
                        ? compilation.outputOptions.publicPath
                        : ''
                const src = joinPublicPath(publicPath, assetPath)

                if (hooks.alterAssetTagGroups) {
                    hooks.alterAssetTagGroups.tap(PLUGIN_NAME, (data) => {
                        data.headTags.unshift({
                            tagName: 'script',
                            voidTag: false,
                            attributes: { src }
                        })
                        return data
                    })
                    return
                }

                if (hooks.beforeEmit) {
                    hooks.beforeEmit.tapAsync(PLUGIN_NAME, (data, cb) => {
                        data.html = injectScriptTagIntoHtml(data.html, src)
                        cb(null, data)
                    })
                }
            })
        }
    }
}
