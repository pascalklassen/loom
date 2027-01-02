// What waits until the browser is idle gets its turn all the same. Story files run beside each
// other, and on a slow machine the browser may not be idle for many seconds. Monaco colors its
// lines then, and a story's picture showed some of them without their colors.

const whenIdle = window.requestIdleCallback.bind(window);

window.requestIdleCallback = (run, options) => whenIdle(run, { timeout: 50, ...options });
