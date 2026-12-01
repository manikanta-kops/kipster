import type { RecordingService } from './recording.js'
export interface NotificationMessage {
  notificationId?: string
  /** Clicking the notification opens this thread. */
  threadId?: string
  title: string
  subtitle?: string
  body: string
}

/** Requested means handed to the notification API, not confirmed visible. */
export type NotificationResult =
  | { status: 'requested' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'failed' }

export type NotificationPermission =
  'granted' | 'denied' | 'prompt' | 'unavailable'

export interface NotificationTarget {
  threadId: string
  notificationId?: string
}

/** A persisted host switch, such as open at login. */
export interface HostSetting {
  get(): Promise<boolean>
  set(on: boolean): Promise<void>
}

export type SetupStep = 'ai' | 'brew' | 'database' | 'backend' | 'restart'
export interface SetupProvider {
  id: string
  name: string
  installed: boolean
  signedIn: boolean
}
/** One `kipster setup` answer. `needs: 'person'` means only the person can finish the step. */
export interface SetupResult {
  step: SetupStep
  ok: boolean
  detail?: string
  error?: string
  needs?: 'person'
  providers?: SetupProvider[]
  url?: string
}
export type SetupTerminal =
  | 'brew'
  | 'claude-install'
  | 'codex-install'
  | 'claude-login'
  | 'codex-login'
  | 'claude-fix'
  | 'codex-fix'

/** What a running step is doing. Bytes are there only while something downloads. */
export interface SetupProgress {
  step: SetupStep | 'node' | 'installer'
  stage: string
  percent?: number
  /** Bytes of the current file. */
  done?: number
  total?: number
  /** Bytes still to download in this step. */
  left?: number
  state?: 'slow' | 'lost'
}

/** Host services, separate from the Kipster Protocol and execution adapters. */
export interface Platform {
  attention?: { isForeground(): boolean }
  recording?: RecordingService
  preferences: {
    get(key: string): string | null
    set(key: string, value: string): void
  }
  notifications: {
    supported: boolean
    /** The operating system's current answer, without prompting. */
    permission?(): Promise<NotificationPermission>
    /** Prompts once if the user was never asked. */
    requestPermission?(): Promise<NotificationPermission>
    sendExisting?(message: NotificationMessage): Promise<NotificationResult>
    send(message: NotificationMessage): Promise<NotificationResult>
    /**
     * Calls `listener` when the user clicks a notification, including the click
     * that launched the app. Returns an unsubscribe function.
     */
    onOpen?(listener: (target: NotificationTarget) => void): () => void
    /** Opens the operating system's notification settings for this app. */
    openSettings?(): Promise<void>
  }
  /** Opens an http or https address in the default browser, outside the app. */
  openExternal?(url: string): Promise<void>
  /** Installs Kipster Backend on this computer, one step at a time. */
  setup?: {
    /** Downloads the verified Node runtime or installer. The installer answers with the Terminal command that checks a step, with STEP in place of its name. */
    prepare(part: 'node' | 'installer'): Promise<string | null>
    run(action: 'check' | 'fix', step: SetupStep): Promise<SetupResult>
    /** Opens Terminal for a step only the person can finish. */
    terminal(kind: SetupTerminal, prompt?: string): Promise<void>
    onProgress(listener: (progress: SetupProgress) => void): () => void
    /** Full Disk Access of Kipster Backend. */
    access: {
      granted(): Promise<boolean>
      /** Opens System Settings with the drag panel. False when the person closes it without turning access on. */
      request(hint: string): Promise<boolean>
      close(): Promise<void>
    }
  }
  /** Moves the window, and zooms it as a double-click on a title bar does. */
  window?: { drag(): void; zoom(): void }
  /** The app icon badge; 0 clears it. */
  badge?: { set(count: number): Promise<void> }
  app?: {
    /** Closing the window hides it and keeps the app running. */
    keepRunning: HostSetting
    /** Start hidden when the user signs in. */
    openAtLogin: HostSetting
  }
}
