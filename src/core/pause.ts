/** Give the page a turn. Browsers slow timers down to one a second in tabs that are not on screen, so those use a message instead. */
export const pause = (ms = 0) => new Promise<void>((ok) => {
  if (!document.hidden) return void setTimeout(ok, ms);
  const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0);
});
