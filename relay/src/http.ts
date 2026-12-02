// HTTP 的小工具：跨域、JSON 回复、读请求体
export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } })

export const fail = (status: number, error: string) => json({ error }, status)

/** 读 JSON 请求体，不像样就返回空对象；太大的不读 */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text().catch(() => '')
  if (text.length > 16_000) return {}
  try {
    const v = JSON.parse(text) as unknown
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export const bearer = (request: Request) => (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
