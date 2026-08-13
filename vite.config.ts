import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function emptyDir(dir: string) {
    const abs = path.resolve(__dirname, dir)
    fs.rmSync(abs, { recursive: true, force: true })
    fs.mkdirSync(abs, { recursive: true })
}

export default defineConfig({
    plugins: [
        {
            name: 'saco-rem-plugin:empty-out-dirs',
            buildStart() {
                emptyDir('es')
                emptyDir('lib')
            }
        },
        dts({
            include: ['src'],
            // runtime 仅供包内 generate 使用，不对外导出类型入口
            exclude: ['src/runtime.ts'],
            outDir: 'es',
            entryRoot: 'src',
            rollupTypes: false,
            tsconfigPath: path.resolve(__dirname, 'tsconfig.json')
        })
    ],
    build: {
        lib: {
            entry: {
                index: path.resolve(__dirname, 'src/index.ts'),
                // 编译进 es/lib，供 generate-runtime 打包，不发布 src
                runtime: path.resolve(__dirname, 'src/runtime.ts')
            },
            formats: ['es', 'cjs']
        },
        rollupOptions: {
            external: [
                'vite',
                'webpack',
                'html-webpack-plugin',
                'postcss-pxtorem',
                'esbuild',
                /^node:/
            ],
            output: [
                {
                    format: 'es',
                    dir: 'es',
                    preserveModules: true,
                    preserveModulesRoot: 'src',
                    entryFileNames: '[name].mjs',
                    exports: 'named'
                },
                {
                    format: 'cjs',
                    dir: 'lib',
                    preserveModules: true,
                    preserveModulesRoot: 'src',
                    entryFileNames: '[name].cjs',
                    exports: 'named'
                }
            ]
        },
        // 不发 sourcemap，避免 .map 里带上 sourcesContent（源码）
        sourcemap: false,
        minify: true,
        emptyOutDir: false
    }
})
