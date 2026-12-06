import { nextTick } from 'vue'

type ViewTransitionHandle = { readonly finished: Promise<void> }
type ViewTransitionDocument = Document & {
    startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionHandle
}

// 浏览器是否支持共享元素过渡，且用户没有要求减弱动态效果
export function supportsViewTransition(): boolean {
    const start = (document as ViewTransitionDocument).startViewTransition
    return !!start && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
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
