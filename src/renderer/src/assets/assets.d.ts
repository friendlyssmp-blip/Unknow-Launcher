/** Vite turns an imported PNG into the URL of the emitted file. */
declare module '*.png' {
  const source: string
  export default source
}
