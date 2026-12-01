import type { PaletteId, ThemeMode } from '../../app/appearance'
import type { PermissionMode } from '../../data/core-settings'

export type StepId =
  | 'name'
  | 'theme'
  | 'admin'
  | 'org'
  | 'starters'
  | 'tools'
  | 'freedom'
  | 'notify'

export const steps: { id: StepId; title: string; lead?: string }[] = [
  { id: 'name', title: 'What should your kips call you?' },
  {
    id: 'theme',
    title: 'Pick a look',
    lead: 'You can change it any time in Settings.',
  },
  {
    id: 'admin',
    title: 'Meet your admin kip',
    lead: 'Your one point of contact. It knows everything happening in Kipster and runs your other kips.',
  },
  {
    id: 'org',
    title: 'Your first organization',
    lead: 'Organizations group your kips: one for personal life, one for a startup, and so on.',
  },
  {
    id: 'starters',
    title: 'Add starter kips',
    lead: 'Optional. You can always ask {admin} to create more.',
  },
  {
    id: 'tools',
    title: 'Connect your tools',
    lead: 'Kips use your tools to get real work done. Connect a few now or later.',
  },
  {
    id: 'freedom',
    title: 'How much freedom?',
    lead: 'Anything sent in your name always waits for you, unless you choose Full access.',
  },
  {
    id: 'notify',
    title: 'Stay in the loop',
    lead: '{admin} reaches you through notifications: check-ins at 8:00 and 18:00, and anything that needs your OK.',
  },
]

export const adminSuggestions = [
  'Kip',
  'Atlas',
  'Juno',
  'Nova',
  'Sage',
  'Otto',
  'Pip',
  'Remy',
]

export const orgExamples = ['Personal', 'My startup', 'Family']

/** Plugins offered during setup; each signs in with one click. More live in Settings. */
export const setupPlugins = [
  'notion',
  'linear',
  'todoist',
  'atlassian',
  'fastmail',
  'calendly',
]

export const appearanceChoices: { mode: ThemeMode; label: string }[] = [
  { mode: 'light', label: 'Light' },
  { mode: 'dark', label: 'Dark' },
  { mode: 'system', label: 'Auto' },
]

export const freedomChoices: {
  mode: PermissionMode
  name: string
  text: string
  recommended?: boolean
}[] = [
  {
    mode: 'supervised',
    name: 'Ask first',
    text: 'Kips check with you before commands and file changes.',
  },
  {
    mode: 'auto',
    name: 'Auto',
    text: 'Kips act freely. Anything sent in your name waits for you.',
    recommended: true,
  },
  {
    mode: 'fullAccess',
    name: 'Full access',
    text: 'No approvals at all. Kips act fully on their own.',
  },
]

/** Accent and background for the onboarding screens in each palette. */
export const looks: Record<
  PaletteId,
  {
    accent: string
    /** A darker accent that reads on the light background. */
    lightAccent: string
    /** Text on the accent in dark mode. */
    onAccent: string
    dark: string
    light: string
    tones: string[]
  }
> = {
  alpenglow: {
    lightAccent: '#a8327a',
    onAccent: '#0c0911',
    accent: '#d49ae6',
    dark: '#0c0911',
    light: '#f8f1f5',
    tones: ['#f6c7d3', '#b98ad8', '#6f4fa8'],
  },
  glacier: {
    lightAccent: '#1170b0',
    onAccent: '#070b10',
    accent: '#82b6de',
    dark: '#070b10',
    light: '#eef4f9',
    tones: ['#d6ecf7', '#7fb3dc', '#2f5f93'],
  },
  pine: {
    lightAccent: '#1f6f53',
    onAccent: '#070b08',
    accent: '#88b884',
    dark: '#070b08',
    light: '#eff4ed',
    tones: ['#d9ead2', '#7aa877', '#2f5a3c'],
  },
  graphite: {
    lightAccent: '#55575e',
    onAccent: '#0b0b0c',
    accent: '#b6b8bf',
    dark: '#0b0b0c',
    light: '#f2f2f3',
    tones: ['#e6e6e8', '#9a9ca3', '#3b3d44'],
  },
  obsidian: {
    lightAccent: '#e0352b',
    onAccent: '#ffffff',
    accent: '#ff453a',
    dark: '#000000',
    light: '#f5f5f6',
    tones: ['#2a2a2e', '#141416', '#ff453a'],
  },
}

export const starterHues: Record<string, string> = {
  planner: 'amber',
  researcher: 'rose',
  writer: 'sage',
  coach: 'sky',
}
