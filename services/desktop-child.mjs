// Loaded into every Node process that the DeeDee Studio app starts (node --import). The app holds the other end of stdin:
// when the app is gone, even after a crash, stdin closes and the process ends instead of staying behind.
process.stdin.on('end', () => process.exit(0))
process.stdin.on('error', () => process.exit(0))
process.stdin.resume()
// Watching must not keep a process alive that has finished its work.
process.stdin.unref?.()
