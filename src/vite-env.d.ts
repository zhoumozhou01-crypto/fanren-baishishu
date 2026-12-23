/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_BUNDLE_VERSION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
