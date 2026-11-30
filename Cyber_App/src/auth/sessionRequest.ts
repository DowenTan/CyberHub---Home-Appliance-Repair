// Bound session restoration so a stalled connection remains recoverable.
export async function withSessionTimeout<T>(operation: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      Promise.resolve(operation),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Connecting is taking too long. Check your connection and try again.')), 15000)
      }),
    ])
  } finally { clearTimeout(timer) }
}
