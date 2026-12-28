import { http, HttpResponse } from 'msw'

import { MIN_CHARS } from '@/features/search/types'

import { db } from '../db'
import { search } from '../searchStore'
import { API, error, handle } from './utils'

export const searchHandlers = [
  http.get(
    `${API}/search`,
    handle(({ url, user }) => {
      const q = url.searchParams.get('q') ?? ''
      if (q.trim().length < MIN_CHARS) return error(422, `Введіть щонайменше ${MIN_CHARS} символи`)
      return HttpResponse.json(search(db, user.role.role, q, Math.min(500, Number(url.searchParams.get('limit')) || 50)))
    }),
  ),
]
