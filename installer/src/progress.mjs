let listener = null
/** Sends download progress to `next` until it is replaced; null stops it. */
export const onProgress = next => { listener = next }
export const progress = event => listener?.(event)
