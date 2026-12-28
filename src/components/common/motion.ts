export const motionTiming = {
    enter: 280,
    leave: 180,
    progress: 400,
    successCircle: 560,
    successCheck: 360,
    successHold: 900,
} as const

// 原生弹窗的遮罩和内边距都可能成为点击目标，只响应边框外的点击
export function isBackdropClick(event: MouseEvent) {
    const bounds = (event.currentTarget as HTMLDialogElement).getBoundingClientRect()
    const { clientX, clientY } = event
    return clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom
}

// 保留退场中的内容，重新打开时跳过上一次的清理
export async function afterDialogExit(dialog: HTMLDialogElement | undefined, cleanup: () => void) {
    if (!dialog || dialog.open) return
    await Promise.allSettled(dialog.getAnimations().map(animation => animation.finished))
    if (!dialog.open) cleanup()
}
