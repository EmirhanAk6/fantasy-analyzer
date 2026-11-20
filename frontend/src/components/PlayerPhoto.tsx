import { useState } from 'react'

import { headshotUrl, initials } from '../lib/photos'

/** İsmin yanındaki yuvarlak oyuncu fotoğrafı; yüklenemezse baş harfler gösterilir. */
export function PlayerPhoto({ id, name, size = 28 }: { id: number; name: string; size?: number }) {
  const [failedId, setFailedId] = useState<number | null>(null)
  const box = {
    width: size, height: size, flex: '0 0 auto', verticalAlign: 'middle',
  } as const

  if (failedId === id) {
    return (
      <span className="rounded-circle bg-secondary-subtle text-secondary-emphasis d-inline-flex align-items-center justify-content-center fw-semibold me-2"
        style={{ ...box, fontSize: size * 0.38 }} aria-hidden="true">
        {initials(name)}
      </span>
    )
  }
  return (
    <img src={headshotUrl(id)} alt="" loading="lazy" decoding="async" width={size} height={size}
      className="rounded-circle bg-body-secondary me-2"
      style={{ ...box, objectFit: 'cover', objectPosition: 'top' }}
      onError={() => setFailedId(id)} />
  )
}
