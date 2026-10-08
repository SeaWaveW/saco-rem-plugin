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
    /**
     * 设计稿宽度下的偏好根字号（px）。
     * 默认等于 `config.rootValue`；设置页 14 / 16 / 18 改的是这个，不是 `--font-size`。
     */
    userRoot: number
    config: RemConfig
}

export type RemChangeListener = (snapshot: RemSnapshot) => void

const GLOBAL_KEY = '__SACO_REM__'
const CHANGE_EVENT = 'saco-rem-change'
/** 偏好根字号；head 注入的 runtime 先读，刷新才不会先闪默认 16 */
const USER_ROOT_STORAGE_KEY = '__SACO_REM_USER_ROOT__'

type RemGlobal = RemSnapshot & {
    subscribe: (fn: RemChangeListener) => () => void
    destroy: () => void
    /** 改偏好根字号并立刻重算 html；会写入 localStorage */
    setUserRoot: (px: number) => void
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
    return typeof __SACO_REM_CONFIG__ !== 'undefined'
        ? __SACO_REM_CONFIG__
        : undefined
}

function isValidUserRoot(px: number): boolean {
    return Number.isFinite(px) && px > 0
}

function readStoredUserRoot(): number | undefined {
    if (typeof localStorage === 'undefined') return undefined
    try {
        const n = Number(localStorage.getItem(USER_ROOT_STORAGE_KEY))
        return isValidUserRoot(n) ? n : undefined
    } catch {
        return undefined
    }
}

function writeStoredUserRoot(px: number) {
    if (typeof localStorage === 'undefined') return
    try {
        localStorage.setItem(USER_ROOT_STORAGE_KEY, String(px))
    } catch {
        // 隐私模式写不了就只改内存；下次刷新靠调用方再 set
    }
}

/**
 * 根字号 = clamp(minRoot * factor, maxRoot * factor, (width / designWidth) * userRoot)
 * factor = userRoot / rootValue。不按比例抬上限的话，userRoot=18 会被 maxRoot=16 钳死。
 */
function snapshot(
    width: number,
    config: RemConfig,
    userRoot: number,
): RemSnapshot {
    const factor = userRoot / config.rootValue
    const raw = (width / config.designWidth) * userRoot
    const size = Math.min(
        config.maxRoot * factor,
        Math.max(config.minRoot * factor, raw),
    )
    return {
        size,
        width,
        scale: width / config.designWidth,
        userRoot,
        config,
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
        userRoot: store.userRoot,
        config: store.config,
    }
}

const pending: Array<{
    fn: RemChangeListener
    setOff: (off: () => void) => void
}> = []

/** runtime 还没 init 时先记下，createRemRuntime 再套上 */
let pendingUserRoot: number | undefined

function flushPending(store: RemGlobal) {
    const items = pending.splice(0, pending.length)
    for (const item of items) {
        item.setOff(store.subscribe(item.fn))
    }
}

/** 用视口宽度和配置计算根字号；`userRoot` 默认等于 `config.rootValue` */
export function computeRemSize(
    width: number,
    config: RemConfig,
    userRoot = config.rootValue,
): number {
    return snapshot(width, config, userRoot).size
}

/**
 * 实时状态：每次读 `.size` / `.width` / `.scale` / `.userRoot` / `.config` 都是当前值。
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
    get userRoot(): number | undefined {
        return getStore()?.userRoot
    },
    get config(): RemConfig | undefined {
        return getStore()?.config
    },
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

/**
 * 当前偏好根字号（px）。runtime 未起来时读 pending / localStorage。
 */
export function getRemUserRoot(): number | undefined {
    return rem.userRoot ?? pendingUserRoot ?? readStoredUserRoot()
}

/**
 * 设置设计稿宽度下的偏好根字号（设置页 14 / 16 / 18）。
 * 上下限按 `userRoot / rootValue` 同比缩放，否则 18 会被插件 `maxRoot: 16` 钳成 16。
 * runtime 尚未 init 时先写入 pending + localStorage，init 时再套上。
 */
export function setRemUserRoot(px: number): void {
    if (!isValidUserRoot(px)) return
    pendingUserRoot = px
    const store = getStore()
    if (store) {
        store.setUserRoot(px)
        return
    }
    writeStoredUserRoot(px)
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
        },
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
        if (pendingUserRoot != null) {
            existing.setUserRoot(pendingUserRoot)
            pendingUserRoot = undefined
        }
        flushPending(existing)
        return existing
    }

    const listeners = new Set<RemChangeListener>()
    let disposed = false
    let rafId = 0
    const initialUserRoot =
        pendingUserRoot ?? readStoredUserRoot() ?? config.rootValue
    pendingUserRoot = undefined

    const store: RemGlobal = {
        size: 0,
        width: 0,
        scale: 0,
        userRoot: initialUserRoot,
        config,
        subscribe(fn) {
            listeners.add(fn)
            return () => {
                listeners.delete(fn)
            }
        },
        destroy: () => undefined,
        setUserRoot(px) {
            if (!isValidUserRoot(px)) return
            writeStoredUserRoot(px)
            store.userRoot = px
            apply()
        },
    }

    const emit = (next: RemSnapshot) => {
        store.size = next.size
        store.width = next.width
        store.scale = next.scale
        store.userRoot = next.userRoot
        store.config = next.config
        document.documentElement.style.fontSize = `${next.size}px`
        const snap = { ...next }
        listeners.forEach((fn) => fn(snap))
        window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: snap }))
    }

    const apply = () => {
        if (disposed) return
        emit(
            snapshot(
                document.documentElement.clientWidth,
                store.config,
                store.userRoot,
            ),
        )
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
