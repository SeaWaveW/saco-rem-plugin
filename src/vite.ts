import type { Plugin, ResolvedConfig } from 'vite'
import type { RemPluginOptions } from './types'
import {
    PLUGIN_NAME,
    RUNTIME_DEV_PATH,
    RUNTIME_FILE_NAME,
    createPxtorem,
    getRuntimeAssetPath,
    joinUrlPath,
    resolveOptions,
    toOutRelative
} from './shared'
import {
    generateRuntimeCode,
    getRuntimeCachePath,
    writeRuntimeFile
} from './generate-runtime'

/** Vite 插件：注入 postcss-pxtorem + 生成并引用 runtime.js */
export function vitePlugin(options: RemPluginOptions = {}): Plugin {
    const resolved = resolveOptions(options)
    let config: ResolvedConfig
    let runtimeCode = ''
    let assetPath = getRuntimeAssetPath(resolved.outputDir)

    const ensureRuntime = () => {
        runtimeCode = generateRuntimeCode(resolved)
        const cachePath = getRuntimeCachePath(config.root, RUNTIME_FILE_NAME)
        writeRuntimeFile(cachePath, runtimeCode)
        return cachePath
    }

    return {
        name: `vite-plugin-${PLUGIN_NAME}`,
        config() {
            return {
                define: {
                    __SACO_REM_CONFIG__: JSON.stringify({
                        designWidth: resolved.designWidth,
                        rootValue: resolved.rootValue,
                        minRoot: resolved.minRoot,
                        maxRoot: resolved.maxRoot
                    })
                },
                css: {
                    postcss: {
                        plugins: [createPxtorem(resolved)]
                    }
                }
            }
        },
        configResolved(resolvedConfig) {
            config = resolvedConfig
            const outputDir = toOutRelative(
                resolved.outputDir,
                config.build.outDir,
                config.root
            )
            assetPath = getRuntimeAssetPath(outputDir)
        },
        buildStart() {
            ensureRuntime()
        },
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                if (req.url?.split('?')[0] !== RUNTIME_DEV_PATH) {
                    next()
                    return
                }
                if (!runtimeCode) ensureRuntime()
                res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
                res.end(runtimeCode)
            })
        },
        generateBundle() {
            if (!runtimeCode) ensureRuntime()
            this.emitFile({
                type: 'asset',
                fileName: assetPath,
                source: runtimeCode
            })
        },
        transformIndexHtml() {
            const src =
                config?.command === 'serve'
                    ? RUNTIME_DEV_PATH
                    : joinUrlPath(config?.base ?? '/', assetPath)

            return [
                {
                    tag: 'script',
                    attrs: { src },
                    injectTo: 'head-prepend'
                }
            ]
        }
    }
}
