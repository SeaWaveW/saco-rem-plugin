/** 浏览器运行时源码：业务项目启动时由插件编译生成 JS */

export type RemRuntimeConfig = {
    designWidth: number
    rootValue: number
    minRoot: number
    maxRoot: number
}

/** 设置根字号并监听 resize（rAF 节流）；`pagehide` 时自动清理 */
export function createRemRuntime(config: RemRuntimeConfig) {
    let disposed = false
    let rafId = 0

    const setRootFontSize = () => {
        if (disposed) return
        const width = document.documentElement.clientWidth
        const size = (width / config.designWidth) * config.rootValue
        const clamped = Math.min(config.maxRoot, Math.max(config.minRoot, size))
        document.documentElement.style.fontSize = `${clamped}px`
    }

    const onResize = () => {
        if (disposed || rafId) return
        rafId = requestAnimationFrame(() => {
            rafId = 0
            setRootFontSize()
        })
    }

    const destroy = () => {
        if (disposed) return
        disposed = true
        if (rafId) {
            cancelAnimationFrame(rafId)
            rafId = 0
        }
        window.removeEventListener('resize', onResize)
        window.removeEventListener('pagehide', destroy)
    }

    setRootFontSize()
    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('pagehide', destroy)
}
