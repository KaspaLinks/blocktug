/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Only for the developers (ADR 0001): `mainnet` builds the mainnet version, otherwise Testnet-10. */
  readonly VITE_NETWORK?: string;
}

declare const __COMMIT__: string;
