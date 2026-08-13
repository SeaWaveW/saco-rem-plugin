export type RemPluginOptions = {
    /**
     * runtime 输出目录（须在构建 outDir 内）
     * 例：`dist/static/js` 或 `static/js`，默认 `static/js`
     */
    output?: string
    /** 设计稿宽度，默认 1920 */
    designWidth?: number
    /** 设计稿下 1rem 对应的 px，默认 16；需与开发写的 px 基准一致 */
    rootValue?: number
    /** 根字号下限，默认 12 */
    minRoot?: number
    /** 根字号上限，默认 16 */
    maxRoot?: number
    /** 小于该值的 px 不转 rem（保留 1px 边框），默认 2 */
    minPixelValue?: number
    /** 不转换的选择器，默认 ['.norem'] */
    selectorBlackList?: (string | RegExp)[]
}

export type ResolvedRemOptions = {
    /** 相对 outDir 的目录，如 static/js */
    outputDir: string
    designWidth: number
    rootValue: number
    minRoot: number
    maxRoot: number
    minPixelValue: number
    selectorBlackList: (string | RegExp)[]
}
