import { nextTick, ref } from 'vue'

// 当前以共享元素过渡打开的谱面，未打开曲目详情时为空
export const activeSharedChartId = ref<string | null>(null)

// 行内元素在详情关闭时持有共享名，详情打开后让位给弹窗内同名元素
export function rowSharedName(kind: 'cover' | 'title', chartId: string): string | undefined {
    return activeSharedChartId.value === chartId ? undefined : `song-${kind}-${chartId}`
}

// 弹窗内元素只在详情为该谱面打开时持有共享名
export function dialogSharedName(kind: 'cover' | 'title'): string | undefined {
    const chartId = activeSharedChartId.value
    return chartId ? `song-${kind}-${chartId}` : undefined
}

type ViewTransitionHandle = { readonly finished: Promise<void> }
type ViewTransitionDocument = Document & {
    startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionHandle
}

// 不支持共享元素过渡或用户要求减弱动态效果时直接执行，不做过渡
export async function runViewTransition(update: () => void | Promise<void>): Promise<void> {
    const start = (document as ViewTransitionDocument).startViewTransition
    if (!start || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await update()
        return
    }
    const transition = start.call(document, async () => {
        await update()
        await nextTick()
    })
    await transition.finished.catch(() => undefined)
}
