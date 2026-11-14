// /api/v1 istemcisi. Panel ve API aynı adresten sunulur; tarayıcı şifreyi (Basic Auth) kendisi ekler.

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Params = Record<string, string | number | boolean | null | undefined>

export async function apiGet<T>(path: string, params: Params = {}): Promise<T> {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== '') qs.set(k, String(v))
  }
  const url = `/api/v1${path}${qs.size ? `?${qs}` : ''}`
  let res: Response
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } })
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı.')
  }
  if (!res.ok) {
    let message = `İstek başarısız (${res.status})`
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') message = body.detail
      else if (Array.isArray(body.detail)) message = body.detail.map((d: { msg: string }) => d.msg).join(', ')
    } catch {
      /* gövde JSON değil */
    }
    throw new ApiError(res.status, message)
  }
  return res.json() as Promise<T>
}
