/** 读取导入文件原始字节 (FileReader 在浏览器与 jsdom 下行为一致) */
function readBytes(file: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsArrayBuffer(file)
  })
}

/** 先按 UTF-8 严格解码, 失败回退 gb18030 (中文 Excel 另存的 CSV 常是 GBK) */
export async function readImportText(file: Blob): Promise<string> {
  const bytes = await readBytes(file)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}
