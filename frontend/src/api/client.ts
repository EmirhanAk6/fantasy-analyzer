// /api/v1 istemcisi. Panel ve API aynı adresten sunulur; tarayıcı şifreyi (Basic Auth) kendisi ekler.

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Params = Record<string, string | number | boolean | null | undefined>

/** Ek başlıklar: takas oylamasında kişisel link (X-Vote-Token) ve yönetici anahtarı (X-Admin-Key). */
type Headers = Record<string, string>

export async function apiGet<T>(path: string, params: Params = {}, headers: Headers = {}): Promise<T> {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== '') qs.set(k, String(v))
  }
  return request<T>(`/api/v1${path}${qs.size ? `?${qs}` : ''}`, { headers: { Accept: 'application/json', ...headers } })
}

/** JSON gövdeli POST (yayındaki sitede lig isteği ve takas oylaması). */
export function apiPost<T>(path: string, body: unknown, headers: Headers = {}): Promise<T> {
  return request<T>(`/api/v1${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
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
