/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_MOCKS?: string
  /** sections answered by the real order-service, by comma: people, clients */
  readonly VITE_REAL_API?: string
  readonly VITE_IDLE_MINUTES?: string
  readonly VITE_API_TARGET?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
