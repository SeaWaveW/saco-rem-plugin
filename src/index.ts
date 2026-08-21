/** 浏览器运行时：当前根字号、视口宽度、插件配置（随 resize 更新） */

export type RemConfig = {
    designWidth: number
    rootValue: number
    minRoot: number
    maxRoot: number
}

export type RemSnapshot = {
    /** 当前 html 根字号（px） */
    size: number
    /** 当前视口宽度（px） */
    width: number
    /** width / designWidth */
    scale: number
    config: RemConfig
}

export type RemChangeListener = (snapshot: RemSnapshot) => void

const GLOBAL_KEY = '__SACO_REM__'
const CHANGE_EVENT = 'saco-rem-change'

type RemGlobal = RemSnapshot & {
    subscribe: (fn: RemChangeListener) => () => void
    destroy: () => void
}

declare global {
    interface Window {
        __SACO_REM__?: RemGlobal
    }
    interface WindowEventMap {
        'saco-rem-change': CustomEvent<RemSnapshot>
    }
}

declare const __SACO_REM_CONFIG__: RemConfig | undefined

function readInjectedConfig(): RemConfig | undefined {
    return typeof __SACO_REM_CONFIG__ !== 'undefined' ? __SACO_REM_CONFIG__ : undefined
}

function snapshot(width: number, config: RemConfig): RemSnapshot {
    const raw = (width / config.designWidth) * config.rootValue
    const size = Math.min(config.maxRoot, Math.max(config.minRoot, raw))
    return {
        size,
        width,
        scale: width / config.designWidth,
        config
    }
}

function getStore(): RemGlobal | undefined {
    if (typeof window === 'undefined') return undefined
    return window[GLOBAL_KEY]
}

function toSnapshot(store: RemGlobal): RemSnapshot {
    return {
        size: store.size,
        width: store.width,
        scale: store.scale,
        config: store.config
    }
}

const pending: Array<{
    fn: RemChangeListener
    setOff: (off: () => void) => void
}> = []

function flushPending(store: RemGlobal) {
    const items = pending.splice(0, pending.length)
    for (const item of items) {
        item.setOff(store.subscribe(item.fn))
    }
}

/** 用视口宽度和配置计算根字号 */
export function computeRemSize(width: number, config: RemConfig): number {
    return snapshot(width, config).size
}

/**
 * 实时状态：每次读 `.size` / `.width` / `.scale` / `.config` 都是当前值。
 * 不要解构，否则会变成死快照：`const { size } = rem` ❌
 */
export const rem = {
    get size(): number | undefined {
        return getStore()?.size
    },
    get width(): number | undefined {
        return getStore()?.width
    },
    get scale(): number | undefined {
        return getStore()?.scale
    },
    get config(): RemConfig | undefined {
        return getStore()?.config
    }
}

export function getRemSize(): number | undefined {
    return rem.size
}

export function getRemWidth(): number | undefined {
    return rem.width
}

export function getRemConfig(): RemConfig | undefined {
    return rem.config
}

/** 当前快照（拷贝）；需要一直跟着变请用 `rem.size` 或 `watchRem` */
export function getRem(): RemSnapshot | undefined {
    const store = getStore()
    return store ? toSnapshot(store) : undefined
}

/**
 * 订阅变化。若 runtime 尚未 init，会等到 init 后再挂上。
 * 返回卸载函数。
 */
export function onRemChange(fn: RemChangeListener): () => void {
    const store = getStore()
    if (store) return store.subscribe(fn)
    let off: (() => void) | undefined
    const item = {
        fn,
        setOff: (unsub: () => void) => {
            off = unsub
        }
    }
    pending.push(item)
    return () => {
        const i = pending.indexOf(item)
        if (i >= 0) pending.splice(i, 1)
        off?.()
    }
}

/**
 * 立刻回传当前值，并在之后每次 resize 回调。
 * Vue 里可：`const size = ref(0); watchRem((s) => { size.value = s.size })`
 */
export function watchRem(fn: RemChangeListener): () => void {
    const store = getStore()
    if (store) fn(toSnapshot(store))
    return onRemChange(fn)
}

/**
 * 设置根字号并监听 resize（rAF 节流）；`pagehide` 时自动清理。
 * 已 init 则复用同一份状态（与 head 注入的 runtime 共享）。
 */
export function createRemRuntime(config: RemConfig): RemGlobal {
    const existing = getStore()
    if (existing) {
        flushPending(existing)
        return existing
    }

    const listeners = new Set<RemChangeListener>()
    let disposed = false
    let rafId = 0

    const store: RemGlobal = {
        size: 0,
        width: 0,
        scale: 0,
        config,
        subscribe(fn) {
            listeners.add(fn)
            return () => {
                listeners.delete(fn)
            }
        },
        destroy: () => undefined
    }

    const emit = (next: RemSnapshot) => {
        store.size = next.size
        store.width = next.width
        store.scale = next.scale
        store.config = next.config
        document.documentElement.style.fontSize = `${next.size}px`
        const snap = { ...next }
        listeners.forEach((fn) => fn(snap))
        window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: snap }))
    }

    const apply = () => {
        if (disposed) return
        emit(snapshot(document.documentElement.clientWidth, config))
    }

    const onResize = () => {
        if (disposed || rafId) return
        rafId = requestAnimationFrame(() => {
            rafId = 0
            apply()
        })
    }

    store.destroy = () => {
        if (disposed) return
        disposed = true
        if (rafId) {
            cancelAnimationFrame(rafId)
            rafId = 0
        }
        listeners.clear()
        window.removeEventListener('resize', onResize)
        window.removeEventListener('pagehide', store.destroy)
        if (window[GLOBAL_KEY] === store) delete window[GLOBAL_KEY]
    }

    window[GLOBAL_KEY] = store
    flushPending(store)
    apply()
    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('pagehide', store.destroy)
    return store
}

if (typeof window !== 'undefined') {
    const injected = readInjectedConfig()
    if (injected) createRemRuntime(injected)
}
