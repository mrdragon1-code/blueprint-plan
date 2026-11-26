/// <reference types="vite/client" />

import type { BlueprintApi } from '../shared/api'

declare global {
  interface Window {
    /** Esposta dal preload: l'unico accesso del renderer al processo principale. */
    blueprint: BlueprintApi
  }
}
