interface ImportMetaEnv {
  /** The server's public VAPID key for web push reminders (base64url). Unset: Settings says push isn't set up. */
  readonly VITE_VAPID_PUBLIC_KEY?: string
}
