declare module '*.glb' {
  const data: Uint8Array<ArrayBuffer>
  export default data
}
declare module '*.png' {
  const url: string
  export default url
}
declare module '*.webp' {
  const url: string
  export default url
}
